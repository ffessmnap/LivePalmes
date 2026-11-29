"""Verify the two-function TEST contract and rejection cases without cloud access."""
from pathlib import Path
import hashlib
import json
import runpy
import tempfile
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

    def test_recovery_preserves_unrelated_functions_and_hosting(self):
        prior = {"run": 17, "candidate": 'b' * 40}
        previous = [{"name": f"test/{name}", "commit": prior['candidate'], "state": "ACTIVE"} for name in closed.FUNCTIONS]
        unrelated = {"name": "test/unrelated", "commit": 'c' * 40, "state": "ACTIVE"}
        before = {"hosting": {"version": "stable"}, "functions": [{**row, "commit": 'd' * 40} for row in previous] + [unrelated]}
        updated = {**before, "functions": previous + [unrelated]}
        proof = {"candidate": prior['candidate'], "baselineRun": request()['baselineRun'], "selected": closed.FUNCTIONS,
                 "currentTestState": updated, "state": {"functions": previous}, "configurationsUnchanged": True,
                 "otherFunctionsUnchanged": True, "hostingUnchanged": True}

        class Evidence:
            def artifact(self, run, name, directory, path):
                self_args = (run, name, path)
                if self_args != (prior['run'], 'test-backend-proof', closed.WORKFLOW):
                    raise AssertionError(self_args)
                raw = json.dumps(proof).encode()
                directory.mkdir(exist_ok=True)
                (directory / 'test-backend-proof.json').write_bytes(raw)
                return {"event": "workflow_dispatch", "head_branch": "main", "path": path, "run_attempt": 1,
                        "conclusion": "success", "head_sha": prior['candidate'],
                        "repository": {"full_name": closed.REPOSITORY}, "head_repository": {"full_name": closed.REPOSITORY}}

        with tempfile.TemporaryDirectory() as temp, patch.object(closed, 'contract', return_value={"previousSources":prior}):
            prior['proofSha256'] = hashlib.sha256(json.dumps(proof).encode()).hexdigest()
            self.assertEqual(closed.after_previous_sources(request(), before, temp, Evidence()), updated)
            proof['currentTestState'] = {**updated, "functions": previous + [{**unrelated, "state": "FAILED"}]}
            with self.assertRaises(ValueError):
                closed.after_previous_sources(request(), before, temp, Evidence())
            prior['proofSha256'] = hashlib.sha256(json.dumps(proof).encode()).hexdigest()
            with self.assertRaises(ValueError):
                closed.after_previous_sources(request(), before, temp, Evidence())


if __name__ == '__main__':
    unittest.main()
