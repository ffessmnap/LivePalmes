"""Offline contract and non-interference tests for the dedicated TEST service."""
import copy
import importlib.util
import json
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location('ms_test', ROOT / 'tools/multisport-test-service.py')
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)
CANDIDATE = 'a' * 40
ARCHIVE = 'b' * 64


def inventory():
    account = m.contract()['runtimeAccount']
    names = [m.contract()['runtimeReference'], 'getCurrentAccessUser'] + [f'f{i}' for i in range(121)]
    return [{'name': m.PREFIX + n, 'state': 'ACTIVE', 'updateTime': '2027-01-02T00:00:00Z',
             'labels': {'livepalmes-commit': CANDIDATE}, 'serviceConfig': {'revision': n + '-rev',
             'serviceAccountEmail': account, 'secretEnvironmentVariables': [
                 {'key': 'LIVEPALMES_NAP_PASSWORD', 'secret': m.SECRET, 'version': '1'}]}} for n in names]


class FakeGoogle:
    def __init__(self):
        self.rows = inventory()
        self.binding = []
        self.created = 0

    def snapshot(self):
        return copy.deepcopy(self.rows), {'functions': sorted([m.function_record(r) for r in self.rows], key=lambda r:r['name']),
            'hosting': {'name':'test', 'version':'test-version'}, 'rules': {'firestore':'r1','storage':'r2'}}

    def permissions(self, account):
        assert account == m.contract()['runtimeAccount']

    def upload(self, data):
        return {'bucket':'fixture', 'object':'source.zip', 'generation':'1'}

    def request(self, url, method='GET', body=None):
        assert m.allowed_api(url, method), (url, method)
        if method == 'POST' and 'functionId=' in url:
            self.created += 1
            row = copy.deepcopy(body)
            row['state'] = 'ACTIVE'
            row['updateTime'] = '2027-01-02T00:00:01Z'
            row['serviceConfig']['revision'] = 'multisportreadtest-00001'
            row['serviceConfig']['service'] = f'projects/{m.PROJECT}/locations/{m.REGION}/services/{m.NAME.lower()}'
            self.rows.append(row)
            return {'done': True}
        if url.endswith(':getIamPolicy'):
            return {'etag':'current', 'bindings': self.binding}
        if url.endswith(':setIamPolicy'):
            self.binding = body['policy']['bindings']
            return {}
        if url == m.API + m.TARGET:
            return copy.deepcopy(next(r for r in self.rows if r['name'] == m.TARGET))
        raise AssertionError('Unexpected API')

    def wait(self, operation):
        assert operation['done']

    def attest_archive(self, row, expected):
        assert row['name'] == m.TARGET
        return {'generation':'1','files':expected}

    def no_session(self):
        return 401


