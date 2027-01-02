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
SITE = 'livepalmes-test--multisport'
URL = 'https://' + SITE + '.web.app'
ROUTE = '/multisport-test/'
WORKFLOW = '.github/workflows/livepalmes-multisport-test-hosting.yml'
PREVIEW = '.github/workflows/livepalmes-verification-preview.yml'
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
            'redirects': [{'source': '/', 'destination': ROUTE, 'type': 302},
                          {'source': '/multisport-test', 'destination': ROUTE, 'type': 302}],
            'rewrites': [{'source': '/api/multisport/**', 'function': {'functionId': service.NAME, 'region': service.REGION}}],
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


def prepare(preview_run, directory, candidate, cycle):
    context(candidate)
    require(type(preview_run) is int and preview_run > 0, 'Run apercu exact requis')
    repo = os.environ['GITHUB_REPOSITORY']
    info = cycle.gh(f'repos/{repo}/actions/runs/{preview_run}')
    require(info['path'] == PREVIEW and info['event'] == 'pull_request' and info['status'] == 'completed'
            and info['conclusion'] == 'success' and info['run_attempt'] == 1, 'Apercu non publie ou ambigu')
    jobs = cycle.gh(f'repos/{repo}/actions/runs/{preview_run}/jobs?per_page=100')['jobs']
    require(sum(j['name'] == 'Creer un apercu isole' and j['conclusion'] == 'success' for j in jobs) == 1,
            'Publication du canal non attestee')
    artifacts = [a for a in cycle.gh(f'repos/{repo}/actions/runs/{preview_run}/artifacts?per_page=100')['artifacts']
                 if a['name'].startswith('multisport-connected-preview-') and not a['expired']]
    require(len(artifacts) == 1, 'Artefact connecte absent ou ambigu')
    a = cycle.gh(f'repos/{repo}/actions/artifacts/{artifacts[0]["id"]}')
    require(a['workflow_run']['id'] == preview_run and re.fullmatch(r'sha256:[a-f0-9]{64}', a['digest']), 'Artefact hors run')
    data = subprocess.check_output(['gh','api',f'repos/{repo}/actions/artifacts/{a["id"]}/zip'])
    require('sha256:' + sha(data) == a['digest'], 'Archive apercu alteree')
    directory.mkdir(parents=True, exist_ok=False)
    with zipfile.ZipFile(io.BytesIO(data)) as z:
        manifest = json.loads(z.read('manifest.json'))
        m = manifest['candidate']
        require(manifest['schema'] == 1 and manifest['project'] == PROJECT and manifest['route'] == ROUTE
                and service.COMMIT.fullmatch(m) and a['name'] == f'multisport-connected-preview-{m}-1', 'Manifeste hors apercu TEST')
        entries = app_entries(manifest)
        names = ['manifest.json'] + [ROUTE.strip('/') + '/' + e['name'] for e in entries]
        require(sorted(z.namelist()) == sorted(names) and sum(x.file_size for x in z.infolist()) < 50 * 1024**2,
                'Contenu non admissible dans le site permanent')
        for e in entries:
            name = ROUTE.strip('/') + '/' + e['name']; content = z.read(name)
            require(len(content) == e['bytes'] and sha(content) == e['sha256'], 'Ressource apercu alteree')
            path = directory / 'public' / name; path.parent.mkdir(parents=True, exist_ok=True); path.write_bytes(content)
    # The released preview merge includes its request only. Its exact application tree must still match main.
    commit = cycle.gh(f'repos/{repo}/git/commits/{m}')
    require(info['head_sha'] in {p['sha'] for p in commit['parents']}, 'Commit fusion hors PR')
    subprocess.run(['git','fetch','--no-tags','origin',m], cwd=ROOT, check=True, stdout=subprocess.DEVNULL)
    require(subprocess.run(['git','diff','--quiet',m,candidate,'--','tools/multisport','tools/multisport-deployment/contract.json'],cwd=ROOT).returncode == 0,
            'Code applicatif depuis apercu different de main')
    backend = manifest['backend']
    receipt, target = service.authenticate_receipt(backend['backendRun'], directory / 'backend-receipt', cycle)
    require(backend['candidate'] == m and backend['project'] == PROJECT and backend['service'] == service.NAME
            and backend['target'] == target and backend['backendCandidate'] == receipt['candidate']
            and backend['sourceSha256'] == receipt['sourceSha256'] and backend['contractSha256'] == receipt['contractSha256'],
            'Backend de l apercu non atteste')
    write(directory/'manifest.json',manifest)
    write(directory/'firebase.json',hosting_config())
    write(directory/'evidence.json',{'schema':1,'project':PROJECT,'site':SITE,'candidate':candidate,'previewRun':preview_run,
          'previewArtifact':a['id'],'previewDigest':a['digest'],'previewCandidate':m,'backendRun':receipt['run']})
    # Reuse the index validation of the connected preview; it rejects unlisted or remote assets.
    subprocess.run(['node','-e',"const p=require('node:path'),f=require('node:fs');const d=process.argv[1];require('./tools/multisport-preview-hosting').validateIndex(p.join(d,'public','multisport-test'),JSON.parse(f.readFileSync(p.join(d,'manifest.json'))).app)", str(directory)],cwd=ROOT,check=True)
    return package_hash(directory, candidate)


