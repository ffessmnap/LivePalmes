"""Permanent, isolated Hosting site for the authenticated Multisport TEST pilot."""
import io
import json
import os
import re
import subprocess
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
import zipfile
from datetime import datetime, timezone
from pathlib import Path
import importlib.util

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location('ms_service', ROOT / 'tools/multisport-test-service.py')
service = importlib.util.module_from_spec(spec)
spec.loader.exec_module(service)
PROJECT = service.PROJECT
SITE = 'livepalmes-test-multisport'
URL = 'https://' + SITE + '.web.app'
ROUTE = '/multisport-test/'
WORKFLOW = '.github/workflows/livepalmes-multisport-test-hosting.yml'
HOSTING = 'https://firebasehosting.googleapis.com/v1beta1/'
AUTH = ('https://identitytoolkit.googleapis.com/admin/v2/projects/livepalmes-test/config'
        '?fields=name,subtype,authorizedDomains,mfa(state,enabledProviders,providerConfigs(state,totpProviderConfig(adjacentIntervals)))')
ASSET = re.compile(r'assets/[A-Za-z0-9_-][A-Za-z0-9._-]*-[A-Za-z0-9_-]{6,}\.(?:js|css|png|jpe?g|webp|svg|ico|avif|woff2?)')
SITE_NAME = re.compile(r'projects/(?:livepalmes-test|206080168534)/sites/([a-z0-9][a-z0-9-]{0,29})')
require, read, write, canonical, sha = service.require, service.read, service.write, service.canonical, service.sha


def context(candidate):
    require(os.environ.get('GITHUB_REPOSITORY') == 'ffessmnap/LivePalmes'
            and os.environ.get('GITHUB_REF') == 'refs/heads/main'
            and os.environ.get('GITHUB_WORKFLOW_REF') == 'ffessmnap/LivePalmes/' + WORKFLOW + '@refs/heads/main'
            and os.environ.get('GITHUB_RUN_ATTEMPT') == '1' and os.environ.get('GITHUB_SHA') == candidate
            and os.environ.get('CONFIRMATION') == SITE, 'Workflow ou site hors contrat TEST')


def hosting_config():
    headers = json.loads(subprocess.check_output(['node', '-p',
        "JSON.stringify(require('./tools/multisport-connected-preview').HEADERS)"], cwd=ROOT, text=True))
    return {'hosting': {'site': SITE, 'public': 'public', 'ignore': [],
            'redirects': [{'source': '/', 'destination': ROUTE, 'type': 302}],
            'rewrites': [{'source': '/api/multisport/admin/**', 'function': {'functionId': service.ADMIN_NAME, 'region': service.REGION}},
                         {'source': '/api/multisport/**', 'function': {'functionId': service.NAME, 'region': service.REGION}}],
            'headers': [{'source': p, 'headers': [{'key': k, 'value': v} for k, v in headers.items()]}
                        for p in (ROUTE.rstrip('/'), ROUTE + '**')] + [{'source': '/api/multisport/**', 'headers': [
                            {'key': 'Cache-Control', 'value': 'private, no-store'},
                            {'key': 'X-Robots-Tag', 'value': 'noindex, nofollow'},
                            {'key': 'X-Content-Type-Options', 'value': 'nosniff'}]}]}}


def app_entries(manifest):
    entries = manifest['app']
    require(isinstance(entries, list) and 2 <= len(entries) <= 100, 'Inventaire connecte invalide')
    names = []
    for e in entries:
        require(set(e) == {'name','bytes','sha256'} and (e['name'] == 'index.html' or ASSET.fullmatch(e['name']))
                and type(e['bytes']) is int and 0 <= e['bytes'] < 10 * 1024**2
                and service.SHA.fullmatch(e['sha256']), 'Fichier connecte hors contrat')
        names.append(e['name'])
    require(len(names) == len(set(names)) and 'index.html' in names, 'Inventaire connecte incomplet ou duplique')
    return entries


