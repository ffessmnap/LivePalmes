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



ACCESS_MIGRATION = '005-r15-access-admin'
ACCESS_SQL = ROOT/'tools/multisport/migrations'/f'{ACCESS_MIGRATION}.up.sql'
ACCESS_PROOF = ROOT/'tools/multisport-deployment/evidence/migration-005-test.json'


def access_migration(proof,chain):
    by_run={r['run']:r for r in chain['steps']}
    reader=by_run.get(proof['readerRun']);admin=by_run.get(proof['adminRun'])
    require(reader and admin and reader['kind']=='reader' and admin['kind']=='admin' and admin['previousRun']==reader['run']
            and proof['schema']==1 and proof['project']==PROJECT and proof['passed'] is True and proof['productionTouched'] is False
            and proof['targetDigest']==service.contract()['recipeTargetDigest'] and service.SHA.fullmatch(proof['applicationProofSha256'])
            and proof['migrationSha256']==sha(ACCESS_SQL.read_bytes())
            and proof['initialMigrations']==['001-r10','002-r11-preview','004-r13-discipline-admin']
            and proof['finalMigrations']==proof['initialMigrations']+[ACCESS_MIGRATION]
            and proof['createdTables']==['ms_access_audit_events'] and proof['initialMsTables']==24 and proof['finalMsTables']==25
            and proof['nativeComparison']=={'equal':True,'referenceTables':88,'candidateTables':88,'differences':[]}
            and proof['nativeUnchanged'] is True and proof['accessTablesUnchanged'] is True and proof['otherMsTablesUnchanged'] is True
            and proof['clubsBefore']==proof['clubsAfter']==1965 and proof['journalRows']==0
            and proof['seed']=={'regionsBefore':0,'regionsAfter':15,'referencesBefore':0,'referencesAfter':30,'conflicts':0}
            and proof['schemaScopedRW'] is True and proof['tlsConfirmed'] is True, 'Recu migration/regions 005 TEST non conforme')
    when=datetime.fromisoformat(proof['completedAtUtc'].replace('Z','+00:00'))
    updated=datetime.fromisoformat(admin['target']['updateTime'].replace('Z','+00:00'))
    require(updated<=when<=datetime.now(timezone.utc),'Chronologie de migration 005 invalide')
    return sha(canonical(proof))



WORKFLOW_PROOF = ROOT/'tools/multisport-deployment/evidence/migration-006-test.json'
WORKFLOW_TABLES = ['ms_access_cases','ms_access_case_events','ms_access_case_notifications']


def workflow_migration(proof,chain,previous_migration):
    previous_digest=access_migration(previous_migration,chain)
    by_run={r['run']:r for r in chain['steps']}
    reader=by_run.get(proof['readerRun']);admin=by_run.get(proof['adminRun'])
    require(reader and admin and reader['kind']=='reader' and admin['kind']=='admin' and admin['previousRun']==reader['run']
            and reader.get('releaseKind')==admin.get('releaseKind')=='workflows' and reader['signupPolicy']==admin['signupPolicy']
            and proof['schema']==1 and proof['project']==PROJECT and proof['passed'] is True and proof['productionTouched'] is False
            and proof['targetDigest']==service.contract()['recipeTargetDigest'] and service.SHA.fullmatch(proof['applicationProofSha256'])
            and proof['previousMigrationProofSha256']==previous_digest and proof['migrationSha256']==sha(service.WORKFLOWS_SQL.read_bytes())
            and proof['initialMigrations']==previous_migration['finalMigrations']
            and proof['finalMigrations']==proof['initialMigrations']+[service.WORKFLOWS_MIGRATION]
            and proof['createdTables']==WORKFLOW_TABLES and proof['initialMsTables']==25 and proof['finalMsTables']==28
            and proof['nativeComparison']=={'equal':True,'referenceTables':88,'candidateTables':88,'differences':[]}
            and proof['nativeUnchanged'] is True and proof['accessTablesUnchanged'] is True and proof['priorMsTablesUnchanged'] is True
            and proof['clubsBefore']==proof['clubsAfter']==1965 and proof['newTableRows']=={table:0 for table in WORKFLOW_TABLES}
            and proof['territoriesBefore']==proof['territoriesAfter']==15 and proof['territoryReferencesBefore']==proof['territoryReferencesAfter']==30
            and proof['schemaScopedRW'] is True and proof['tlsConfirmed'] is True,'Recu migration 006 TEST non conforme')
    when=datetime.fromisoformat(proof['completedAtUtc'].replace('Z','+00:00'))
    updated=datetime.fromisoformat(admin['target']['updateTime'].replace('Z','+00:00'))
    previous=datetime.fromisoformat(previous_migration['completedAtUtc'].replace('Z','+00:00'))
    require(previous<=updated<=when<=datetime.now(timezone.utc),'Chronologie de migration 006 invalide')
    return sha(canonical(proof))


