"""Offline source-update chain, rollback and Hosting tests for the existing TEST pair."""
import copy
import importlib.util
import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

ROOT=Path(__file__).resolve().parents[1]

def load(path):
    s=importlib.util.spec_from_file_location(path,ROOT/path);module=importlib.util.module_from_spec(s);s.loader.exec_module(module);return module

m=load('tools/multisport-test-sources-update.py')
h=load('tools/multisport-test-hosting.py')
a=load('tests/multisport-test-admin-service-tests.py')
CANDIDATE='d'*40
ROLLBACK='e'*40


def root_chain(root):
    fixtures=a.fixtures;admin_tool=a.m
    old=fixtures.Tests().package(root/'old',fixtures.fixtures.CANDIDATE);g=fixtures.fixtures.FakeGoogle()
    with patch.dict(os.environ,{'GITHUB_RUN_ID':str(fixtures.m.INSTALL_RUN)}):
        admin_tool.ms.readiness(old,fixtures.fixtures.CANDIDATE,g);original=admin_tool.ms.install(old,fixtures.fixtures.CANDIDATE,g)
    reader_package=fixtures.Tests().package(root/'reader',fixtures.NEW);m.write(reader_package/'multisport-test-service-proof.json',original)
    reader=fixtures.FakeReader(g.rows,(old/'service.zip').read_bytes());fixtures.m.qualify(reader_package,fixtures.NEW,reader)
    with patch.dict(os.environ,{'GITHUB_RUN_ID':'99'}):updated=fixtures.m.update(reader_package,fixtures.NEW,reader)
    admin_source=root/'admin-src';admin_source.mkdir();m.write(admin_source/'package.json',m.read(old.parent/'source/package.json'));m.write(admin_source/'package-lock.json',m.read(old.parent/'source/package-lock.json'));(admin_source/'index.cjs').write_text('exports.multisportAdminTest=()=>{};')
    admin_package=root/'admin';admin_tool.pack(admin_source,admin_package,a.CANDIDATE);m.write(admin_package/'multisport-test-service-proof.json',original);m.write(admin_package/'multisport-test-reader-update-proof.json',updated)
    sql=root/'004.sql';sql.write_text('fixture DDL');migration=a.Tests().migration(root,99);m.write(admin_package/'migration-004-test.json',migration);m.write(root/'migration.json',migration)
    admin=a.FakeAdmin(reader.rows)
    with patch.object(admin_tool,'SQL',sql),patch.object(admin_tool,'MIGRATION_FILE',root/'migration.json'),patch.dict(os.environ,{'GITHUB_RUN_ID':str(m.ms.SOURCES_ROOT_RUN)}):
        admin_tool.readiness(admin_package,a.CANDIDATE,admin);installed=admin_tool.install(admin_package,a.CANDIDATE,admin)
    state={'backend':installed['after'],'authSha256':'1'*64,'invocationSha256':{name:'2'*64 for name in m.ms.SOURCE_NAMES.values()}}
    sites={h.PROJECT:{'type':'DEFAULT_SITE','live':{'version':'old'}},h.SITE:{'type':'USER_SITE','defaultUrl':h.URL,'live':{'version':'sites/'+h.SITE+'/versions/prior','message':'prior'}}}
    hosting={'schema':1,'project':m.ms.PROJECT,'site':h.SITE,'url':h.URL+h.ROUTE,'candidate':a.CANDIDATE,'before':state,'after':state,'sitesBefore':sites,'sitesAfter':sites,'productionTouched':False}
    chain={'admin':installed,'reader':updated,'original':original,'hosting':hosting,'steps':[]}
    return chain,admin.rows,{'reader':(reader_package/'service.zip').read_bytes(),'admin':(admin_package/'service.zip').read_bytes()}