def prepare(admin_run, directory, candidate, cycle, build, previous_run=0):
    context(candidate)
    require(type(admin_run) is int and admin_run > 0, 'Run admin exact requis')
    directory.mkdir(parents=True, exist_ok=False)
    admin,target,reader=service.authenticate_admin_receipt(admin_run,directory/'admin-receipt',cycle)
    require(subprocess.run(['git','diff','--quiet',admin['candidate'],candidate,'--','tools/multisport'],cwd=ROOT).returncode==0,
            'Code applicatif depuis installation admin different de main')
    files=sorted(p.relative_to(build).as_posix() for p in build.rglob('*') if p.is_file())
    require('connected.html' in files and all(n=='connected.html' or ASSET.fullmatch(n) for n in files)
            and all(not p.is_symlink() for p in build.rglob('*')),'Build permanent hors format')
    entries=[]
    for name in files:
        data=(build/name).read_bytes();name='index.html' if name=='connected.html' else name
        out=directory/'public'/ROUTE.strip('/')/name;out.parent.mkdir(parents=True,exist_ok=True);out.write_bytes(data)
        entries.append({'name':name,'bytes':len(data),'sha256':sha(data)})
    manifest={'schema':2,'project':PROJECT,'candidate':candidate,'route':ROUTE,'app':entries,
              'backend':{'adminRun':admin_run,'adminTarget':target,'adminSourceSha256':admin['sourceSha256'],
                         'readerRun':reader['run'],'readerTarget':reader['target'],'readerSourceSha256':reader['sourceSha256']}}
    app_entries(manifest)
    write(directory/'manifest.json',manifest);write(directory/'firebase.json',hosting_config())
    if previous_run:
        previous_site(previous_run,directory,cycle,manifest)
    write(directory/'evidence.json',{'schema':2,'project':PROJECT,'site':SITE,'candidate':candidate,
                                     'adminRun':admin_run,'adminCandidate':admin['candidate'],'readerRun':reader['run'],
                                     'previousRun':previous_run})
    subprocess.run(['node','-e',"const p=require('node:path'),f=require('node:fs');const d=process.argv[1];require('./tools/multisport-preview-hosting').validateIndex(p.join(d,'public','multisport-test'),JSON.parse(f.readFileSync(p.join(d,'manifest.json'))).app)", str(directory)],cwd=ROOT,check=True)
    return package_hash(directory,candidate)


def previous_site(run,directory,cycle,manifest):
    info=cycle.artifact(run,'multisport-permanent-hosting-proof',directory/'previous-hosting',WORKFLOW)
    previous=read(directory/'previous-hosting/permanent-test-hosting-proof.json')
    require(previous['schema']==1 and previous['project']==PROJECT and previous['site']==SITE
            and previous['candidate']==info['head_sha'] and previous['url']==URL+ROUTE
            and previous['before']==previous['after'] and previous['productionTouched'] is False
            and SITE in previous['sitesAfter'] and SITE not in previous['sitesBefore'], 'Recu de creation du site absent ou incompatible')
    repo=os.environ['GITHUB_REPOSITORY']
    artifacts=[a for a in cycle.gh(f'repos/{repo}/actions/runs/{run}/artifacts?per_page=100')['artifacts']
               if a['name']=='multisport-permanent-package' and not a['expired']]
    require(len(artifacts)==1,'Paquet de la publication initiale absent ou ambigu')
    a=cycle.gh(f'repos/{repo}/actions/artifacts/{artifacts[0]["id"]}')
    require(a['workflow_run']['id']==run and re.fullmatch(r'sha256:[a-f0-9]{64}',a['digest']),'Paquet precedent hors run')
    data=subprocess.check_output(['gh','api',f'repos/{repo}/actions/artifacts/{a["id"]}/zip'])
    require('sha256:'+sha(data)==a['digest'],'Paquet precedent altere')
    with zipfile.ZipFile(io.BytesIO(data)) as z:
        old_manifest=json.loads(z.read('manifest.json'));old_config=json.loads(z.read('firebase.json'))
        evidence=json.loads(z.read('evidence.json'))
        admin=json.loads(z.read('admin-receipt/multisport-test-admin-service-proof.json'))
        reader=json.loads(z.read('admin-receipt/reader-update/multisport-test-reader-update-proof.json'))
        original=json.loads(z.read('admin-receipt/reader-update/original-install/multisport-test-service-proof.json'))
    require(sha(canonical({'evidence':evidence,'manifest':old_manifest,'adminReceipt':admin,'readerReceipt':reader,'originalReceipt':original,'config':old_config}))==previous['packageSha256'],'Paquet initial different du recu publie')
    expected=hosting_config();expected['hosting']['redirects'].append({'source':'/multisport-test','destination':ROUTE,'type':302})
    require(old_config==expected and old_manifest['app']==manifest['app'] and old_manifest['backend']==manifest['backend'], 'Correction hors suppression de la redirection redondante')
    write(directory/'previous-site.json',{'run':run,'receipt':previous,'manifest':old_manifest,'config':old_config,'artifactDigest':a['digest']})


