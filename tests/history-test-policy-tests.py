"""Verify the two-function TEST contract and rejection cases without cloud access."""
from pathlib import Path
import runpy
import unittest
from unittest.mock import patch

root = Path(__file__).resolve().parents[1]
publisher = runpy.run_path(str(root / 'tools/publish-test-standard-sources.py'))
closed = publisher['load']('history-test-policy.py')
policy = publisher['policy']
contract = closed.contract()
target = 'a' * 40


def request():
    return {key: contract[key] for key in ('baselineRun', 'baselineCandidate', 'baselineHosting', 'approval')} | {
        'schema': 2, 'functions': contract['allowedFunctions'], 'candidate': target,
        closed.OPTION: closed.CONTRACT_SHA256,
    }


def git(*args):
    if args[0] == 'merge-base':
        assert args[2:] == (contract['applicationCommit'], target)
        return ''
    if args[0] == 'diff':
        return 'tools/history-test-policy.py'
    assert args[0] == 'rev-parse'
    commit, path = args[1].split(':')
    if path == closed.INDEX:
        return contract['indexBefore'] if commit == contract['baselineCandidate'] else contract['indexAfter']
    return 'same'


class HistoryPolicyTests(unittest.TestCase):
    def test_only_exact_manifest(self):
        original = publisher['load']
        with patch.object(closed, 'git', side_effect=git), patch.dict(publisher['validate'].__globals__, {
            'load': lambda name: closed if name == 'history-test-policy.py' else original(name)
        }):
            self.assertEqual(publisher['validate'](request()), request())
            for change in ({'schema': 1}, {'functions': ['exportNapPublicPage']}, {'baselineRun': 1},
                           {closed.OPTION: 'wrong'}, {'swimmerCareer': 'extra'}, {'approval': {}}):
                with self.subTest(change=change), self.assertRaises(ValueError):
                    publisher['validate'](request() | change)

    def test_only_exact_application(self):
        paths = [closed.INDEX]
        fingerprints = contract['fingerprints'] | {'unrelated': 'same'}
        closed.check_sources(request(), paths, policy, git, lambda sha: fingerprints)
        with self.assertRaises(ValueError):
            closed.check_sources(request(), paths, policy, lambda *args: 'firebase.json' if args[0] == 'diff' else git(*args), lambda sha: fingerprints)
        with self.assertRaises(ValueError):
            closed.check_sources(request(), paths, policy, git, lambda sha: fingerprints | {'unrelated': sha})


if __name__ == '__main__':
    unittest.main()