class FakeSources(a.fixtures.fixtures.FakeGoogle):
    def __init__(self,rows,contents,chain):
        super().__init__();self.rows=copy.deepcopy(rows);self.contents=copy.deepcopy(contents);self.state=chain['hosting']['after'];self.kind='reader';self.writes=[];self.policy={'emailEnabled':True,'passwordRequired':True,'disabledUserSignup':False,'disabledUserDeletion':False,'dedicatedDomainAuthorized':False,'defaultAuthDomainAuthorized':True}
    def qualify(self): pass
    def observation(self):
        state=copy.deepcopy(self.state);_,state['backend']=self.snapshot();return copy.deepcopy(self.rows),state
    def archive(self,row,expected):
        kind=next(k for k,n in m.ms.SOURCE_NAMES.items() if row['name']==m.ms.PREFIX+n);data=self.contents[kind]
        assert m.ms.archive_files(data)==expected
        return data,{'generation':str(row['buildConfig']['source']['storageSource']['generation']),'files':expected,'archiveSha256':m.sha(data)}
    def upload(self,data):
        self.pending=data;return {'bucket':'fixture','object':'new.zip','generation':str(20+len(self.writes))}
    def request(self,url,method='GET',body=None):
        if method=='PATCH':
            target=m.ms.PREFIX+m.ms.SOURCE_NAMES[self.kind];assert url==m.ms.API+target+'?updateMask=build_config.source,labels'
            self.contents[self.kind]=self.pending;self.writes.append(self.kind)
            row=next(r for r in self.rows if r['name']==target);row['buildConfig']['source']=body['buildConfig']['source'];row['labels']=body['labels']
            row['serviceConfig']['revision']=self.kind+'-'+str(len(self.writes));row['updateTime']='2027-01-02T00:0'+str(3+len(self.writes))+'Z';row['updateTime']=row['updateTime'].replace('Z',':00Z')
            return {'done':True}
        if url==m.ms.API+m.ms.ADMIN_TARGET:return copy.deepcopy(next(r for r in self.rows if r['name']==m.ms.ADMIN_TARGET))
        return super().request(url,method,body)
    def signup_policy(self):return copy.deepcopy(self.policy)
    def refusals(self):return [401,401,403]*len(m.ms.source_probe_paths(self.kind,m.ms.source_release_kind()))


def package(root,chain,kind,candidate):
    source=root/'src';source.mkdir(parents=True)
    deps={'firebase-admin':'14.5.1','firebase-functions':'7.3.2','mysql2':'3.15.3'}
    m.write(source/'package.json',{'main':'index.cjs','engines':{'node':'22'},'dependencies':deps});m.write(source/'package-lock.json',{'packages':{'':{'dependencies':deps}}})
    (source/'index.cjs').write_text('exports.'+m.ms.SOURCE_NAMES[kind]+' = () => "'+candidate+'";')
    output=root/'package';m.pack(source,output,candidate,kind);m.write(output/'chain.json',chain);return output


def apply(root,chain,google,kind,candidate,run):
    google.kind=kind;directory=package(root,chain,kind,candidate);m.qualify(directory,candidate,kind,google)
    with patch.dict(os.environ,{'GITHUB_RUN_ID':str(run)}):proof=m.update(directory,candidate,kind,google)
    next_chain=copy.deepcopy(chain);next_chain['steps'].append(proof);return next_chain,directory


