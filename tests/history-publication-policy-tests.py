"""Check the closed history transport and archive verification without network access."""
import gzip
import hashlib
import io
import json
from email.message import Message
from pathlib import Path
import runpy
import subprocess
import unittest

ROOT = Path(__file__).resolve().parents[1]
router = runpy.run_path(str(ROOT/'tools/production-source-policy.py'))
policy = router['load']('history-publication-policy.py')
fixed = policy.contract()


def git(*args):
    return subprocess.check_output(['git', *args], cwd=ROOT, encoding='utf8').strip()


def test_request():
    test = fixed['test']
    return {key: test[key] for key in ('baselineRun', 'baselineCandidate', 'baselineHosting')} | {
        'schema': 2, 'candidate': fixed['applicationCommit'], 'approval': fixed['approval'],
        'functions': fixed['allowedFunctions'], policy.TEST_MARKER: policy.CONTRACT_SHA256,
    }


def production_request():
    prod = fixed['production']
    return {key: prod[key] for key in ('productionCommit', 'productionHosting')} | {
        'schema': 1, 'candidate': fixed['applicationCommit'], 'testRun': 1, 'freezeTestCandidate': True,
        policy.OPTION: {'schema': 2, 'productionRun': prod['productionRun'], 'approval': fixed['approval'],
                        'functions': fixed['allowedFunctions'], policy.MARKER: policy.CONTRACT_SHA256}
    }


class Archive(io.BytesIO):
    status = 200

    def __init__(self, url, body):
        super().__init__(body)
        self.url = url
        self.headers = Message()
        self.headers['Content-Type'] = 'application/json; charset=utf-8'

    def geturl(self):
        return self.url


class HistoryPublicationTests(unittest.TestCase):
    def test_binds_real_routing_and_path_lists(self):
        request = test_request()
        fingerprints = {policy.NAMES[0]: fixed['test']['readerFingerprint']}
        policy.check_test_sources(request, git, lambda _: fingerprints)
        prod = production_request()
        self.assertIs(router['for_request'](prod), policy)
        paths = git('diff', '--name-only', '--no-renames', prod['productionCommit'], prod['candidate']).splitlines()
        policy.paths(prod, paths, git)
        with self.assertRaises(ValueError):
            policy.paths(prod, paths + ['firebase.json'], git)

    def test_does_not_accept_another_source_or_version(self):
        test = test_request()
        for change in ({'functions': ['exportNapPublicPage']}, {'baselineRun': 1}, {policy.TEST_MARKER: 'wrong'}):
            with self.subTest(change=change), self.assertRaises(ValueError):
                policy.test_manifest(test | change)
        prod = production_request()
        with self.assertRaises(ValueError):
            policy.approved(prod | {policy.OPTION: prod[policy.OPTION] | {'functions': ['exportNapPublicPage']}})
        with self.assertRaises(subprocess.CalledProcessError):
            policy.paths(prod | {'candidate': fixed['test']['baselineCandidate']}, [], git)

    def test_rejects_different_application_or_fingerprints(self):
        def altered(*args):
            if args[:3] == ('diff', '--name-only', '--no-renames'):
                return 'functions/nap-history-reader.js'
            return git(*args)
        with self.assertRaises(ValueError):
            policy.check_test_sources(test_request(), altered, lambda _: {})
        with self.assertRaises(ValueError):
            policy.check_test_sources(test_request(), git, lambda _: {policy.NAMES[0]: 'unexpected'})

    def test_requires_reviewed_bytes_and_version_before_hosting(self):
        body = json.dumps({'version': 'reviewed'}).encode()
        expected = {'archiveVersion': 'reviewed', 'archiveSha256': {'core': hashlib.sha256(body).hexdigest()}}
        def open_reviewed(request, timeout):
            self.assertEqual(request.full_url.split('?')[1], 'action=palmares&archive=core')
            self.assertEqual(request.get_method(), 'GET')
            self.assertIsNone(request.get_header('Authorization'))
            self.assertEqual(timeout, 20)
            return Archive(request.full_url, gzip.compress(body))

        self.assertEqual(policy.archive_receipt('core', expected, open_reviewed)['bytes'], len(body))
        with self.assertRaisesRegex(ValueError, 'differente'):
            policy.archive_receipt('core', expected, lambda req, timeout: Archive(req.full_url, b'{}'))
        with self.assertRaisesRegex(ValueError, 'Version'):
            policy.archive_receipt('core', expected | {'archiveVersion': 'not-reviewed'}, open_reviewed)
        with self.assertRaisesRegex(ValueError, 'indisponible'):
            policy.archive_receipt('core', expected, lambda req, timeout: Archive(req.full_url+'X', body))


if __name__ == '__main__':
    unittest.main()
