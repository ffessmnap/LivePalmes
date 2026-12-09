"""Offline boundary of the Direct series withdrawals TEST source transport."""
import importlib.util
from pathlib import Path
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]


def load(name):
    spec = importlib.util.spec_from_file_location(name, ROOT / 'tools' / name)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


closed = load('direct-series-withdrawals-test-policy.py')
publisher = load('publish-test-standard-sources.py')
production = load('standard-source-policy-v2.py')


class TestDirectSeriesWithdrawalsPolicy(unittest.TestCase):
    def setUp(self):
        original = publisher.load
        loader = patch.object(publisher, 'load', side_effect=lambda name:
            closed if name == 'direct-series-withdrawals-test-policy.py' else original(name))
        loader.start()
        self.addCleanup(loader.stop)
        git = patch.object(closed, 'git', return_value='')
        git.start()
        self.addCleanup(git.stop)
        self.contract = closed.contract()
        self.value = {key: self.contract[key] for key in ('baselineRun', 'baselineCandidate', 'baselineHosting', 'approval')}
        self.value.update({closed.OPTION: closed.CONTRACT_SHA256, 'schema': 2,
                           'candidate': self.contract['applicationCommit'], 'functions': sorted(closed.NAMES)})

    def test_exact_test_contract_does_not_authorize_generic_or_production_transport(self):
        self.assertEqual(publisher.validate(self.value), self.value)
        generic = {k: v for k, v in self.value.items() if k != closed.OPTION}
        with self.assertRaises(ValueError):
            publisher.validate(generic)
        request = {'schema': 1, 'candidate': self.value['candidate'], 'productionCommit': self.value['baselineCandidate'],
                   'productionHosting': 'sites/livepalmes/versions/fixture', 'testRun': 123,
                   'standardSources': {'schema': 2, 'productionRun': 456, 'functions': sorted(closed.NAMES),
                                       'approval': self.value['approval']}}
        with self.assertRaises(ValueError):
            production.approved(request)
        for overrides in ({'schema': 1}, {closed.OPTION: '0' * 64}, {'baselineRun': 1},
                          {'baselineHosting': 'sites/livepalmes-test/versions/another'},
                          {'functions': ['readNapPublicSwimmer']}, {'directAttachments': 'another'},
                          {'approval': {**self.value['approval'], 'text': 'Accord pour un autre sujet'}}):
            with self.subTest(overrides=overrides), self.assertRaises(ValueError):
                publisher.validate({**self.value, **overrides})

    def test_application_anchor_and_complete_fingerprints_are_enforced(self):
        def diff(*args):
            return 'functions/nap-direct-public.js' if args[0] == 'diff' else ''

        with self.assertRaises(ValueError):
            closed.manifest(self.value, diff)
        current = {**self.contract['fingerprints'], 'another': '5' * 64,
                   closed.RETAINED_NAME: self.contract['retained']['candidateFingerprint']}
        previous = {**current, **dict.fromkeys(closed.NAMES, '6' * 64)}
        def compute(sha):
            return previous if sha == self.value['baselineCandidate'] else current

        closed.fingerprints(self.value, compute)
        for change in ({'another': '4' * 64}, {closed.RETAINED_NAME: '3' * 64},
                       {'manageLivePalmesDirect': current['manageLivePalmesDirect']}):
            with self.subTest(change=change), self.assertRaises(ValueError):
                closed.fingerprints(self.value, lambda sha: {**previous, **change}
                                    if sha == self.value['baselineCandidate'] else current)

    def test_transport_uses_retained_history_and_autonomous_identity_checks(self):
        transport = publisher.load('publish-test-direct-sources.py')
        original = publisher.load
        desired = self.contract['fingerprints']
        with patch.object(publisher, 'load', side_effect=lambda name:
                 transport if name == 'publish-test-direct-sources.py' else original(name)), \
             patch.object(publisher, 'selection', return_value=sorted(closed.NAMES)) as select, \
             patch.object(transport.cycle, 'test_backend_fingerprints', return_value=desired):
            ready = publisher.configured(self.value)
            self.assertFalse(ready.CHECK_OPERATIONAL_CONTROLS)
            self.assertEqual(ready.ALLOWED, closed.NAMES)
            self.assertEqual(ready.select([], self.value['candidate'], {}), sorted(closed.NAMES))
            self.assertEqual(select.call_args.args[4], self.contract['retained'])
            self.assertEqual(select.call_args.args[5].DEDICATED_NAMES,
                             {'initializeNapHistoryIdentityTest', 'manageNapHistoryIdentity'})


if __name__ == '__main__':
    unittest.main()