def source_files(build):
    require({p.name for p in build.iterdir()}==service.FILES and all(p.is_file() and not p.is_symlink() for p in build.iterdir()),'Build serveur hors contrat')
    return {p.name:sha(p.read_bytes()) for p in build.iterdir()}




def attested_site_config(run,proof,cycle):
    if 'hostingConfig' in proof:
        return proof['hostingConfig']
    # The first permanent site receipt predates the explicit config witness.
    repo=os.environ['GITHUB_REPOSITORY']
    artifacts=[a for a in cycle.gh(f'repos/{repo}/actions/runs/{run}/artifacts?per_page=100')['artifacts']
               if a['name']=='multisport-permanent-package' and not a['expired']]
    require(len(artifacts)==1,'Paquet Hosting precedent absent ou ambigu')
    a=cycle.gh(f'repos/{repo}/actions/artifacts/{artifacts[0]["id"]}')
    require(a['workflow_run']['id']==run and re.fullmatch(r'sha256:[a-f0-9]{64}',a['digest']),'Paquet precedent hors run')
    data=subprocess.check_output(['gh','api',f'repos/{repo}/actions/artifacts/{a["id"]}/zip'])
    require('sha256:'+sha(data)==a['digest'],'Paquet precedent altere')
    with zipfile.ZipFile(io.BytesIO(data)) as z:
        config=json.loads(z.read('firebase.json'));evidence=json.loads(z.read('evidence.json'));manifest=json.loads(z.read('manifest.json'))
        admin=json.loads(z.read('admin-receipt/multisport-test-admin-service-proof.json'))
        reader=json.loads(z.read('admin-receipt/reader-update/multisport-test-reader-update-proof.json'))
        original=json.loads(z.read('admin-receipt/reader-update/original-install/multisport-test-service-proof.json'))
        previous=json.loads(z.read('previous-site.json')) if evidence.get('previousRun') else None
    require(sha(canonical({'config':config,'evidence':evidence,'manifest':manifest,'adminReceipt':admin,'readerReceipt':reader,'originalReceipt':original,'previous':previous}))==proof['packageSha256'],'Configuration precedente non liee au recu')
    return config


def previous_app(run,directory,cycle,chain):
    info=cycle.artifact(run,'multisport-permanent-hosting-proof',directory/'previous-hosting',WORKFLOW)
    proof=read(directory/'previous-hosting/permanent-test-hosting-proof.json')
    states=[service.sources_root(chain)]+[r['after'] for r in chain['steps']]
    require(proof['schema']==1 and proof['project']==PROJECT and proof['site']==SITE and proof['url']==URL+ROUTE
            and proof['candidate']==info['head_sha'] and proof['productionTouched'] is False and proof['before']==proof['after']
            and proof['after'] in states and SITE in proof['sitesAfter'] and proof['sitesAfter'][SITE]['type']=='USER_SITE'
            and proof['sitesAfter'][SITE]['defaultUrl']==URL and proof['sitesAfter'][SITE]['live'], 'Recu site existant non atteste')
    config=attested_site_config(run,proof,cycle);require(config==hosting_config(),'Configuration Hosting precedente differente')
    write(directory/'previous-site-release.json',proof);write(directory/'previous-site-config.json',config)
    return proof


RELEASE_SCHEMA={'access':3,'workflows':4,service.CLUB_SPACE_RELEASE:5}
SCHEMA_RELEASE={value:key for key,value in RELEASE_SCHEMA.items()}


