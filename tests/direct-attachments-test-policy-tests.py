"""Offline boundaries for the national Direct attachments TEST source contract."""
import importlib.util
from pathlib import Path
import unittest
from unittest.mock import patch
from types import SimpleNamespace

ROOT = Path(__file__).resolve().parents[1]
def load(name):
    spec=importlib.util.spec_from_file_location(name,ROOT/'tools'/name)
    module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module);return module

closed=load('direct-attachments-test-policy.py')
publisher=load('publish-test-standard-sources.py')
production=load('standard-source-policy-v2.py')

class Tests(unittest.TestCase):
    def setUp(self):
        original=publisher.load
        loader=patch.object(publisher,'load',side_effect=lambda name:closed if name=='direct-attachments-test-policy.py' else original(name))
        loader.start();self.addCleanup(loader.stop)
        git=patch.object(closed,'git',return_value='')
        git.start();self.addCleanup(git.stop)

    def request(self):
        c=closed.contract()
        return {**{key:c[key] for key in ('baselineRun', 'baselineCandidate', 'baselineHosting')},
                'approval':c['approval'],
                'schema':2,'candidate':c['applicationCommit'],'functions':c['allowedFunctions'],
                closed.OPTION:closed.CONTRACT_SHA256}

    def test_closed_manifest_and_each_changed_boundary(self):
        value=self.request();self.assertEqual(publisher.validate(value),value)
        for delta in [{'schema':1},{closed.OPTION:'0'*64},{'functions':['readNapPublicSwimmer']},
                      {'functions':value['functions']+['storeCompetitionPdf']},{'baselineRun':0},
                      {'baselineCandidate':'bad'},{'baselineHosting':'sites/livepalmes/versions/no'},
                      {'approval':{**value['approval'],'messageId':'00000000-0000-0000-0000-000000000001'}},
                      {'a5Retirement':'other'},{'configurationChanges':True}]:
            with self.subTest(delta=delta),self.assertRaises(ValueError):publisher.validate({**value,**delta})

    def test_ordinary_and_production_still_refuse_manage(self):
        value=self.request();value.pop(closed.OPTION)
        with self.assertRaises(ValueError):publisher.validate(value)
        self.assertNotIn('manageLivePalmesDirect',publisher.policy.eligible())
        request={'schema':1,'candidate':value['candidate'],'productionCommit':value['baselineCandidate'],
                 'productionHosting':'sites/livepalmes/versions/unchanged','testRun':12,
                 'standardSources':{'schema':2,'productionRun':11,'functions':value['functions'],
                                    'approval':value['approval']}}
        with self.assertRaises(ValueError):production.approved(request)

    def test_changed_application_or_any_function_fingerprint_is_rejected(self):
        value=self.request();c=closed.contract()
        def fake(*args):return 'functions/nap-direct-store.js' if args[0]=='diff' else ''
        with self.assertRaises(ValueError):closed.manifest(value,fake)
        def tooling(*args):return 'tools/publish-test-standard-sources.py' if args[0]=='diff' else ''
        self.assertEqual(closed.manifest(value,tooling),c)
        anchored={**c['fingerprints'],'untouched':'0'*64,
                  closed.RETAINED_NAME:c['retained']['candidateFingerprint']}
        closed.fingerprints(value,lambda sha:anchored)
        count=0
        def corrupt(sha):
            nonlocal count
            count+=1
            return {**anchored,'untouched':'1'*64} if count==1 else anchored
        with self.assertRaises(ValueError):closed.fingerprints(value,corrupt)
        with self.assertRaises(ValueError):
            closed.fingerprints(value,lambda sha:{**anchored, closed.RETAINED_NAME:'3'*64}
                                if sha==value['baselineCandidate'] else anchored)

    def test_transport_still_calculates_every_dependency(self):
        value=self.request();c=closed.contract();before=[{'name':publisher.PREFIX+n,'state':'ACTIVE',
            'labels':{'livepalmes-commit':'a'*40}} for n in c['allowedFunctions']+['other']]
        def fp(sha):return {**{n:('1' if sha=='a'*40 else '2')*64 for n in c['allowedFunctions']},'other':'0'*64}
        self.assertEqual(publisher.selection(before,value['candidate'],value['functions'],fp),value['functions'])
        with self.assertRaises(ValueError):publisher.selection(before,value['candidate'],['readNapPublicSwimmer'],fp)
        transport=publisher.load('publish-test-direct-sources.py');original=publisher.load
        with patch.object(publisher,'load',side_effect=lambda name:transport if name=='publish-test-direct-sources.py' else original(name)), \
             patch.object(transport.cycle,'test_backend_fingerprints',return_value=c['fingerprints']):
            configured=publisher.configured(value)
            self.assertFalse(configured.CHECK_OPERATIONAL_CONTROLS)
            self.assertEqual(configured.ALLOWED,closed.NAMES)
        source=(ROOT/'tools/publish-test-standard-sources.py').read_text()
        self.assertIn("load('direct-attachments-test-policy.py').fingerprints(value",source)
        self.assertIn("policy.source_paths(value['baselineCandidate'], sha, paths",source)
        self.assertIn("url.endswith('?updateMask=build_config.source,labels')",source)

    def test_retains_only_the_exact_observed_history_revision(self):
        value=self.request()
        retained=closed.contract()['retained']
        ordinary='a'*40
        rows=[{'name':publisher.PREFIX+n,'state':'ACTIVE','labels':{'livepalmes-commit':ordinary}}
              for n in value['functions']+['other']]
        history={'name':publisher.PREFIX+retained['name'],'state':'ACTIVE',
                 'labels':{'livepalmes-commit':retained['commit']},
                 'serviceConfig':{'revision':retained['revision']},'updateTime':retained['updateTime']}
        def fp(sha, *, unexpected=False):
            return {**{n:('2' if sha==value['candidate'] else '1')*64 for n in value['functions']},
                    'other':('3' if unexpected and sha==value['candidate'] else '0')*64,
                    retained['name']:retained['deployedFingerprint' if sha==retained['commit'] else 'candidateFingerprint']}
        self.assertEqual(publisher.selection(rows+[history],value['candidate'],value['functions'],fp,retained),
                         value['functions'])
        for inventory in [rows,rows+[{**history,'updateTime':'changed'}],
                          rows+[{**history,'serviceConfig':{'revision':'changed'}}],
                          rows+[{**history,'labels':{'livepalmes-commit':ordinary}}]]:
            with self.assertRaises(ValueError):
                publisher.selection(inventory,value['candidate'],value['functions'],fp,retained)
        with self.assertRaises(ValueError):
            publisher.selection(rows+[history],value['candidate'],value['functions'],
                                lambda sha:fp(sha,unexpected=True),retained)
        with self.assertRaises(ValueError):
            publisher.selection(rows+[history],value['candidate'],value['functions'],fp)

    def test_isolated_history_builds_are_compared_and_never_selected(self):
        desired='a'*40
        installed='b'*40
        names=['manageLivePalmesDirect']
        entries=[{'name':publisher.PREFIX+n,'state':'ACTIVE','labels':{'livepalmes-commit':installed}}
                 for n in names+sorted(closed.DEDICATED_NAMES)]
        common=lambda sha:{names[0]:sha}
        dedicated=SimpleNamespace(DEDICATED_NAMES=closed.DEDICATED_NAMES,
                                  dedicated_fingerprints=lambda sha:dict.fromkeys(closed.DEDICATED_NAMES,'same'))
        self.assertEqual(publisher.selection(entries,desired,names,common,dedicated=dedicated),names)
        with self.assertRaises(ValueError):
            publisher.selection(entries[:-1],desired,names,common,dedicated=dedicated)
        dedicated.dedicated_fingerprints=lambda sha:dict.fromkeys(closed.DEDICATED_NAMES,sha)
        with self.assertRaises(ValueError):
            publisher.selection(entries,desired,names,common,dedicated=dedicated)

if __name__=='__main__':unittest.main()