def previous_proof(directory,evidence,manifest):
    run=evidence.get('previousRun',0)
    if not run:return None
    proof=read(directory/'previous-site.json');record=read(directory/'previous-hosting/permanent-test-hosting-proof.json')
    expected=hosting_config();expected['hosting']['redirects'].append({'source':'/multisport-test','destination':ROUTE,'type':302})
    require(proof['run']==run and proof['receipt']==record and record['site']==SITE and record['project']==PROJECT
            and proof['config']==expected and proof['manifest']['app']==manifest['app'] and proof['manifest']['backend']==manifest['backend'], 'Preuve correction Hosting non conforme')
    return proof


def receipts(directory):
    root=directory/'admin-receipt';admin=read(root/'multisport-test-admin-service-proof.json')
    reader=read(root/'reader-update/multisport-test-reader-update-proof.json')
    prior=read(root/'reader-update/original-install/multisport-test-service-proof.json')
    service.receipt_target(prior,{'head_sha':prior['candidate'],'id':prior['run']})
    service.reader_update_target(reader,{'head_sha':reader['candidate'],'id':reader['run']},prior)
    target=service.admin_target(admin,{'head_sha':admin['candidate'],'id':admin['run']},reader)
    return admin,reader,prior,target


def package_hash(directory,candidate):
    evidence=read(directory/'evidence.json');manifest=read(directory/'manifest.json');admin,reader,prior,target=receipts(directory)
    require(evidence['schema']==2 and evidence['project']==PROJECT and evidence['site']==SITE and evidence['candidate']==candidate
            and evidence['adminCandidate']==admin['candidate'] and evidence['adminRun']==admin['run'] and evidence['readerRun']==reader['run']
            and manifest['schema']==2 and manifest['candidate']==candidate and manifest['project']==PROJECT and manifest['route']==ROUTE
            and read(directory/'firebase.json')==hosting_config(),'Paquet permanent hors contrat')
    require(manifest['backend']=={'adminRun':admin['run'],'adminTarget':target,'adminSourceSha256':admin['sourceSha256'],
            'readerRun':reader['run'],'readerTarget':reader['target'],'readerSourceSha256':reader['sourceSha256']}, 'Receipts backend incompatibles')
    entries=app_entries(manifest);public=directory/'public';expected={ROUTE.strip('/')+'/'+e['name'] for e in entries}
    files={p.relative_to(public).as_posix() for p in public.rglob('*') if p.is_file()}
    require(files==expected and all(not p.is_symlink() for p in public.rglob('*')),'Racine publique hors inventaire')
    for e in entries:
        content=(public/ROUTE.strip('/')/e['name']).read_bytes();require(len(content)==e['bytes'] and sha(content)==e['sha256'],'Ressource connectee modifiee')
    return sha(canonical({'evidence':evidence,'manifest':manifest,'adminReceipt':admin,'readerReceipt':reader,'originalReceipt':prior,'config':hosting_config(),'previous':previous_proof(directory,evidence,manifest)}))