def release_packages_compatible(packages,release_kind):
    if not all(packages[k].get('kind')==k for k in service.SOURCE_NAMES):
        return False
    if release_kind==service.CLUB_SPACE_RELEASE:
        # The reader is unchanged when only club administration routes change.
        # Its existing 006 receipt and the exact built archive remain required.
        return (packages['admin'].get('releaseKind')==release_kind
                and packages['reader'].get('releaseKind') in ('workflows',release_kind))
    return all(packages[k].get('releaseKind','access')==release_kind for k in service.SOURCE_NAMES)


def prepare_access(directory,candidate,cycle,build,previous_run,sources_run,sources_kind,reader_build,admin_build,release_kind='access'):
    context(candidate);directory.mkdir(parents=True,exist_ok=False)
    require(release_kind==service.source_release_kind(),'Type de livraison incompatible avec le schema du candidat')
    require(release_kind in RELEASE_SCHEMA,'Profil de preparation sources uniquement ; publication Hosting interdite')
    schema=RELEASE_SCHEMA[release_kind]
    chain=service.authenticate_sources_chain(sources_run,sources_kind,directory/'sources-receipts',cycle)
    state,packages,_,_=service.sources_chain_state(chain)
    require(chain['steps'] and release_packages_compatible(packages,release_kind),'Deux archives sources compatibles requises')
    require(source_files(reader_build)==packages['reader']['archive']['files'] and source_files(admin_build)==packages['admin']['archive']['files'], 'Build backend different des sources attestees')
    migration=read(ACCESS_PROOF);access_migration(migration,chain)
    if schema in (4,5):
        workflow=read(WORKFLOW_PROOF);workflow_migration(workflow,chain,migration);write(directory/'migration-006-test.json',workflow)
    files=sorted(p.relative_to(build).as_posix() for p in build.rglob('*') if p.is_file())
    require('connected.html' in files and all(n=='connected.html' or ASSET.fullmatch(n) for n in files)
            and all(not p.is_symlink() for p in build.rglob('*')),'Build permanent hors format')
    entries=[]
    for name in files:
        data=(build/name).read_bytes();name='index.html' if name=='connected.html' else name
        out=directory/'public'/ROUTE.strip('/')/name;out.parent.mkdir(parents=True,exist_ok=True);out.write_bytes(data)
        entries.append({'name':name,'bytes':len(data),'sha256':sha(data)})
    manifest={'schema':schema,'project':PROJECT,'candidate':candidate,'route':ROUTE,'app':entries,
              'backend':{k:{'run':packages[k]['run'],'sourceSha256':packages[k]['sourceSha256'],'target':packages[k]['target']} for k in service.SOURCE_NAMES}}
    app_entries(manifest);previous_app(previous_run,directory,cycle,chain)
    write(directory/'manifest.json',manifest);write(directory/'firebase.json',hosting_config());write(directory/'sources-chain.json',chain)
    write(directory/'migration-005-test.json',migration)
    write(directory/'evidence.json',{'schema':schema,'project':PROJECT,'site':SITE,'candidate':candidate,'previousRun':previous_run,'sourcesRun':sources_run,'sourcesKind':sources_kind})
    subprocess.run(['node','-e',"const p=require('node:path'),f=require('node:fs');const d=process.argv[1];require('./tools/multisport-preview-hosting').validateIndex(p.join(d,'public','multisport-test'),JSON.parse(f.readFileSync(p.join(d,'manifest.json'))).app)",str(directory)],cwd=ROOT,check=True)
    return package_hash(directory,candidate)


def access_package(directory,evidence,manifest):
    chain=read(directory/'sources-chain.json');state,packages,run,kind=service.sources_chain_state(chain)
    previous=read(directory/'previous-site-release.json');migration=read(directory/'migration-005-test.json')
    require(evidence['sourcesRun']==run and evidence['sourcesKind']==kind and evidence['previousRun']>0
            and previous==read(directory/'previous-hosting/permanent-test-hosting-proof.json')
            and previous['after'] in [service.sources_root(chain)]+[r['after'] for r in chain['steps']]
            and read(directory/'previous-site-config.json')==hosting_config()
            and migration==read(ACCESS_PROOF),'Preuves Hosting comptes incompatibles')
    require(manifest['backend']=={k:{'run':packages[k]['run'],'sourceSha256':packages[k]['sourceSha256'],'target':packages[k]['target']} for k in service.SOURCE_NAMES},'Recu backend comptes hors build')
    access_migration(migration,chain)
    release_kind=SCHEMA_RELEASE[evidence['schema']]
    require(release_kind==service.source_release_kind() and release_packages_compatible(packages,release_kind),'Livraison ou sources incompatibles avec le schema')
    extra={'chain':chain,'previous':previous,'previousConfig':read(directory/'previous-site-config.json'),'migration':migration}
    if evidence['schema'] in (4,5):
        workflow=read(directory/'migration-006-test.json');require(workflow==read(WORKFLOW_PROOF),'Preuve migration 006 hors main');workflow_migration(workflow,chain,migration)
        extra['workflowMigration']=workflow
    return extra,state