class Tests(unittest.TestCase):
    def setUp(self):
        # The historical fixtures deliberately model a 005 candidate even when
        # the checkout already contains 006. New tests opt into the new profile.
        for module in (m.ms,h.service):
            mock=patch.object(module,'source_release_kind',return_value='access')
            mock.start();self.addCleanup(mock.stop)
    def test_exact_target_and_no_create_or_iam(self):
        g=object.__new__(m.Google);g.kind='reader';g.name=m.ms.NAME;g.target=m.ms.TARGET
        for url,method in ((m.ms.API+m.ms.ADMIN_TARGET+'?updateMask=build_config.source,labels','PATCH'),
                           (m.ms.API+m.ms.TARGET+'?updateMask=service_config','PATCH'),
                           (m.ms.API+m.ms.PREFIX.rstrip('/')+'?functionId='+m.ms.NAME,'POST'),
                           ('https://run.googleapis.com/v2/example:setIamPolicy','POST'),
                           (m.ms.API+m.ms.TARGET.replace('livepalmes-test','livepalmes')+'?updateMask=build_config.source,labels','PATCH')):
            with self.assertRaises(ValueError):g.request(url,method,{})

    def test_two_updates_and_compatible_rollback_chain(self):
        with tempfile.TemporaryDirectory() as name:
            root=Path(name);chain,rows,contents=root_chain(root);g=FakeSources(rows,contents,chain)
            first,d=apply(root/'new-reader',chain,g,'reader',CANDIDATE,101)
            with self.assertRaises(ValueError):m.update(d,CANDIDATE,'reader',g)
            second,_=apply(root/'new-admin',first,g,'admin',CANDIDATE,102)
            state,packages,run,kind=m.ms.sources_chain_state(second)
            self.assertEqual((run,kind),(102,'admin'));self.assertEqual(len(state['backend']['functions']),125)
            self.assertEqual(g.writes,['reader','admin']);self.assertEqual(packages['reader']['run'],101)
            third,_=apply(root/'rollback-admin',second,g,'admin',ROLLBACK,103)
            self.assertEqual(m.ms.sources_chain_state(third)[2],103)
            self.assertEqual(g.writes,['reader','admin','admin'])
            self.assertEqual(m.ms.target_record(third['steps'][-1]['after'],'reader'),m.ms.target_record(second['steps'][-1]['after'],'reader'))
            bad=copy.deepcopy(second);bad['steps'][1]['after']['authSha256']='3'*64
            with self.assertRaises(ValueError):m.ms.sources_chain_state(bad)
            bad=copy.deepcopy(second);bad['steps'][1]['previousRun']=999
            with self.assertRaises(ValueError):m.ms.sources_chain_state(bad)
            expected=m.ms.snapshot_identity(chain['original']['before']);observed=m.ms.snapshot_identity(state['backend'])
            with patch.object(m.ms,'find_receipt',side_effect=lambda candidate,workflow,artifact,cycle:101 if 'reader' in artifact else (102 if artifact==m.ms.sources_artifact('admin') else None)),patch.object(m.ms,'authenticate_sources_chain',side_effect=lambda run,*args:first if run==101 else second):
                self.assertEqual(m.ms.reconcile_sources_snapshot(expected,observed,root/'reconcile',None)['run'],102)
                self.assertEqual(m.ms.reconcile_test_snapshot(expected,observed,root/'normal-test-proof',None)['run'],102)
            intermediate=m.ms.snapshot_identity(first['steps'][-1]['after']['backend'])
            def find_intermediate(candidate,workflow,artifact,cycle):
                if artifact==m.ms.sources_artifact('reader'):return 101
                if artifact=='multisport-test-admin-service-proof':return m.ms.SOURCES_ROOT_RUN
                return None
            administrator=m.ms.admin_target(chain['admin'],{'id':m.ms.SOURCES_ROOT_RUN,'head_sha':chain['admin']['candidate']},chain['reader'])
            with patch.object(m.ms,'find_receipt',side_effect=find_intermediate),patch.object(m.ms,'authenticate_admin_receipt',return_value=(chain['admin'],administrator,chain['reader'])),patch.object(m.ms,'authenticate_sources_chain',return_value=first):
                self.assertEqual(m.ms.reconcile_test_snapshot(expected,intermediate,root/'intermediate-proof',None)['run'],101)

    def test_preflight_refuses_drift_and_tampered_backup(self):
        with tempfile.TemporaryDirectory() as name:
            root=Path(name);chain,rows,contents=root_chain(root);g=FakeSources(rows,contents,chain)
            directory=package(root/'new',chain,'reader',CANDIDATE);m.qualify(directory,CANDIDATE,'reader',g)
            g.state['authSha256']='3'*64
            with self.assertRaises(ValueError):m.update(directory,CANDIDATE,'reader',g)
            self.assertFalse(g.writes);g.state['authSha256']=chain['hosting']['after']['authSha256']
            (directory/'before.zip').write_bytes(b'tampered')
            with self.assertRaises(ValueError):m.update(directory,CANDIDATE,'reader',g)
            self.assertFalse(g.writes)

    def test_hosting_access_requires_migration_chain_and_existing_site(self):
        with tempfile.TemporaryDirectory() as name:
            root=Path(name);chain,rows,contents=root_chain(root);g=FakeSources(rows,contents,chain)
            first,_=apply(root/'new-reader',chain,g,'reader',CANDIDATE,101);second,_=apply(root/'new-admin',first,g,'admin',CANDIDATE,102)
            state,packages,_,_=m.ms.sources_chain_state(second)
            sql=root/'005.sql';sql.write_text('fixture DDL');migration={'schema':1,'project':h.PROJECT,'passed':True,'productionTouched':False,'targetDigest':m.ms.contract()['recipeTargetDigest'],'applicationProofSha256':'a'*64,
                'readerRun':101,'adminRun':102,'migrationSha256':h.sha(sql.read_bytes()),'initialMigrations':['001-r10','002-r11-preview','004-r13-discipline-admin'],'finalMigrations':['001-r10','002-r11-preview','004-r13-discipline-admin',h.ACCESS_MIGRATION],
                'createdTables':['ms_access_audit_events'],'initialMsTables':24,'finalMsTables':25,'nativeComparison':{'equal':True,'referenceTables':88,'candidateTables':88,'differences':[]},'nativeUnchanged':True,'accessTablesUnchanged':True,'otherMsTablesUnchanged':True,
                'clubsBefore':1965,'clubsAfter':1965,'journalRows':0,'seed':{'regionsBefore':0,'regionsAfter':15,'referencesBefore':0,'referencesAfter':30,'conflicts':0},'schemaScopedRW':True,'tlsConfirmed':True,'completedAtUtc':'2027-01-02T00:20:00Z'}
            m.write(root/'migration.json',migration);folder=root/'site';folder.mkdir();(folder/'previous-hosting').mkdir()
            prior=chain['hosting'];m.write(folder/'previous-hosting/permanent-test-hosting-proof.json',prior);m.write(folder/'previous-site-release.json',prior);m.write(folder/'previous-site-config.json',h.hosting_config());m.write(folder/'sources-chain.json',second);m.write(folder/'migration-005-test.json',migration);m.write(folder/'firebase.json',h.hosting_config());m.write(folder/'backend-before.json',state)
            entries=[]
            for path,data in {'index.html':b'<html>','assets/app-abc123.js':b'js'}.items():
                f=folder/'public'/h.ROUTE.strip('/')/path;f.parent.mkdir(parents=True,exist_ok=True);f.write_bytes(data);entries.append({'name':path,'bytes':len(data),'sha256':h.sha(data)})
            m.write(folder/'manifest.json',{'schema':3,'project':h.PROJECT,'candidate':CANDIDATE,'route':h.ROUTE,'app':entries,'backend':{k:{'run':packages[k]['run'],'sourceSha256':packages[k]['sourceSha256'],'target':packages[k]['target']} for k in m.ms.SOURCE_NAMES}})
            m.write(folder/'evidence.json',{'schema':3,'project':h.PROJECT,'candidate':CANDIDATE,'site':h.SITE,'previousRun':m.ms.SOURCES_ROOT_HOSTING,'sourcesRun':102,'sourcesKind':'admin'})
            with patch.object(h,'ACCESS_SQL',sql),patch.object(h,'ACCESS_PROOF',root/'migration.json'):
                self.assertEqual(len(h.package_hash(folder,CANDIDATE)),64)
                modified=copy.deepcopy(migration);modified['accessTablesUnchanged']=False
                with self.assertRaises(ValueError):h.access_migration(modified,second)
                hosting=load('tests/multisport-test-hosting-tests.py').FakeHosting();hosting.current=copy.deepcopy(prior['sitesAfter'])
                def release(*args,**kwargs):hosting.current[h.SITE]['live']={'version':'sites/'+h.SITE+'/versions/new','message':'Multisport TEST permanent '+CANDIDATE}
                with patch.object(hosting,'qualify') as qualify,patch.object(h,'hosting_config',return_value=h.hosting_config()),patch.object(h.subprocess,'run',side_effect=release):
                    h.qualify(folder,CANDIDATE,hosting);h.publish(folder,CANDIDATE,hosting)
                    self.assertEqual(hosting.created,0);self.assertTrue(all(call.args==(True,) for call in qualify.call_args_list))

    def test_workflow_probes_and_signup_policy(self):
        wanted=m.ms.WORKFLOW_PROBES
        self.assertEqual(len(wanted),10)
        for method,path in wanted:
            requests=list(m.ms.probe_requests(m.ms.PERMANENT_ORIGIN+path,method))
            self.assertEqual([status for _,status in requests],[401,401,403])
            self.assertIsNone(requests[0][0].get_header('Authorization'))
            self.assertEqual(requests[1][0].get_header('Authorization'),'Bearer invalid-token')
            self.assertEqual(requests[2][0].get_header('Origin'),'https://example.invalid')
            self.assertEqual(requests[0][0].data,b'{}' if method=='POST' else None)
            if method=='POST':self.assertEqual(requests[0][0].get_header('Origin'),m.ms.PERMANENT_ORIGIN)
        config={'name':'projects/livepalmes-test/config','authorizedDomains':['livepalmes-test.firebaseapp.com'],'signIn':{'email':{'enabled':True,'passwordRequired':True}},'client':{'permissions':{'disabledUserSignup':False}}}
        policy=m.ms.signup_policy(config);m.ms.check_signup_policy(policy);self.assertFalse(policy['dedicatedDomainAuthorized']);self.assertTrue(policy['defaultAuthDomainAuthorized'])
        config['client']['permissions']['disabledUserSignup']=True
        with self.assertRaises(ValueError):m.ms.signup_policy(config)
        config['client']['permissions']['disabledUserSignup']=False;config['name']='projects/livepalmes/config'
        with self.assertRaises(ValueError):m.ms.signup_policy(config)

    def test_workflow_source_chain_policy_drift_and_rollback(self):
        with tempfile.TemporaryDirectory() as name:
            root=Path(name);chain,rows,contents=root_chain(root);g=FakeSources(rows,contents,chain)
            first,_=apply(root/'access-reader',chain,g,'reader',CANDIDATE,101);second,_=apply(root/'access-admin',first,g,'admin',CANDIDATE,102)
            with patch.object(m.ms,'source_release_kind',return_value='workflows'):
                third,d=apply(root/'workflows-reader',second,g,'reader','f'*40,103)
                self.assertEqual(third['steps'][-1]['releaseKind'],'workflows');self.assertEqual(third['steps'][-1]['signupPolicy'],g.policy)
                google=g;google.kind='admin';directory=package(root/'admin-workflows',third,'admin','f'*40);m.qualify(directory,'f'*40,'admin',google)
                google.policy['disabledUserSignup']=True
                with self.assertRaises(ValueError):m.update(directory,'f'*40,'admin',google)
                self.assertEqual(google.writes,['reader','admin','reader']);google.policy['disabledUserSignup']=False
                with patch.dict(os.environ,{'GITHUB_RUN_ID':'104'}):admin=m.update(directory,'f'*40,'admin',google)
                fourth=copy.deepcopy(third);fourth['steps'].append(admin);self.assertEqual(len(admin['refusals']),36)
                m.ms.sources_chain_state(fourth)
                fallback,_=apply(root/'workflow-rollback',fourth,g,'admin','e'*40,105)
                self.assertEqual(m.ms.sources_chain_state(fallback)[2],105)
                self.assertEqual(g.writes,['reader','admin','reader','admin','admin'])
                bad=copy.deepcopy(fourth);bad['steps'][-1]['signupPolicy']['passwordRequired']=False
                with self.assertRaises(ValueError):m.ms.sources_chain_state(bad)
                bad=copy.deepcopy(fourth);bad['steps'][-1]['refusals']=bad['steps'][-1]['refusals'][:-1]
                with self.assertRaises(ValueError):m.ms.sources_chain_state(bad)

    def test_club_space_admin_only_and_closed_contract_transition(self):
        with tempfile.TemporaryDirectory() as name:
            root=Path(name);chain,rows,contents=root_chain(root);g=FakeSources(rows,contents,chain)
            first,_=apply(root/'access-reader',chain,g,'reader',CANDIDATE,101);second,_=apply(root/'access-admin',first,g,'admin',CANDIDATE,102)
            with patch.object(m.ms,'source_release_kind',return_value=m.ms.CLUB_SPACE_RELEASE):
                premature=package(root/'club-too-early',second,'admin','c'*40)
                with self.assertRaises(ValueError):m.qualify(premature,'c'*40,'admin',g)
            with patch.object(m.ms,'source_release_kind',return_value='workflows'):
                third,_=apply(root/'workflow-reader',second,g,'reader','f'*40,103);fourth,_=apply(root/'workflow-admin',third,g,'admin','f'*40,104)
            self.assertEqual(len(fourth['steps'][-1]['refusals']),36)
            with patch.object(m.ms,'source_release_kind',return_value=m.ms.CLUB_SPACE_RELEASE):
                fifth,_=apply(root/'club-admin',fourth,g,'admin','c'*40,105)
            state,packages,run,kind=m.ms.sources_chain_state(fifth)
            self.assertEqual((run,kind),(105,'admin'))
            self.assertEqual(packages['reader']['run'],103)
            self.assertEqual(len(packages['admin']['refusals']),57)
            self.assertEqual(packages['admin']['signupPolicy'],packages['reader']['signupPolicy'])
            self.assertTrue(h.release_packages_compatible(packages,m.ms.CLUB_SPACE_RELEASE))
            self.assertFalse(h.release_packages_compatible(packages,'workflows'))
            self.assertTrue(h.release_packages_compatible({'reader':dict(packages['reader'],releaseKind=m.ms.CLUB_SPACE_RELEASE),'admin':packages['admin']},m.ms.CLUB_SPACE_RELEASE))
            self.assertFalse(h.release_packages_compatible({'reader':dict(packages['reader'],releaseKind='access'),'admin':packages['admin']},m.ms.CLUB_SPACE_RELEASE))
            with patch.object(m.ms,'source_release_kind',return_value='workflows'):
                downgrade=package(root/'workflow-downgrade',fifth,'admin','e'*40)
                with self.assertRaises(ValueError):m.qualify(downgrade,'e'*40,'admin',g)
            self.assertEqual(g.writes,['reader','admin','reader','admin','admin'])
            tampered=copy.deepcopy(fifth);tampered['steps'][-1]['refusals']=tampered['steps'][-1]['refusals'][:-1]
            with self.assertRaises(ValueError):m.ms.sources_chain_state(tampered)

    def test_people_schema_readiness_keeps_old_routes_and_requires_club_release(self):
        with tempfile.TemporaryDirectory() as name:
            root=Path(name);chain,rows,contents=root_chain(root);g=FakeSources(rows,contents,chain)
            first,_=apply(root/'access-reader',chain,g,'reader',CANDIDATE,101);second,_=apply(root/'access-admin',first,g,'admin',CANDIDATE,102)
            with patch.object(m.ms,'source_release_kind',return_value='workflows'):
                third,_=apply(root/'workflow-reader',second,g,'reader','f'*40,103);fourth,_=apply(root/'workflow-admin',third,g,'admin','f'*40,104)
            with patch.object(m.ms,'source_release_kind',return_value=m.ms.PEOPLE_READY_RELEASE):
                premature=package(root/'people-too-early',fourth,'reader','a'*40)
                with self.assertRaises(ValueError):m.qualify(premature,'a'*40,'reader',g)
            with patch.object(m.ms,'source_release_kind',return_value=m.ms.CLUB_SPACE_RELEASE):
                fifth,_=apply(root/'club-reader',fourth,g,'reader','c'*40,105);sixth,_=apply(root/'club-admin',fifth,g,'admin','c'*40,106)
            with patch.object(m.ms,'source_release_kind',return_value=m.ms.PEOPLE_READY_RELEASE):
                seventh,_=apply(root/'people-reader',sixth,g,'reader','a'*40,107);eighth,_=apply(root/'people-admin',seventh,g,'admin','a'*40,108)
            state,packages,run,kind=m.ms.sources_chain_state(eighth)
            self.assertEqual((run,kind),(108,'admin'))
            self.assertEqual(len(state['backend']['functions']),125)
            self.assertEqual([packages[k]['releaseKind'] for k in ('reader','admin')],[m.ms.PEOPLE_READY_RELEASE]*2)
            self.assertEqual(len(packages['admin']['refusals']),57)
            self.assertEqual(m.ms.source_probe_paths('admin',m.ms.PEOPLE_READY_RELEASE),m.ms.source_probe_paths('admin',m.ms.CLUB_SPACE_RELEASE))
            self.assertNotIn(m.ms.PEOPLE_READY_RELEASE,h.RELEASE_SCHEMA)
            self.assertEqual(m.ms.sources_contract('admin',m.ms.PEOPLE_READY_RELEASE)['migration'],m.ms.PEOPLE_MIGRATION)
            self.assertFalse(m.ms.sources_contract('admin',m.ms.PEOPLE_READY_RELEASE)['peopleEndpointsEnabled'])
            with patch.object(m.ms,'source_release_kind',return_value=m.ms.CLUB_SPACE_RELEASE):
                downgrade=package(root/'people-downgrade',eighth,'admin','b'*40)
                with self.assertRaises(ValueError):m.qualify(downgrade,'b'*40,'admin',g)

    def test_workflow_hosting_requires_005_and_006_and_refuses_unauthenticated_routes(self):
        import io
        with tempfile.TemporaryDirectory() as name:
            root=Path(name);chain,rows,contents=root_chain(root);g=FakeSources(rows,contents,chain)
            first,_=apply(root/'access-reader',chain,g,'reader',CANDIDATE,101);second,_=apply(root/'access-admin',first,g,'admin',CANDIDATE,102)
            with patch.object(m.ms,'source_release_kind',return_value='workflows'):
                third,_=apply(root/'workflow-reader',second,g,'reader','f'*40,103);fourth,_=apply(root/'workflow-admin',third,g,'admin','f'*40,104)
            state,packages,_,_=m.ms.sources_chain_state(fourth)
            sql=root/'005.sql';sql.write_text('fixture 005');sql006=root/'006.sql';sql006.write_text('fixture 006')
            previous_migration={'schema':1,'project':h.PROJECT,'passed':True,'productionTouched':False,'targetDigest':m.ms.contract()['recipeTargetDigest'],'applicationProofSha256':'a'*64,
                'readerRun':101,'adminRun':102,'migrationSha256':h.sha(sql.read_bytes()),'initialMigrations':['001-r10','002-r11-preview','004-r13-discipline-admin'],'finalMigrations':['001-r10','002-r11-preview','004-r13-discipline-admin',h.ACCESS_MIGRATION],
                'createdTables':['ms_access_audit_events'],'initialMsTables':24,'finalMsTables':25,'nativeComparison':{'equal':True,'referenceTables':88,'candidateTables':88,'differences':[]},'nativeUnchanged':True,'accessTablesUnchanged':True,'otherMsTablesUnchanged':True,
                'clubsBefore':1965,'clubsAfter':1965,'journalRows':0,'seed':{'regionsBefore':0,'regionsAfter':15,'referencesBefore':0,'referencesAfter':30,'conflicts':0},'schemaScopedRW':True,'tlsConfirmed':True,'completedAtUtc':'2027-01-02T00:05:30Z'}
            workflow={'schema':1,'project':h.PROJECT,'passed':True,'productionTouched':False,'targetDigest':m.ms.contract()['recipeTargetDigest'],'applicationProofSha256':'c'*64,'previousMigrationProofSha256':h.sha(h.canonical(previous_migration)),
                'readerRun':103,'adminRun':104,'migrationSha256':h.sha(sql006.read_bytes()),'initialMigrations':previous_migration['finalMigrations'],'finalMigrations':previous_migration['finalMigrations']+[h.service.WORKFLOWS_MIGRATION],
                'createdTables':h.WORKFLOW_TABLES,'initialMsTables':25,'finalMsTables':28,'nativeComparison':{'equal':True,'referenceTables':88,'candidateTables':88,'differences':[]},'nativeUnchanged':True,'accessTablesUnchanged':True,'priorMsTablesUnchanged':True,
                'clubsBefore':1965,'clubsAfter':1965,'newTableRows':{k:0 for k in h.WORKFLOW_TABLES},'territoriesBefore':15,'territoriesAfter':15,'territoryReferencesBefore':30,'territoryReferencesAfter':30,'schemaScopedRW':True,'tlsConfirmed':True,'completedAtUtc':'2027-01-02T00:08:00Z'}
            m.write(root/'migration.json',previous_migration);m.write(root/'workflow.json',workflow)
            folder=root/'site';folder.mkdir();(folder/'previous-hosting').mkdir()
            prior=copy.deepcopy(chain['hosting']);prior['before']=prior['after']=second['steps'][-1]['after']
            m.write(folder/'previous-hosting/permanent-test-hosting-proof.json',prior);m.write(folder/'previous-site-release.json',prior);m.write(folder/'previous-site-config.json',h.hosting_config());m.write(folder/'sources-chain.json',fourth);m.write(folder/'migration-005-test.json',previous_migration);m.write(folder/'migration-006-test.json',workflow);m.write(folder/'firebase.json',h.hosting_config());m.write(folder/'backend-before.json',state)
            entries=[];payloads={h.ROUTE:b'<html>',h.ROUTE+'assets/app-abc123.js':b'js'}
            for path,data in {'index.html':payloads[h.ROUTE],'assets/app-abc123.js':payloads[h.ROUTE+'assets/app-abc123.js']}.items():
                f=folder/'public'/h.ROUTE.strip('/')/path;f.parent.mkdir(parents=True,exist_ok=True);f.write_bytes(data);entries.append({'name':path,'bytes':len(data),'sha256':h.sha(data)})
            candidate='f'*40
            manifest={'schema':4,'project':h.PROJECT,'candidate':candidate,'route':h.ROUTE,'app':entries,'backend':{k:{'run':packages[k]['run'],'sourceSha256':packages[k]['sourceSha256'],'target':packages[k]['target']} for k in m.ms.SOURCE_NAMES}}
            evidence={'schema':4,'project':h.PROJECT,'candidate':candidate,'site':h.SITE,'previousRun':53289648175,'sourcesRun':104,'sourcesKind':'admin'}
            m.write(folder/'manifest.json',manifest);m.write(folder/'evidence.json',evidence)
            with patch.object(h,'ACCESS_SQL',sql),patch.object(h,'ACCESS_PROOF',root/'migration.json'),patch.object(h,'WORKFLOW_PROOF',root/'workflow.json'),patch.object(h.service,'WORKFLOWS_SQL',sql006),patch.object(h.service,'source_release_kind',return_value='workflows'):
                self.assertEqual(len(h.package_hash(folder,candidate)),64)
                modified=copy.deepcopy(workflow);modified['newTableRows']['ms_access_case_notifications']=1
                with self.assertRaises(ValueError):h.workflow_migration(modified,fourth,previous_migration)
                modified=copy.deepcopy(workflow);modified['previousMigrationProofSha256']='d'*64
                with self.assertRaises(ValueError):h.workflow_migration(modified,fourth,previous_migration)
                (folder/'migration-006-test.json').unlink()
                with self.assertRaises(FileNotFoundError):h.package_hash(folder,candidate)
                m.write(folder/'migration-006-test.json',workflow)
                m.write(folder/'evidence.json',evidence|{'schema':3});m.write(folder/'manifest.json',manifest|{'schema':3})
                with self.assertRaises(ValueError):h.package_hash(folder,candidate)
                m.write(folder/'evidence.json',evidence);m.write(folder/'manifest.json',manifest)
                # Run all served-file and refusal probes through an offline opener.
                headers={'Cache-Control':'private, no-store','X-Robots-Tag':'noindex','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'self'"}
                class Response:
                    status=200
                    def __init__(self,data):self.data=data;self.headers=headers
                    def __enter__(self):return self
                    def __exit__(self,*args):pass
                    def read(self):return self.data
                class Opener:
                    def open(self,request,timeout):
                        path=request.full_url[len(h.URL):]
                        if path in payloads:return Response(payloads[path])
                        if path=='/':raise h.urllib.error.HTTPError(request.full_url,302,'found',{'Location':h.ROUTE},io.BytesIO())
                        status=403 if request.get_header('Origin')=='https://example.invalid' else 401
                        self.assert_probe(request,path)
                        raise h.urllib.error.HTTPError(request.full_url,status,'denied',headers,io.BytesIO())
                    def assert_probe(self,request,path):
                        if request.get_method()=='POST':assert request.data==b'{}' and request.get_header('Authorization') in (None,'Bearer invalid-token')
                with patch.object(h.urllib.request,'build_opener',return_value=Opener()):
                    served=h.served_check(folder)
                self.assertEqual(len(served),len(entries)+3+30)
                self.assertEqual(sum(r.get('method')=='POST' for r in served),15)
                with patch.object(m.ms,'source_release_kind',return_value=m.ms.CLUB_SPACE_RELEASE):
                    fifth,_=apply(root/'club-admin',fourth,g,'admin','c'*40,105)
                state,new_packages,_,_=m.ms.sources_chain_state(fifth)
                new_candidate='c'*40
                new_manifest=manifest|{'schema':5,'candidate':new_candidate,'backend':{k:{'run':new_packages[k]['run'],'sourceSha256':new_packages[k]['sourceSha256'],'target':new_packages[k]['target']} for k in m.ms.SOURCE_NAMES}}
                new_evidence=evidence|{'schema':5,'candidate':new_candidate,'sourcesRun':105}
                m.write(folder/'manifest.json',new_manifest);m.write(folder/'evidence.json',new_evidence);m.write(folder/'sources-chain.json',fifth)
                with patch.object(h.service,'source_release_kind',return_value=h.service.CLUB_SPACE_RELEASE):
                    self.assertEqual(len(h.package_hash(folder,new_candidate)),64)
                    with patch.object(h.urllib.request,'build_opener',return_value=Opener()):
                        served_club=h.served_check(folder)
                    self.assertEqual(len(served_club),len(served)+3*len(h.service.CLUB_SPACE_PROBES))
                    self.assertEqual(sum(r.get('method')=='POST' for r in served_club),21)
                    m.write(folder/'sources-chain.json',fourth)
                    with self.assertRaises(ValueError):h.package_hash(folder,new_candidate)
                    m.write(folder/'sources-chain.json',fifth)


if __name__=='__main__':unittest.main()
