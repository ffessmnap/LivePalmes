"""Offline checks for the permanent, hosting-only TEST circuit."""
import importlib.util
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
import copy

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location('ms_hosting', ROOT / 'tools/multisport-test-hosting.py')
m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m)
SHA='a'*40


class FakeHosting:
    def __init__(self):
        self.created=0
        self.current={m.PROJECT:{'type':'DEFAULT_SITE','live':{'version':'old'}}}
    def sites(self):return copy.deepcopy(self.current)
    def qualify(self,existing):assert not existing
    def create(self):
        self.created+=1
        self.current[m.SITE]={'type':'USER_SITE','defaultUrl':m.URL,'live':{'version':'sites/'+m.SITE+'/versions/new','message':'Multisport TEST permanent '+SHA}}


class Tests(unittest.TestCase):
    def test_isolated_config(self):
        config=m.hosting_config();self.assertEqual(set(config),{'hosting'})
        h=config['hosting'];self.assertEqual(h['site'],m.SITE);self.assertNotEqual(h['site'],m.PROJECT)
        self.assertEqual(h['public'],'public');self.assertEqual(h['rewrites'],[{'source':'/api/multisport/admin/**','function':{'functionId':'multisportAdminTest','region':'europe-west1'}},{'source':'/api/multisport/**','function':{'functionId':'multisportReadTest','region':'europe-west1'}}])
        self.assertEqual(h['redirects'],[{'source':'/','destination':m.ROUTE,'type':302}])
        self.assertNotIn('pinTag',str(h));self.assertIn('no-store',str(h));self.assertIn('noindex',str(h))

    def package(self,folder):
        target={'name':'admin-test-target'}
        admin={'run':43,'candidate':SHA,'sourceSha256':'b'*64}
        reader={'run':42,'target':{'name':'reader-test-target'},'sourceSha256':'c'*64}
        prior={'run':41}
        backend={'adminRun':43,'adminTarget':target,'adminSourceSha256':admin['sourceSha256'],
                 'readerRun':42,'readerTarget':reader['target'],'readerSourceSha256':reader['sourceSha256']}
        files={'index.html':b'<script type="module" src="./assets/app-abc123.js"></script>','assets/app-abc123.js':b'console.log(1)'}
        entries=[]
        for name,data in files.items():
            path=folder/'public'/m.ROUTE.strip('/')/name;path.parent.mkdir(parents=True,exist_ok=True);path.write_bytes(data)
            entries.append({'name':name,'bytes':len(data),'sha256':m.sha(data)})
        m.write(folder/'manifest.json',{'schema':2,'project':m.PROJECT,'candidate':SHA,'route':m.ROUTE,'app':entries,'backend':backend})
        m.write(folder/'evidence.json',{'schema':2,'project':m.PROJECT,'site':m.SITE,'candidate':SHA,'adminCandidate':SHA,'adminRun':43,'readerRun':42})
        m.write(folder/'firebase.json',m.hosting_config());m.write(folder/'backend-before.json',{'observed':'original'})
        return admin,reader,prior,target

    def test_package_rejects_nap_payload_and_config_tampering(self):
        with tempfile.TemporaryDirectory() as name:
            folder=Path(name);target=self.package(folder)
            with patch.object(m,'receipts',return_value=target):
                self.assertEqual(len(m.package_hash(folder,SHA)),64)
                extra=folder/'public'/'index.html';extra.write_text('NAP')
                with self.assertRaises(ValueError):m.package_hash(folder,SHA)
                extra.unlink();config=m.read(folder/'firebase.json');config['hosting']['site']=m.PROJECT;m.write(folder/'firebase.json',config)
                with self.assertRaises(ValueError):m.package_hash(folder,SHA)

    def test_existing_site_redirect_correction_does_not_create(self):
        with tempfile.TemporaryDirectory() as name:
            folder=Path(name);target=self.package(folder);hosting=FakeHosting()
            metadata={'type':'USER_SITE','defaultUrl':m.URL,'live':{'version':'sites/'+m.SITE+'/versions/old','message':'old'}}
            hosting.current[m.SITE]=copy.deepcopy(metadata)
            before=m.read(folder/'backend-before.json')
            previous={'receipt':{'after':before,'sitesAfter':copy.deepcopy(hosting.current)}}
            evidence=m.read(folder/'evidence.json');evidence['previousRun']=53277228256;m.write(folder/'evidence.json',evidence)
            config=m.hosting_config()
            def release(*args,**kwargs):
                hosting.current[m.SITE]['live']={'version':'sites/'+m.SITE+'/versions/new','message':'Multisport TEST permanent '+SHA}
            with patch.object(m,'receipts',return_value=target),patch.object(m,'previous_proof',return_value=previous),patch.object(m,'hosting_config',return_value=config),patch.object(hosting,'qualify') as qualify,patch.object(m.subprocess,'run',side_effect=release) as cli:
                plan=m.qualify(folder,SHA,hosting);self.assertEqual(plan['previousRun'],53277228256)
                self.assertEqual(hosting.created,0)
                m.publish(folder,SHA,hosting);self.assertEqual(hosting.created,0);self.assertEqual(cli.call_count,1)
                self.assertTrue(all(call.args==(True,) for call in qualify.call_args_list))
                self.assertEqual(hosting.current[m.SITE]['live']['version'],'sites/'+m.SITE+'/versions/new')
                with self.assertRaises(ValueError):m.publish(folder,SHA,hosting)

    def test_readiness_and_fresh_state_before_only_site_creation(self):
        with tempfile.TemporaryDirectory() as name:
            folder=Path(name);target=self.package(folder);hosting=FakeHosting()
            config=m.hosting_config()
            with patch.object(m,'receipts',return_value=target),patch.object(m,'hosting_config',return_value=config),patch.object(m.subprocess,'run') as cli:
                plan=m.qualify(folder,SHA,hosting);self.assertTrue(plan['ready']);self.assertEqual(hosting.created,0)
                hosting.current[m.PROJECT]['live']['version']='drift'
                with self.assertRaises(ValueError):m.publish(folder,SHA,hosting)
                self.assertEqual(hosting.created,0);cli.assert_not_called()
                hosting.current=copy.deepcopy(plan['sitesBefore']);m.publish(folder,SHA,hosting)
                self.assertEqual(hosting.created,1);self.assertEqual(cli.call_count,1)
                self.assertIn('--only',cli.call_args.args[0]);self.assertIn(m.PROJECT,cli.call_args.args[0])
                with self.assertRaises(ValueError):m.publish(folder,SHA,hosting)
                self.assertEqual(hosting.created,1)


if __name__=='__main__':unittest.main()