def package_hash(directory,candidate):
    evidence=read(directory/'evidence.json');manifest=read(directory/'manifest.json')
    require(evidence['project']==PROJECT and evidence['site']==SITE and evidence['candidate']==candidate
            and manifest['candidate']==candidate and manifest['project']==PROJECT and manifest['route']==ROUTE
            and read(directory/'firebase.json')==hosting_config(),'Paquet permanent hors contrat')
    if evidence['schema'] in (3,4,5):
        require(manifest['schema']==evidence['schema'],'Version de manifeste incompatible')
        extra,_=access_package(directory,evidence,manifest)
    else:
        admin,reader,prior,target=receipts(directory)
        require(evidence['schema']==2 and manifest['schema']==2 and evidence['adminCandidate']==admin['candidate']
                and evidence['adminRun']==admin['run'] and evidence['readerRun']==reader['run'],'Recu historique incompatible')
        require(manifest['backend']=={'adminRun':admin['run'],'adminTarget':target,'adminSourceSha256':admin['sourceSha256'],
                'readerRun':reader['run'],'readerTarget':reader['target'],'readerSourceSha256':reader['sourceSha256']}, 'Receipts backend incompatibles')
        extra={'adminReceipt':admin,'readerReceipt':reader,'originalReceipt':prior,'previous':previous_proof(directory,evidence,manifest)}
    entries=app_entries(manifest);public=directory/'public';expected={ROUTE.strip('/')+'/'+e['name'] for e in entries}
    files={p.relative_to(public).as_posix() for p in public.rglob('*') if p.is_file()}
    require(files==expected and all(not p.is_symlink() for p in public.rglob('*')),'Racine publique hors inventaire')
    for e in entries:
        content=(public/ROUTE.strip('/')/e['name']).read_bytes();require(len(content)==e['bytes'] and sha(content)==e['sha256'],'Ressource connectee modifiee')
    return sha(canonical({'evidence':evidence,'manifest':manifest,'config':hosting_config()}|extra))