def backend_state(directory,google):
    admin,reader,prior,_=receipts(directory);_,observed=google.snapshot()
    require(observed==admin['after'],'Derive du backend TEST ou Hosting commun')
    with google.opener.open(urllib.request.Request(AUTH,headers={'Authorization':'Bearer '+google.token}),timeout=30) as resp:auth=json.load(resp)
    require(auth.get('name') in (f'projects/{PROJECT}/config',f'projects/{service.PROJECT_NUMBER}/config'),'Auth hors TEST')
    auth['authorizedDomains']=sorted(auth.get('authorizedDomains',[]))
    policies={}
    for name,expected in ((service.NAME,prior['invocation']),(service.ADMIN_NAME,admin['invocation'])):
        url=f'https://run.googleapis.com/v2/projects/{PROJECT}/locations/{service.REGION}/services/{name.lower()}:getIamPolicy'
        with google.opener.open(urllib.request.Request(url,headers={'Authorization':'Bearer '+google.token}),timeout=30) as resp:policy=json.load(resp)
        require(policy.get('bindings')==[expected],'Droit invocation modifie : '+name);policies[name]=sha(canonical(policy))
    require(google.no_session()==401,'Refus lecteur non confirme')
    url=f'https://{service.REGION}-{PROJECT}.cloudfunctions.net/{service.ADMIN_NAME}/api/multisport/admin/catalog'
    try:
        with google.opener.open(url,timeout=30):raise ValueError('Acces admin sans session accepte')
    except urllib.error.HTTPError as error:require(error.code==401,'Refus admin sans session non confirme')
    return {'backend':observed,'authSha256':sha(canonical(auth)),'invocationSha256':policies}


class Hosting:
    def __init__(self):
        g=service.Google();self.token=g.token;self.opener=g.opener

    def request(self,path,method='GET',body=None):
        url=HOSTING+path
        if path=='permissions': url='https://cloudresourcemanager.googleapis.com/v1/projects/'+PROJECT+':testIamPermissions'
        require((method=='GET' and (path==f'projects/{PROJECT}/sites?pageSize=100' or re.fullmatch(r'sites/[a-z0-9][a-z0-9-]{0,29}/releases\?pageSize=1',path)))
                or (method=='POST' and path in ('permissions',f'projects/{PROJECT}/sites?siteId={SITE}&validateOnly=true',f'projects/{PROJECT}/sites?siteId={SITE}')), 'API hors site TEST')
        try:
            with self.opener.open(urllib.request.Request(url,data=canonical(body) if body is not None else None,method=method,
                     headers={'Authorization':'Bearer '+self.token,'Content-Type':'application/json'}),timeout=45) as resp:
                return json.load(resp)
        except urllib.error.HTTPError as error:
            if 'validateOnly=true' in path:
                detail=json.loads(error.read()).get('error',{})
                terms=str(detail.get('message','')).lower()
                category=next((x for x in ('reserved','already','invalid','permission','quota','available') if x in terms),'unknown')
                raise ValueError(f'Validation site TEST HTTP {error.code}, {detail.get("status","unknown")}, {category}') from None
            raise

    def sites(self):
        result=self.request(f'projects/{PROJECT}/sites?pageSize=100');require(not result.get('nextPageToken'),'Inventaire des sites incomplet')
        rows={}
        for site in result.get('sites',[]):
            m=SITE_NAME.fullmatch(site['name']);require(m and m[1] not in rows,'Site hors projet ou duplique')
            releases=self.request(f'sites/{m[1]}/releases?pageSize=1').get('releases',[])
            live={'name':releases[0]['name'],'version':releases[0]['version']['name'],'message':releases[0].get('message','')} if releases else None
            rows[m[1]]={'name':site['name'],'type':site['type'],'defaultUrl':site['defaultUrl'],'appId':site.get('appId',''),'live':live}
        require(PROJECT in rows and rows[PROJECT]['type']=='DEFAULT_SITE','Site NAP commun absent')
        return rows

    def qualify(self,existing):
        perms=['firebasehosting.sites.get','firebasehosting.sites.list','firebasehosting.sites.update']
        if not existing:perms.append('firebasehosting.sites.create')
        granted=self.request('permissions','POST',{'permissions':perms}).get('permissions',[])
        require(set(perms)<=set(granted),'Permission Hosting TEST manquante pour le site permanent')
        if not existing:
            site=self.request(f'projects/{PROJECT}/sites?siteId={SITE}&validateOnly=true','POST',{})
            require(site.get('defaultUrl')==URL and SITE_NAME.fullmatch(site.get('name','')) and site['name'].endswith('/'+SITE), 'Identifiant site permanent non disponible')

    def create(self):
        site=self.request(f'projects/{PROJECT}/sites?siteId={SITE}','POST',{})
        require(site.get('defaultUrl')==URL and SITE_NAME.fullmatch(site.get('name','')) and site['name'].endswith('/'+SITE) and site.get('type')=='USER_SITE', 'Site cree hors contrat')


