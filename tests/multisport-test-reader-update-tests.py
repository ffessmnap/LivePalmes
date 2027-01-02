"""Offline receipt and sources-only reader update checks."""
import copy
import importlib.util
import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

ROOT=Path(__file__).resolve().parents[1]
def load(path):
    s=importlib.util.spec_from_file_location(path, ROOT/path);m=importlib.util.module_from_spec(s);s.loader.exec_module(m);return m
m=load('tools/multisport-test-reader-update.py')
fixtures=load('tests/multisport-test-service-tests.py')
NEW='b'*40


class FakeReader(fixtures.FakeGoogle):
    def __init__(self,rows,backup):
        super().__init__();self.rows=copy.deepcopy(rows);self.prior=backup;self.content=backup;self.updated=0
    def qualify(self): pass
    def policy(self,row):return {'etag':'fixed','bindings':[{'role':'roles/run.invoker','members':['allUsers']}]}
    def archive(self,row,expected):
        assert m.ms.archive_files(self.content)==expected
        return self.content,{'generation':str(self.updated+1),'files':expected,'archiveSha256':m.sha(self.content)}
    def upload(self,data):
        self.next_content=data;return {'bucket':'fixture','object':'new.zip','generation':'2'}
    def request(self,url,method='GET',body=None):
        if method=='PATCH':
            assert url==m.PATCH;assert set(body)=={'name','buildConfig','labels'}
            self.updated+=1;self.content=self.next_content
            row=next(r for r in self.rows if r['name']==m.TARGET)
            row['labels']=body['labels'];row['buildConfig']['source']=body['buildConfig']['source']
            row['serviceConfig']['revision']='multisportreadtest-00002';row['updateTime']='2027-01-02T00:02:00Z'
            return {'done':True}
        return super().request(url,method,body)


class Tests(unittest.TestCase):
    def test_patch_scope(self):
        g=object.__new__(m.Google)
        with self.assertRaises(ValueError):g.request(m.PATCH.replace('livepalmes-test','livepalmes'),'PATCH',{})
        with self.assertRaises(ValueError):g.request(m.ms.API+m.ms.PREFIX.rstrip('/')+'?functionId=multisportReadTest','POST',{})
        with self.assertRaises(ValueError):g.request('https://run.googleapis.com/v2/example:setIamPolicy','POST',{})

    def package(self,folder,candidate):
        src=folder/'source';src.mkdir(parents=True)
        deps={'firebase-admin':'14.5.1','firebase-functions':'7.3.2','mysql2':'3.15.3'}
        m.write(src/'package.json',{'main':'index.cjs','engines':{'node':'22'},'dependencies':deps})
        m.write(src/'package-lock.json',{'packages':{'':{'dependencies':deps}}})
        (src/'index.cjs').write_text('exports.multisportReadTest = () => "'+candidate+'";',encoding='utf-8')
        output=folder/'package';m.ms.pack(src,output,candidate);return output

    def test_update_receipt_preserves_all_123_and_blocks_drift(self):
        with tempfile.TemporaryDirectory() as name,patch.dict(os.environ,{'GITHUB_RUN_ID':str(m.INSTALL_RUN)}):
            root=Path(name);old=self.package(root/'old',fixtures.CANDIDATE);install=fixtures.FakeGoogle()
            m.ms.readiness(old,fixtures.CANDIDATE,install);prior=m.ms.install(old,fixtures.CANDIDATE,install)
            new=self.package(root/'new',NEW);m.write(new/'multisport-test-service-proof.json',prior)
            google=FakeReader(install.rows,(old/'service.zip').read_bytes())
            ready=m.qualify(new,NEW,google);self.assertEqual(google.updated,0)
            google.rows[0]['updateTime']='unexpected'
            with self.assertRaises(ValueError):m.update(new,NEW,google)
            self.assertEqual(google.updated,0);google.rows=copy.deepcopy(install.rows)
            with patch.dict(os.environ,{'GITHUB_RUN_ID':'99'}):proof=m.update(new,NEW,google)
            self.assertEqual(google.updated,1);self.assertEqual(proof['configurationSha256'],ready['configurationSha256'])
            target=m.ms.reader_update_target(proof,{'head_sha':NEW,'id':99},prior)
            self.assertEqual(target['commit'],NEW)
            bad=copy.deepcopy(proof);bad['after']['functions'][0]['revision']='unexpected'
            with self.assertRaises(ValueError):m.ms.reader_update_target(bad,{'head_sha':NEW,'id':99},prior)
            with self.assertRaises(ValueError):m.update(new,NEW,google)
            self.assertEqual(google.updated,1)


if __name__=='__main__':unittest.main()