def backend_state(directory,google):
    evidence=read(directory/'evidence.json')
    if evidence['schema'] in (3,4,5):
        chain=read(directory/'sources-chain.json');expected,_,_,_=service.sources_chain_state(chain)
        admin,prior=chain['admin'],chain['original'];expected_backend=expected['backend']
    else:
        admin,reader,prior,_=receipts(directory);expected_backend=admin['after'];expected=None
    _,observed=google.snapshot()
    require(observed==expected_backend,'Derive du backend TEST ou Hosting commun')
    with google.opener.open(urllib.request.Request(AUTH,headers={'Authorization':'Bearer '+google.token}),timeout=30) as resp:auth=json.load(resp)
    require(auth.get('name') in (f'projects/{PROJECT}/config',f'projects/{service.PROJECT_NUMBER}/config'),'Auth hors TEST')
    auth['authorizedDomains']=sorted(auth.get('authorizedDomains',[]))
    policies={}
    for name,binding in ((service.NAME,prior['invocation']),(service.ADMIN_NAME,admin['invocation'])):
        url=f'https://run.googleapis.com/v2/projects/{PROJECT}/locations/{service.REGION}/services/{name.lower()}:getIamPolicy'
        with google.opener.open(urllib.request.Request(url,headers={'Authorization':'Bearer '+google.token}),timeout=30) as resp:policy=json.load(resp)
        require(policy.get('bindings')==[binding],'Droit invocation modifie : '+name);policies[name]=sha(canonical(policy))
    require(google.no_session()==401,'Refus lecteur non confirme')
    url=f'https://{service.REGION}-{PROJECT}.cloudfunctions.net/{service.ADMIN_NAME}/api/multisport/admin/catalog'
    try:
        with google.opener.open(url,timeout=30):raise ValueError('Acces admin sans session accepte')
    except urllib.error.HTTPError as error:require(error.code==401,'Refus admin sans session non confirme')
    result={'backend':observed,'authSha256':sha(canonical(auth)),'invocationSha256':policies}
    if expected is not None:require(result==expected,'Derive Auth ou invocation apres sources')
    if evidence['schema'] in (4,5):
        _,packages,_,_=service.sources_chain_state(chain)
        with google.opener.open(urllib.request.Request(service.SIGNUP_CONFIG,headers={'Authorization':'Bearer '+google.token}),timeout=30) as resp:policy=service.signup_policy(json.load(resp))
        require(policy==packages['reader']['signupPolicy']==packages['admin']['signupPolicy'],'Politique Auth inscription a derive')
    return result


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
    sites=hosting.sites();evidence=read(directory/'evidence.json');manifest=read(directory/'manifest.json')
    backend=read(directory/'backend-before.json')
    if evidence['schema'] in (3,4,5):
        extra,expected=access_package(directory,evidence,manifest);previous=extra['previous']
        require(sites==previous['sitesAfter'] and backend==expected,'Derive depuis les sources ou la publication precedente')
    else:
        previous=previous_proof(directory,evidence,manifest)
        if previous:require(sites==previous['receipt']['sitesAfter'] and backend==previous['receipt']['after'], 'Derive depuis publication precedente')
        else:require(SITE not in sites,'Site permanent existe deja : examiner son recu avant toute publication')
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
        except urllib.error.HTTPError as error:
            with error:return error.code,b'',error.headers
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
    paths=['/api/multisport/directory','/api/multisport/admin/catalog']
    if manifest['schema'] in (3,4,5):paths.append('/api/multisport/admin/access/me')
    for path in paths:
        status,_,headers=fetch(path);require(status==401 and 'no-store' in headers.get('Cache-Control',''),'Refus HTTP non confirme : '+path)
        results.append({'path':path,'status':status})
    if manifest['schema'] in (4,5):
        probes=service.WORKFLOW_PROBES+(service.CLUB_SPACE_PROBES if manifest['schema']==5 else ())
        for method,path in probes:
            for request,expected in service.probe_requests(URL+path,method):
                try:
                    with opener.open(request,timeout=30):raise ValueError('Acces workflow sans autorisation accepte')
                except urllib.error.HTTPError as error:
                    with error:
                        require(error.code==expected and 'no-store' in error.headers.get('Cache-Control',''),'Refus workflow HTTP non confirme : '+path)
                        results.append({'path':path,'method':method,'status':error.code})
    return results


def finish(directory,candidate,google):
    plan=read(directory/'permanent-hosting-plan.json');progress=read(directory/'progress.json');observed=backend_state(directory,google)
    require(progress['stage']=='deployed' and progress['candidate']==candidate and observed==plan['before'],'Derive backend, Auth, invocation ou Rules apres Hosting')
    proof={'schema':1,'project':PROJECT,'site':SITE,'url':URL+ROUTE,'candidate':candidate,'packageSha256':package_hash(directory,candidate),
           'preview':read(directory/'evidence.json'),'before':plan['before'],'after':observed,'sitesBefore':plan['sitesBefore'],
           'sitesAfter':progress['sitesAfter'],'served':served_check(directory),'observedAtUtc':datetime.now(timezone.utc).isoformat(),'productionTouched':False}
    if read(directory/'evidence.json')['schema'] in (3,4,5):proof['hostingConfig']=hosting_config()
    if read(directory/'evidence.json')['schema'] in (4,5):
        _,packages,_,_=service.sources_chain_state(read(directory/'sources-chain.json'));proof['signupPolicy']=packages['admin']['signupPolicy']
    write(directory/'permanent-test-hosting-proof.json',proof);return proof


def main():
    mode, location, candidate, *extra = sys.argv[1:];directory=Path(location);context(candidate)
    if mode=='prepare':prepare(int(extra[0]),directory,candidate,service.load_cycle(),Path(extra[1]),int(extra[2]) if len(extra)>2 else 0)
    elif mode=='prepare-access':prepare_access(directory,candidate,service.load_cycle(),Path(extra[0]),int(extra[1]),int(extra[2]),extra[3],Path(extra[4]),Path(extra[5]),extra[6] if len(extra)>6 else 'access')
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
