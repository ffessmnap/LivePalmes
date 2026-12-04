"""Offline bounds for the TEST deployment of the shared WinPalme TXT."""
import runpy
from pathlib import Path
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
publisher = runpy.run_path(str(ROOT / 'tools/publish-test-standard-sources.py'))


class WinPalmeTxtTest(unittest.TestCase):
    policy_path = 'winpalme-txt-test-policy.py'

    def setUp(self):
        self.policy = publisher['load'](self.policy_path)

    def request(self):
        policy = self.policy
        closed = policy.contract()
        return {**{k: closed[k] for k in ('baselineRun', 'baselineCandidate', 'baselineHosting', 'approval')},
                'schema': 2, 'candidate': closed['applicationCommit'], 'functions': closed['allowedFunctions'],
                policy.OPTION: policy.CONTRACT_SHA256}

    def test_exact_authorization_and_candidate(self):
        policy = self.policy
        request = self.request()
        with patch.object(policy, 'git', return_value=''):
            self.assertEqual(policy.manifest(request), policy.contract())
            for changes in ({'schema': 1}, {'baselineRun': 123}, {policy.OPTION: '0' * 64},
                            {'functions': sorted(policy.NAMES | policy.ORDINARY)},
                            {'approval': {**request['approval'], 'text': 'different'}}):
                with self.subTest(changes=changes), self.assertRaises(ValueError):
                    policy.manifest({**request, **changes})
        with patch.object(policy, 'git', side_effect=['', 'functions/nap-notification-txt.js']):
            with self.assertRaises(ValueError):
                policy.manifest(request)

    def test_full_scope_and_preserved_history(self):
        policy = self.policy
        request = self.request()
        contract = policy.contract()
        retained = contract['retained']
        desired = {**contract['fingerprints'], retained['name']: retained['candidateFingerprint'], 'other': '1' * 64}
        baseline = {**desired, **dict.fromkeys(policy.NAMES | policy.ORDINARY, '2' * 64)}
        with patch.object(policy, 'git', return_value=''):
            policy.fingerprints(request, lambda sha: baseline if sha == request['baselineCandidate'] else desired)
            for bad in [{**baseline, 'other': '0' * 64}, {**baseline, **{retained['name']: '0' * 64}},
                        {**baseline, **{next(iter(policy.ORDINARY)): desired[next(iter(policy.ORDINARY))]}}]:
                with self.assertRaises(ValueError):
                    policy.fingerprints(request, lambda sha: bad if sha == request['baselineCandidate'] else desired)

    def test_marker_stays_in_the_standard_test_only(self):
        policy = self.policy
        request = self.request()
        original = publisher['load']
        with patch.dict(publisher['validate'].__globals__,
                        {'load': lambda name: policy if name == self.policy_path else original(name)}):
            with patch.object(policy, 'git', return_value=''):
                self.assertEqual(publisher['validate'](request), request)
                other = 'winpalmeRoster' if policy.OPTION == 'winpalmeTxtParity' else 'winpalmeTxtParity'
                with self.assertRaises(ValueError):
                    publisher['validate']({**request, other: '0' * 64})
        request.pop(policy.OPTION)
        with self.assertRaises(ValueError):
            publisher['validate'](request)


class WinPalmeRosterTest(WinPalmeTxtTest):
    policy_path = 'winpalme-roster-test-policy.py'


class WinPalmeMastersRelaysTest(WinPalmeTxtTest):
    policy_path = 'winpalme-masters-relays-test-policy.py'


if __name__ == '__main__':
    unittest.main()
