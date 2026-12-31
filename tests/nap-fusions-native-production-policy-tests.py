"""Offline rejection tests for native swimmer source policy; no cloud access."""
import hashlib
import importlib.util
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]

def load(name):
    spec = importlib.util.spec_from_file_location(name, ROOT / 'tools' / name)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module

native = load('nap-fusions-native-production-policy.py')
router = load('production-source-policy.py')
APPROVAL = {'threadId': 'a'*8+'-'+ 'a'*4+'-'+ 'a'*4+'-'+ 'a'*4+'-'+ 'a'*12,
            'messageId': 'b'*8+'-'+ 'b'*4+'-'+ 'b'*4+'-'+ 'b'*4+'-'+ 'b'*12,
            'text': 'Accord strictement fictif pour les tests locaux.'}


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
    def test_native_scope_and_router(self):
        c = contract(native, native.NAMES) | {'nativeApproval': APPROVAL}
        with tempfile.TemporaryDirectory() as folder:
            policy = instance(Path(folder), native, native.NativeLinkPolicy, c)
            value = request(policy,c)
            self.assertEqual(policy.approved(value), native.NAMES)
            with patch.object(router,'load',return_value=type('M',(),{'policy':policy})), self.assertRaises(ValueError):
                router.for_request(value | {'candidate':'x'*40})
            for change in ({'functions': native.NAMES[:-1]}, {native.MARKER:'wrong'}, {'approval':{}}, {'productionRun':124}):
                with self.assertRaises(ValueError): policy.approved(value | {'standardSources':value['standardSources'] | change})
            wrong = c | {'allowedFunctions': ['notAuthorized']}
            bad = instance(Path(folder), native, native.NativeLinkPolicy, wrong)
            with self.assertRaises(ValueError): bad.approved(request(bad,wrong))


if __name__ == '__main__':
    unittest.main()