def qualify(directory, candidate, hosting):
    sites=hosting.sites();evidence=read(directory/'evidence.json');previous=previous_proof(directory,evidence,read(directory/'manifest.json'))
    backend=read(directory/'backend-before.json')
    if previous:
        require(sites==previous['receipt']['sitesAfter'] and backend==previous['receipt']['after'], 'Derive depuis publication precedente')
    else:
        require(SITE not in sites,'Site permanent existe deja : examiner son recu avant toute publication')
    hosting.qualify(previous is not None)
    plan={'schema':1,'project':PROJECT,'site':SITE,'candidate':candidate,'packageSha256':package_hash(directory,candidate),
          'observedAtUtc':datetime.now(timezone.utc).isoformat(),'before':backend,'sitesBefore':sites,'ready':True,'previousRun':evidence.get('previousRun',0)}
    write(directory/'permanent-hosting-plan.json',plan);return plan


def wait_site(hosting, before, release_message=None):
    # Firebase documents that a newly created site can take minutes to propagate.
    for _ in range(12):
        try:
            sites=hosting.sites()
        except urllib.error.HTTPError as error:
            if error.code != 404:
                raise
            time.sleep(10)
            continue
        require(set(sites)-set(before) <= {SITE} and all(sites.get(n)==row for n,row in before.items() if n!=SITE),
                'Derive des autres sites TEST')
        target=sites.get(SITE)
        if target is not None:
            require(target['type']=='USER_SITE' and target['defaultUrl']==URL, 'Site cree hors contrat')
            if SITE in before:
                require({k:v for k,v in target.items() if k!='live'}=={k:v for k,v in before[SITE].items() if k!='live'},'Metadonnees site permanent modifiees')
            if release_message is None or (target['live'] and target['live'].get('message')==release_message
                    and target['live']['version'].startswith('sites/'+SITE+'/versions/')
                    and (SITE not in before or target['live']['version']!=before[SITE]['live']['version'])):
                return sites
        time.sleep(10)
    raise ValueError('Site permanent pas encore atteste; examiner le dernier etat sans nouvelle creation')


def publish(directory, candidate, hosting):
    plan=read(directory/'permanent-hosting-plan.json')
    require(plan['ready'] is True and plan['project']==PROJECT and plan['site']==SITE and plan['candidate']==candidate
            and plan['packageSha256']==package_hash(directory,candidate) and plan['before']==read(directory/'backend-before.json'), 'Preflight hors candidat ou derive')
    age=(datetime.now(timezone.utc)-datetime.fromisoformat(plan['observedAtUtc'])).total_seconds()
    require(0<=age<=3600,'Preflight Hosting TEST perime')
    require(hosting.sites()==plan['sitesBefore'],'Derive des sites TEST avant publication')
    existing=SITE in plan['sitesBefore']
    require(existing==bool(plan.get('previousRun',0)),'Creation ou mise a jour non autorisee')
    hosting.qualify(existing)
    if not existing:
        hosting.create()
        write(directory/'progress.json',{'site':SITE,'stage':'created','candidate':candidate})
        wait_site(hosting,plan['sitesBefore'])
    message='Multisport TEST permanent '+candidate
    # The generated config contains only the explicitly named site; no .firebaserc or project-root config is used.
    subprocess.run([str(ROOT/'tests/firestore-rules/node_modules/.bin/firebase'),'deploy','--only','hosting','--project',PROJECT,
         '--config',str(directory/'firebase.json'),'--non-interactive','--message',message],cwd=directory,check=True)
    write(directory/'progress.json',{'site':SITE,'stage':'deploy-returned','candidate':candidate})
    sites=wait_site(hosting,plan['sitesBefore'],message)
    write(directory/'progress.json',{'site':SITE,'stage':'deployed','candidate':candidate,'sitesAfter':sites})
    return sites


