"""Offline checks for the exact home cache TEST source authorization."""
from pathlib import Path
import runpy
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
publisher = runpy.run_path(str(ROOT / 'tools/publish-test-standard-sources.py'))
closed = publisher['load']('home-cdn-cache-test-policy.py')
policy = publisher['policy']
contract = closed.contract()
baseline = contract['baselineCandidate']
application = contract['applicationCommit']
candidate = 'a' * 40


def request():
    return {key: contract[key] for key in ('baselineRun', 'baselineHosting', 'baselineCandidate', 'approval')} | {
        'schema': 2, 'functions': closed.FUNCTIONS, 'candidate': candidate, closed.OPTION: closed.CONTRACT_SHA256,
    }


def git_fixture(*args):
    if args[0] == 'merge-base':
        assert args == ('merge-base', '--is-ancestor', application, candidate)
        return ''
    if args[0] == 'diff':
        return 'tools/home-cdn-cache-test-policy.py'
    assert args[0] == 'rev-parse'
    sha, path = args[1].split(':')
    if path == closed.INDEX:
        return contract['indexBefore'] if sha == baseline else contract['indexAfter']
    return 'identical'


def hashes(sha):
    return {'readNapPublicSwimmer': 'before' if sha == baseline else contract['fingerprints']['readNapPublicSwimmer'],
            'exportNapPublicPage': contract['retained']['candidateFingerprint'], 'other': 'same'}


class HomeCacheTests(unittest.TestCase):
    def test_exact_manifest(self):
        original = publisher['load']
        with patch.object(closed, 'git', side_effect=git_fixture), patch.dict(publisher['validate'].__globals__, {
            'load': lambda name: closed if name == 'home-cdn-cache-test-policy.py' else original(name)
        }):
            self.assertEqual(publisher['validate'](request()), request())
            for change in [{'schema': 1}, {closed.OPTION: 'wrong'}, {'approval': {}}, {'baselineRun': 1},
                           {'baselineCandidate': candidate}, {'baselineHosting': 'sites/livepalmes/versions/test'},
                           {'functions': ['exportNapPublicPage']}, {'historyPublic': 'another'}]:
                with self.subTest(change=change), self.assertRaises(ValueError):
                    publisher['validate'](request() | change)

    def test_only_approved_reader_can_change(self):
        def check(git=git_fixture, paths=(closed.INDEX,), calculate=hashes):
            closed.check_sources(request(), paths, policy, git, calculate)
        check()
        for ref in (baseline + ':' + closed.INDEX, candidate + ':' + closed.INDEX,
                    application + ':firebase.json', candidate + ':functions/package.json'):
            with self.subTest(ref=ref), self.assertRaises(ValueError):
                check(git=lambda *args: 'different' if args == ('rev-parse', ref) else git_fixture(*args))
        with self.assertRaises(ValueError):
            check(git=lambda *args: 'portail.html' if args[0] == 'diff' else git_fixture(*args))
        with self.assertRaises(ValueError):
            check(paths=('migrations/other.sql',))
        with self.assertRaises(ValueError):
            check(calculate=lambda sha: hashes(sha) | {'other': 'different' if sha != baseline else 'same'})
        with self.assertRaises(ValueError):
            check(calculate=lambda sha: hashes(sha) | {'exportNapPublicPage': 'different'})
        with self.assertRaises(ValueError):
            policy.source_paths(baseline, candidate, [closed.INDEX], git_fixture)


if __name__ == '__main__':
    unittest.main()