def package_hash(directory, candidate):
    evidence = read(directory/'evidence.json'); manifest = read(directory/'manifest.json'); receipt=read(directory/'backend-receipt/multisport-test-service-proof.json')
    require(evidence['project']==PROJECT and evidence['site']==SITE and evidence['candidate']==candidate
            and evidence['previewCandidate']==manifest['candidate'] and evidence['backendRun']==receipt['run']
            and manifest['project']==PROJECT and manifest['route']==ROUTE and read(directory/'firebase.json')==hosting_config(), 'Paquet permanent hors contrat')
    target=service.receipt_target(receipt,{'head_sha':receipt['candidate'],'id':receipt['run']})
    require(manifest['backend']['target']==target and manifest['backend']['sourceSha256']==receipt['sourceSha256']
            and manifest['backend']['contractSha256']==receipt['contractSha256'], 'Recu backend incompatible')
    entries=app_entries(manifest)
    public=directory/'public'; expected={ROUTE.strip('/')+'/'+e['name'] for e in entries}
    files={p.relative_to(public).as_posix() for p in public.rglob('*') if p.is_file()}
    require(files==expected and all(not p.is_symlink() for p in public.rglob('*')), 'Racine publique hors inventaire')
    for e in entries:
        content=(public/ROUTE.strip('/')/e['name']).read_bytes()
        require(len(content)==e['bytes'] and sha(content)==e['sha256'], 'Ressource connectee modifiee')
    return sha(canonical({'evidence':evidence,'manifest':manifest,'backendReceipt':receipt,'config':hosting_config()}))


def backend_state(directory, google):
    receipt=read(directory/'backend-receipt/multisport-test-service-proof.json')
    _, observed=google.snapshot()
    require(observed==receipt['after'], 'Derive du backend TEST ou Hosting commun')
    with google.opener.open(urllib.request.Request(AUTH,headers={'Authorization':'Bearer '+google.token}),timeout=30) as resp:
        auth=json.load(resp)
    require(auth.get('name') in (f'projects/{PROJECT}/config',f'projects/{service.PROJECT_NUMBER}/config'), 'Auth hors TEST')
    auth['authorizedDomains']=sorted(auth.get('authorizedDomains',[]))
    policy=google.request('https://run.googleapis.com/v2/projects/'+PROJECT+'/locations/'+service.REGION+'/services/'+service.NAME.lower()+':getIamPolicy')
    require(policy.get('bindings') == [receipt['invocation']], 'Droit invocation du lecteur modifie')
    require(google.no_session()==401, 'Refus sans session non confirme')
    return {'backend':observed,'authSha256':sha(canonical(auth)),'invocationSha256':sha(canonical(policy))}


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
    sites=hosting.sites();require(SITE not in sites,'Site permanent existe deja : examiner son recu avant toute publication')
    hosting.qualify(False)
    plan={'schema':1,'project':PROJECT,'site':SITE,'candidate':candidate,'packageSha256':package_hash(directory,candidate),
          'observedAtUtc':datetime.now(timezone.utc).isoformat(),'before':read(directory/'backend-before.json'),'sitesBefore':sites,'ready':True}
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
        require(set(sites)-set(before) <= {SITE} and all(sites.get(n)==row for n,row in before.items()),
                'Derive des autres sites TEST')
        target=sites.get(SITE)
        if target is not None:
            require(target['type']=='USER_SITE' and target['defaultUrl']==URL, 'Site cree hors contrat')
            if release_message is None or (target['live'] and target['live'].get('message')==release_message
                    and target['live']['version'].startswith('sites/'+SITE+'/versions/')):
                return sites
        time.sleep(10)
    raise ValueError('Site permanent pas encore atteste; examiner le dernier etat sans nouvelle creation')


def publish(directory, candidate, hosting):
    plan=read(directory/'permanent-hosting-plan.json')
    require(plan['ready'] is True and plan['project']==PROJECT and plan['site']==SITE and plan['candidate']==candidate
            and plan['packageSha256']==package_hash(directory,candidate) and plan['before']==read(directory/'backend-before.json'), 'Preflight hors candidat ou derive')
    age=(datetime.now(timezone.utc)-datetime.fromisoformat(plan['observedAtUtc'])).total_seconds()
    require(0<=age<=3600,'Preflight Hosting TEST perime')
    require(hosting.sites()==plan['sitesBefore'] and SITE not in plan['sitesBefore'],'Derive des sites TEST avant publication')
    hosting.qualify(False);hosting.create()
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


def finish(directory,candidate,google):
    plan=read(directory/'permanent-hosting-plan.json');progress=read(directory/'progress.json');observed=backend_state(directory,google)
    require(progress['stage']=='deployed' and progress['candidate']==candidate and observed==plan['before'],'Derive backend, Auth, invocation ou Rules apres Hosting')
    proof={'schema':1,'project':PROJECT,'site':SITE,'url':URL+ROUTE,'candidate':candidate,'packageSha256':package_hash(directory,candidate),
           'preview':read(directory/'evidence.json'),'before':plan['before'],'after':observed,'sitesBefore':plan['sitesBefore'],
           'sitesAfter':progress['sitesAfter'],'observedAtUtc':datetime.now(timezone.utc).isoformat(),'productionTouched':False}
    write(directory/'permanent-test-hosting-proof.json',proof);return proof


def main():
    mode, location, candidate, *extra = sys.argv[1:];directory=Path(location);context(candidate)
    if mode=='prepare':prepare(int(extra[0]),directory,candidate,service.load_cycle())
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
