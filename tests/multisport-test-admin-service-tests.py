"""Offline administration TEST creation and migration receipt checks."""
import importlib.util
import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
import copy

ROOT=Path(__file__).resolve().parents[1]
def load(path):
    s=importlib.util.spec_from_file_location(path,ROOT/path);module=importlib.util.module_from_spec(s);s.loader.exec_module(module);return module
m=load('tools/multisport-test-admin-service.py')
fixtures=load('tests/multisport-test-reader-update-tests.py')
CANDIDATE='c'*40


class FakeAdmin(fixtures.fixtures.FakeGoogle):
    def __init__(self,rows):
        super().__init__();self.rows=copy.deepcopy(rows);self.created=0
    def upload(self,data):self.content=data;return {'bucket':'fixture','object':'admin.zip','generation':'1'}
    def request(self,url,method='GET',body=None):
        if method=='POST' and url.endswith('?functionId='+m.NAME):
            self.created+=1;row=copy.deepcopy(body);row['state']='ACTIVE';row['updateTime']='2027-01-02T00:03:00Z';row['serviceConfig']['revision']='multisportadmintest-00001';row['serviceConfig']['service']=f'projects/{m.PROJECT}/locations/{m.ms.REGION}/services/{m.NAME.lower()}';self.rows.append(row);return {'done':True}
        if url==m.ms.API+m.TARGET:return copy.deepcopy(next(r for r in self.rows if r['name']==m.TARGET))
        if url.endswith(':getIamPolicy'):return {'etag':'current','bindings':self.binding}
        if url.endswith(':setIamPolicy'):self.binding=body['policy']['bindings'];return {}
        return super().request(url,method,body)
    def archive_admin(self,row,expected):
        assert row['name']==m.TARGET and m.ms.archive_files(self.content)==expected
        return {'generation':'1','files':expected,'archiveSha256':m.sha(self.content)}
    def no_session_admin(self):return [401,401,403]


class Tests(unittest.TestCase):
    def migration(self,root,reader_run):
        return {'schema':1,'project':m.PROJECT,'readerUpdateRun':reader_run,'mode':'apply','passed':True,'productionTouched':False,
                'targetDigest':m.contract()['recipeTargetDigest'],'applicationProofSha256':'a'*64,'migrationSha256':m.sha((root/'004.sql').read_bytes()),
                'initialMigrations':['001-r10','002-r11-preview'],'finalMigrations':['001-r10','002-r11-preview','004-r13-discipline-admin'],
                'createdTables':['ms_discipline_changes'],'initialMsTables':23,'finalMsTables':24,
                'nativeBefore':{'tables':88,'rows':1401513,'sha256':'b'*64},'nativeComparison':{'equal':True,'referenceTables':88,'candidateTables':88,'differences':[]},
                'nativeUnchanged':True,'clubsBefore':1965,'clubsAfter':1965,'schemaScopedRW':True,'tlsConfirmed':True,'completedAtUtc':'2027-01-02T00:02:30Z'}

    def test_creation_after_migration_keeps_all_prior_services(self):
        with tempfile.TemporaryDirectory() as name,patch.dict(os.environ,{'GITHUB_RUN_ID':str(m.reader.INSTALL_RUN)}):
            root=Path(name);(root/'004.sql').write_text('fixture DDL')
            old=fixtures.Tests().package(root/'old',fixtures.fixtures.CANDIDATE);g=fixtures.fixtures.FakeGoogle()
            m.ms.readiness(old,fixtures.fixtures.CANDIDATE,g);original=m.ms.install(old,fixtures.fixtures.CANDIDATE,g)
            upd=fixtures.Tests().package(root/'reader',fixtures.NEW);m.write(upd/'multisport-test-service-proof.json',original)
            reader=fixtures.FakeReader(g.rows,(old/'service.zip').read_bytes());m.reader.qualify(upd,fixtures.NEW,reader)
            with patch.dict(os.environ,{'GITHUB_RUN_ID':'99'}):updated=m.reader.update(upd,fixtures.NEW,reader)
            admin_src=root/'admin-src';admin_src.mkdir();deps=m.read(old.parent/'source/package.json');m.write(admin_src/'package.json',deps);m.write(admin_src/'package-lock.json',m.read(old.parent/'source/package-lock.json'));(admin_src/'index.cjs').write_text('exports.multisportAdminTest=()=>{};')
            d=root/'admin';m.pack(admin_src,d,CANDIDATE);m.write(d/'multisport-test-service-proof.json',original);m.write(d/'multisport-test-reader-update-proof.json',updated)
            migration=self.migration(root,99);m.write(d/'migration-004-test.json',migration);m.write(root/'migration.json',migration)
            admin=FakeAdmin(reader.rows)
            with patch.object(m,'SQL',root/'004.sql'),patch.object(m,'MIGRATION_FILE',root/'migration.json'):
                proof=m.readiness(d,CANDIDATE,admin);self.assertEqual(admin.created,0)
                modified=copy.deepcopy(migration);modified['nativeComparison']['equal']=False
                with self.assertRaises(ValueError):m.validate_migration(modified,99)
                admin.rows[0]['updateTime']='different'
                with self.assertRaises(ValueError):m.install(d,CANDIDATE,admin)
                self.assertEqual(admin.created,0);admin.rows=copy.deepcopy(reader.rows)
                with patch.dict(os.environ,{'GITHUB_RUN_ID':'100'}):receipt=m.install(d,CANDIDATE,admin)
                self.assertEqual(admin.created,1);self.assertEqual(m.ms.admin_target(receipt,{'head_sha':CANDIDATE,'id':100},updated)['commit'],CANDIDATE)
                observed=m.ms.snapshot_identity(receipt['after']);expected=m.ms.snapshot_identity(original['before'])
                with patch.object(m.ms,'find_receipt',return_value=100),patch.object(m.ms,'authenticate_admin_receipt',return_value=(receipt,m.ms.admin_target(receipt,{'head_sha':CANDIDATE,'id':100},updated),updated)):
                    self.assertEqual(m.ms.reconcile_test_snapshot(expected,observed,root/'proof',None)['run'],100)
                bad=copy.deepcopy(receipt);bad['after']['functions'][0]['revision']='drift'
                with self.assertRaises(ValueError):m.ms.admin_target(bad,{'head_sha':CANDIDATE,'id':100},updated)


if __name__=='__main__':unittest.main()
