"""Offline rejection tests for the autonomous history source policy; no cloud access."""
from copy import deepcopy
import hashlib
import importlib.util
import io
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[1]

def load(name):
    spec = importlib.util.spec_from_file_location(name, ROOT / 'tools' / name)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module

history = load('nap-fusions-history-production-policy.py')
router = load('production-source-policy.py')
APPROVAL = {'threadId': 'a'*8+'-'+ 'a'*4+'-'+ 'a'*4+'-'+ 'a'*4+'-'+ 'a'*12,
            'messageId': 'b'*8+'-'+ 'b'*4+'-'+ 'b'*4+'-'+ 'b'*4+'-'+ 'b'*12,
            'text': 'Accord strictement fictif pour les tests locaux.'}


def archive(files):
    data = io.BytesIO()
    with ZipFile(data, 'w') as stream:
        for path, content in files.items():
            stream.writestr(path, content)
    return data.getvalue()


def contract(module, names):
    return {'schema': 1, 'id': module.KIND, 'candidate': 'a'*40, 'productionRun': 123,
            'productionCommit': 'b'*40, 'productionHosting': 'sites/livepalmes/versions/old',
            'testRun': 456, 'testHosting': 'sites/livepalmes-test/versions/test',
            'allowedFunctions': names, 'updateMask': ['build_config.source', 'labels'],
            'resumeAllowed': False, 'approval': APPROVAL}


def instance(directory, module, klass, c):
    target = directory / (module.KIND+'.json')
    raw = json.dumps(c, sort_keys=True).encode()
    target.write_bytes(raw)
    checksum = hashlib.sha256(raw).hexdigest()
    return klass(target, checksum, module.MARKER, module.KIND, 'test')


def request(policy, c):
    result = {k:c[k] for k in ['candidate','productionCommit','productionHosting','testRun']}
    return {**result, 'schema':1,'freezeTestCandidate':True, 'standardSources': {'schema':2,
             policy.marker:policy.contract_sha, 'functions':c['allowedFunctions'], 'productionRun':c['productionRun'], 'approval':c['approval']}}


class FusionPolicyTests(unittest.TestCase):
    def test_standalone_full_package_delta_and_identity(self):
        before_files = {'index.js':'same entry','package.json':'same deps','.env.livepalmes':'same config','untouched.js':'same'}
        for p in history.REACHABLE_CHANGES:
            if p.endswith('native-links.js'): continue
            before_files[p.removeprefix('functions/')] = 'old'
        after_files = before_files | {p.removeprefix('functions/'):'new' for p in history.REACHABLE_CHANGES} | {'unreachable.js':'approved packaging delta'}
        before, after = archive(before_files), archive(after_files)
        reader = history.shared.v2.load('preflight-production-release.py').archive_manifest
        old,new = reader(before),reader(after)
        delta = {'added': sorted(new.keys()-old.keys()), 'removed': sorted(old.keys()-new.keys()),
                 'changed': sorted(p for p in old.keys() & new.keys() if old[p] != new[p])}
        rows = [{'name':'projects/livepalmes-test/locations/europe-west1/functions/'+name, 'state':'ACTIVE',
                 'updateTime':'test','revision':'test','commit':'a'*40} for name in ['initializeNapHistoryIdentityTest',history.NAME]]
        dedicated = json.dumps({'schema':1, 'candidate':'a'*40, 'state':{'functions':rows}}).encode()
        c = contract(history,[history.NAME]) | {'reachableChanges':history.REACHABLE_CHANGES,
            'dedicatedTestProofSha256':hashlib.sha256(dedicated).hexdigest(),
            'oldArchiveContentSha256':history.shared.digest(old),'newArchiveContentSha256':history.shared.digest(new),'archiveDelta':delta,
            'testInventoryCount':len(rows),'testOriginsSha256':history.shared.fingerprint_inventory(rows)}
        with tempfile.TemporaryDirectory() as folder:
            policy = instance(Path(folder), history, history.HistoryLinkPolicy,c)
            value=request(policy,c)
            self.assertEqual(policy.approved(value),[history.NAME])
            with patch.object(router,"load",return_value=type("M",(),{"policy":policy})), self.assertRaises(ValueError):
                router.for_request(value | {"candidate":"x"*40})
            policy.validate_archive_delta(before,after)
            for badbefore,badafter in [(archive(before_files|{'surprise':'x'}),after),(before,archive(after_files|{'index.js':'wrong'})),(before,archive(after_files|{'../escape':'wrong'}))]:
                with self.assertRaises(ValueError):policy.validate_archive_delta(badbefore,badafter)
            proof = {'candidate':c['candidate'],'state':{'functions':rows}}
            policy.verify_test_sources(proof)
            policy.verify_dedicated_receipt(dedicated,proof)
            with self.assertRaises(ValueError): policy.verify_dedicated_receipt(dedicated+b" ",proof)
            mismatch=deepcopy(proof);mismatch["state"]["functions"][0]["revision"]="stale"
            with self.assertRaises(ValueError): policy.verify_dedicated_receipt(dedicated,mismatch)
            stale = deepcopy(proof);stale['state']['functions'][0]['commit']='b'*40
            with self.assertRaises(ValueError):policy.verify_test_sources(stale)
            runtime={'name':history.TARGET,'state':'ACTIVE','environment':'GEN_2','buildConfig':{'runtime':'nodejs22','entryPoint':history.NAME},
                     'serviceConfig':{'environmentVariables':{'LIVEPALMES_HISTORY_IDENTITY_WRITES':'true'},'secretEnvironmentVariables':[{'key':'LIVEPALMES_NAP_PASSWORD','secret':'LIVEPALMES_NAP_PASSWORD'}]}}
            policy.runtime(runtime)
            wrong = deepcopy(runtime);wrong['serviceConfig']['environmentVariables']['LIVEPALMES_HISTORY_IDENTITY_WRITES']='false'
            with self.assertRaises(ValueError):policy.runtime(wrong)
            wrong = deepcopy(runtime);wrong['eventTrigger']={'unexpected':True}
            with self.assertRaises(ValueError):policy.runtime(wrong)


if __name__ == '__main__':
    unittest.main()