def served_check(directory):
    manifest=read(directory/'manifest.json');opener=urllib.request.build_opener(service.NoRedirect())
    def fetch(path):
        req=urllib.request.Request(URL+path,headers={'Accept-Encoding':'identity'})
        try:
            with opener.open(req,timeout=30) as resp:return resp.status,resp.read(),resp.headers
        except urllib.error.HTTPError as error:return error.code,b'',error.headers
    results=[]
    for e in manifest['app']:
        path=ROUTE+('' if e['name']=='index.html' else e['name'])
        status,body,headers=fetch(path)
        if e['name']=='index.html':
            for _ in range(6):
                if status not in (404,502,503) and not (status in (301,302,307,308) and headers.get('Location') in (ROUTE,URL+ROUTE)):
                    break
                time.sleep(5);status,body,headers=fetch(path)
        require(status==200 and len(body)==e['bytes'] and sha(body)==e['sha256'] and 'no-store' in headers.get('Cache-Control','')
                and 'noindex' in headers.get('X-Robots-Tag','') and headers.get('X-Content-Type-Options')=='nosniff'
                and headers.get('Content-Security-Policy'),'HTTP fichier permanent non confirme : '+path)
        results.append({'path':path,'status':status,'sha256':e['sha256']})
    status,_,headers=fetch('/')
    require(status in (301,302,307,308) and headers.get('Location') in (ROUTE,URL+ROUTE),'Redirection racine invalide')
    for path in ('/api/multisport/directory','/api/multisport/admin/catalog'):
        status,_,headers=fetch(path);require(status==401 and 'no-store' in headers.get('Cache-Control',''),'Refus HTTP non confirme : '+path)
        results.append({'path':path,'status':status})
    return results


def finish(directory,candidate,google):
    plan=read(directory/'permanent-hosting-plan.json');progress=read(directory/'progress.json');observed=backend_state(directory,google)
    require(progress['stage']=='deployed' and progress['candidate']==candidate and observed==plan['before'],'Derive backend, Auth, invocation ou Rules apres Hosting')
    proof={'schema':1,'project':PROJECT,'site':SITE,'url':URL+ROUTE,'candidate':candidate,'packageSha256':package_hash(directory,candidate),
           'preview':read(directory/'evidence.json'),'before':plan['before'],'after':observed,'sitesBefore':plan['sitesBefore'],
           'sitesAfter':progress['sitesAfter'],'served':served_check(directory),'observedAtUtc':datetime.now(timezone.utc).isoformat(),'productionTouched':False}
    write(directory/'permanent-test-hosting-proof.json',proof);return proof


def main():
    mode, location, candidate, *extra = sys.argv[1:];directory=Path(location);context(candidate)
    if mode=='prepare':prepare(int(extra[0]),directory,candidate,service.load_cycle(),Path(extra[1]),int(extra[2]) if len(extra)>2 else 0)
    elif mode=='check':
        require(package_hash(directory,candidate)==extra[0],'Empreinte paquet permanente differente')
    elif mode=='hash':print(package_hash(directory,candidate))
    elif mode=='download-plan':
        info=service.load_cycle().artifact(extra[0],'multisport-permanent-readiness',directory,WORKFLOW)
        plan=read(directory/'permanent-hosting-plan.json');require(info['head_sha']==candidate and plan['packageSha256']==package_hash(directory,candidate),'Plan hors main ou paquet')
    elif mode=='backend-before':write(directory/'backend-before.json',backend_state(directory,service.Google()))
    elif mode=='readiness':qualify(directory,candidate,Hosting())
    elif mode=='publish':publish(directory,candidate,Hosting())
    elif mode=='finish':finish(directory,candidate,service.Google())
    else:raise ValueError('Mode interdit')


if __name__=='__main__':main()
