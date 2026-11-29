import importlib.util
import json
import os
from pathlib import Path
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]


def load(filename):
    spec = importlib.util.spec_from_file_location(filename, ROOT/'tools'/filename)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


cycle = load('release-cycle.py')
closure = load('history-production-closure.py')
source = load('standard-source-publish.py')
verify = load('verify-production-receipt.py')


class RedirectTests(unittest.TestCase):
    def setUp(self):
        self.rule = {'source': '/public.html', 'destination': '/', 'type': 301}
        self.response = {'path': 'public.html', 'mode': 'redirect', 'location': '/?release=123', 'status': 301, 'run': '123'}

    def test_accepts_exact_public_redirect(self):
        self.assertEqual(source.redirect_rule([self.rule], 'public.html'), self.rule)
        self.assertTrue(source.redirect_matches(self.response, self.rule))
        self.assertIsNone(source.redirect_rule([self.rule], 'portail.html'))

    def test_rejects_followed_or_foreign_redirect(self):
        for change in [{'status': 200}, {'status': 302}, {'location': '/portail.html?release=123'},
                       {'location': '/?release=999'}, {'location': '//example.org/?release=123'},
                       {'location': '/?release=123#home'}]:
            with self.subTest(change=change):
                self.assertFalse(source.redirect_matches({**self.response, **change}, self.rule))
        with self.assertRaises(ValueError):
            source.redirect_rule([self.rule, self.rule], 'public.html')

    def test_receipt_keeps_static_byte_checks(self):
        data = {'firebase.json': json.dumps({'hosting': {'redirects': [self.rule]}}).encode(),
                'other.js': b'expected'}
        def blob(commit, name):
            return data[name]

        sha = verify.sha256(data['other.js'])
        static = {'path': 'other.js', 'status': 200, 'expectedSha256': sha, 'actualSha256': sha}
        manifest = {'candidate': closure.CANDIDATE, 'staticPaths': ['public.html', 'other.js']}
        result = verify.verify_pages(cycle, manifest, [self.response, static], 123, blob)
        self.assertEqual(result, {'staticFilesVerified': 1, 'redirectsVerified': 1, 'serverHomeHeadVerified': 0})
        with self.assertRaises(ValueError):
            verify.verify_pages(cycle, manifest, [self.response, {**static, 'actualSha256': 'wrong'}], 123, blob)
        with self.assertRaises(ValueError):
            verify.verify_pages(cycle, manifest, [self.response, static], 999, blob)


class RecoveryTests(unittest.TestCase):
    def setUp(self):
        self.run = {'id': closure.ORIGIN, 'head_sha': closure.ORIGIN_HEAD, 'head_branch': 'main',
                    'path': closure.RELEASE, 'status': 'completed', 'conclusion': 'failure', 'run_attempt': 1}

    def test_only_exact_completed_main_attempt_is_recognized(self):
        self.assertTrue(closure.origin_matches(self.run))
        for change in [{'id': 42}, {'head_branch': 'preview'}, {'run_attempt': 2},
                       {'path': closure.WORKFLOW}, {'head_sha': 'other'}, {'conclusion': 'success'}]:
            with self.subTest(change=change):
                self.assertFalse(closure.accept(cycle, Path('.'), {**self.run, **change}))

    def test_recovery_is_not_a_default_or_a_skip(self):
        workflow = 'livepalmes-production-release.yml'
        with patch.object(cycle, 'latest_run_info', return_value=self.run):
            with self.assertRaises(ValueError):
                cycle.latest_run(workflow)
            self.assertEqual(cycle.latest_run(workflow, verify_failed_reference=closure.origin_matches), closure.ORIGIN)
            with self.assertRaises(ValueError):
                cycle.latest_run(workflow, skip=1, verify_failed_reference=closure.origin_matches)
            with self.assertRaises(ValueError):
                cycle.latest_run('livepalmes-test-common.yml', verify_failed_reference=closure.origin_matches)

    def test_missing_closure_remains_blocked(self):
        with patch.dict(os.environ, {'GITHUB_REPOSITORY': 'ffessmnap/LivePalmes'}), patch.object(
                cycle, 'gh', return_value={'workflow_runs': []}), self.assertRaisesRegex(ValueError, 'officielle absente'):
            closure.accept(cycle, Path('.'), self.run)


if __name__ == '__main__':
    unittest.main()