class Tests(unittest.TestCase):
    def test_api_target_and_methods(self):
        valid = [(m.API + m.PREFIX.rstrip('/') + '?functionId=' + m.NAME, 'POST'),
                 (m.API + m.TARGET, 'GET'), (m.API + m.TARGET + ':generateDownloadUrl', 'POST')]
        for url, method in valid:
            self.assertTrue(m.allowed_api(url, method))
            self.assertFalse(m.allowed_api(url.replace('livepalmes-test','livepalmes'),method))
        self.assertFalse(m.allowed_api(m.API + m.TARGET,'DELETE'))
        self.assertFalse(m.allowed_api(m.API + m.PREFIX.rstrip('/') + '?functionId=readNapPublicSwimmer','POST'))
        self.assertFalse(m.allowed_api('https://secretmanager.googleapis.com/v1/projects/livepalmes-test/secrets/LIVEPALMES_NAP_RECIPE_CONFIG/versions/1:access','GET'))
        self.assertFalse(m.allowed_api('https://firebasehosting.googleapis.com/v1beta1/sites/livepalmes-test/releases','POST'))

    def package(self, root):
        src = root / 'source'
        src.mkdir()
        deps = {'firebase-admin':'14.5.1','firebase-functions':'7.3.2','mysql2':'3.15.3'}
        m.write(src/'package.json',{'main':'index.cjs','engines':{'node':'22'},'dependencies':deps})
        m.write(src/'package-lock.json',{'packages':{'':{'dependencies':deps}}})
        (src/'index.cjs').write_text('exports.multisportReadTest = () => {};',encoding='utf8')
        out = root/'package'
        m.pack(src,out,CANDIDATE)
        return out

    def test_creation_and_receipt(self):
        with tempfile.TemporaryDirectory() as tmp, patch.dict(os.environ, {'GITHUB_RUN_ID':'42'}):
            directory = self.package(Path(tmp))
            google = FakeGoogle()
            plan = m.readiness(directory,CANDIDATE,google)
            receipt = m.install(directory,CANDIDATE,google)
            self.assertEqual(google.created,1)
            self.assertEqual(receipt['before'],plan['before'])
            self.assertEqual(receipt['after']['functions'].__len__(),124)
            proven=m.receipt_target(receipt,{'head_sha':CANDIDATE,'id':42})
            before={'hosting':receipt['before']['hosting'],'functions':[
                {k:v for k,v in row.items() if k!='configurationSha256'} for row in receipt['before']['functions']]}
            after={'hosting':receipt['after']['hosting'],'functions':[
                {k:v for k,v in row.items() if k!='configurationSha256'} for row in receipt['after']['functions']]}
            self.assertEqual(m.added_service(before,after),proven)
            bad=copy.deepcopy(after);bad['functions'][0]['revision']='other'
            self.assertIsNone(m.added_service(before,bad))
            bad=copy.deepcopy(after);bad['functions'].append({'name':m.PREFIX+'unknown'})
            self.assertIsNone(m.added_service(before,bad))
            bad=copy.deepcopy(receipt);bad['after']['hosting']['version']='different'
            with self.assertRaises(ValueError): m.receipt_target(bad,{'head_sha':CANDIDATE,'id':42})
            with self.assertRaises(ValueError): m.install(directory,CANDIDATE,google)
            self.assertEqual(google.created,1)
            observed = m.verify_installed(directory,CANDIDATE,google)
            self.assertEqual(observed['observed'],receipt['after'])
            google.rows[0]['updateTime']='unexpected'
            with self.assertRaises(ValueError): m.verify_installed(directory,CANDIDATE,google)
            self.assertEqual(google.created,1)

    def test_event_filter_order_is_not_configuration_drift(self):
        row = inventory()[0]
        row['eventTrigger'] = {'eventType': 'fixture.event', 'eventFilters': [
            {'attribute': 'database', 'value': '(default)'},
            {'attribute': 'document', 'value': 'clubs/{id}'},
            {'attribute': 'namespace', 'value': '(default)'},
        ]}
        reordered = copy.deepcopy(row)
        reordered['eventTrigger']['eventFilters'].reverse()
        self.assertEqual(m.function_record(row), m.function_record(reordered))
        changed = copy.deepcopy(reordered)
        changed['eventTrigger']['eventFilters'][0]['value'] = 'another'
        self.assertNotEqual(m.function_record(row), m.function_record(changed))
        changed = copy.deepcopy(row)
        changed['eventTrigger']['eventFilters'].append(copy.deepcopy(changed['eventTrigger']['eventFilters'][0]))
        self.assertNotEqual(m.function_record(row), m.function_record(changed))
        self.assertEqual(len(row['eventTrigger']['eventFilters']), 3)

    def test_drift_and_tampered_package_block_creation(self):
        with tempfile.TemporaryDirectory() as tmp, patch.dict(os.environ, {'GITHUB_RUN_ID':'42'}):
            directory=self.package(Path(tmp));google=FakeGoogle();m.readiness(directory,CANDIDATE,google)
            google.rows[0]['updateTime']='changed'
            with self.assertRaises(ValueError): m.install(directory,CANDIDATE,google)
            self.assertEqual(google.created,0)
            (directory/'service.zip').write_bytes(b'tampered')
            with self.assertRaises(ValueError): m.check_package(directory,CANDIDATE)


if __name__ == '__main__':
    unittest.main()
