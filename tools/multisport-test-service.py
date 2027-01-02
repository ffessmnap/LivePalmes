"""Closed, creation-only TEST service. No SQL or PROD requests."""
import hashlib
import importlib.util
import io
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
import zipfile
from datetime import datetime, timezone

ROOT = Path(__file__).resolve().parents[1]
CONTRACT_FILE = ROOT / 'tools/multisport-deployment/contract.json'
PROJECT, REGION, NAME = 'livepalmes-test', 'europe-west1', 'multisportReadTest'
PROJECT_NUMBER = '206080168534'
PREFIX = f'projects/{PROJECT}/locations/{REGION}/functions/'
API = 'https://cloudfunctions.googleapis.com/v2/'
TARGET = PREFIX + NAME
WORKFLOW = '.github/workflows/livepalmes-multisport-test-service.yml'
READER_UPDATE_WORKFLOW = '.github/workflows/livepalmes-multisport-reader-test-update.yml'
ADMIN_NAME = 'multisportAdminTest'
ADMIN_TARGET = PREFIX + ADMIN_NAME
ADMIN_WORKFLOW = '.github/workflows/livepalmes-multisport-admin-test-service.yml'
PERMANENT_ORIGIN = 'https://livepalmes-test-multisport.web.app'
SHA = re.compile(r'[a-f0-9]{64}')
COMMIT = re.compile(r'[a-f0-9]{40}')
FILES = {'index.cjs', 'package.json', 'package-lock.json'}
SECRET = 'LIVEPALMES_NAP_RECIPE_CONFIG'
PERMISSIONS = ['cloudfunctions.functions.create', 'cloudfunctions.functions.get', 'cloudfunctions.functions.list',
               'cloudfunctions.functions.sourceCodeGet', 'cloudfunctions.functions.sourceCodeSet',
               'cloudfunctions.operations.get', 'run.services.getIamPolicy', 'run.services.setIamPolicy']


def require(condition, message):
    if not condition:
        raise ValueError(message)


def canonical(value):
    return json.dumps(value, sort_keys=True, ensure_ascii=False, separators=(',', ':')).encode()


def sha(data):
    return hashlib.sha256(data).hexdigest()


def read(path):
    return json.loads(Path(path).read_bytes())


def write(path, value):
    Path(path).write_text(json.dumps(value, ensure_ascii=False, indent=2) + '\n', encoding='utf8')


def contract():
    c = read(CONTRACT_FILE)
    require(c == {'schema': 1, 'project': PROJECT, 'region': REGION, 'service': NAME,
                   'codebase': 'multisport-test', 'runtime': 'nodejs22', 'existingFunctions': 123,
                   'runtimeReference': 'manageNapHistoryIdentity', 'runtimeAccount': '206080168534-compute@developer.gserviceaccount.com',
                   'secret': SECRET, 'secretVersion': '1',
                   'recipeTargetDigest': '392985859bb844d70ee0a6ab71efa20e515af2588c74fa3ea2beb8674af7f9f1',
                   'capability': 'admin.full', 'readOnly': True, 'methods': ['GET'],
                   'apiPaths': ['/api/multisport/directory', '/api/multisport/disciplines'],
                   'hostingRoute': '/multisport-test/'}, 'Contrat TEST modifie ou elargi')
    return c


def archive_files(data):
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        infos = archive.infolist()
        require(len(infos) == len(FILES) and {i.filename for i in infos} == FILES
                and sum(i.file_size for i in infos) < 10 * 1024**2
                and all(not i.is_dir() for i in infos), 'Archive de service hors contrat')
        return {name: sha(archive.read(name)) for name in sorted(FILES)}


def pack(package, output, candidate):
    require(COMMIT.fullmatch(candidate), 'Commit exact requis')
    require({p.name for p in package.iterdir()} == FILES and all(
        p.is_file() and not p.is_symlink() for p in package.iterdir()), 'Paquet de service hors contrat')
    package_info, lock = read(package / 'package.json'), read(package / 'package-lock.json')
    expected_deps = {'firebase-admin': '14.5.1', 'firebase-functions': '7.3.2', 'mysql2': '3.15.3'}
    require(package_info.get('main') == 'index.cjs' and package_info.get('engines') == {'node': '22'}
            and package_info.get('dependencies') == expected_deps and not package_info.get('scripts')
            and not package_info.get('workspaces') and lock['packages']['']['dependencies'] == expected_deps,
            'Dependances du service hors verrouillage')
    output.mkdir(parents=True, exist_ok=False)
    archive_path = output / 'service.zip'
    with zipfile.ZipFile(archive_path, 'w', compression=zipfile.ZIP_DEFLATED) as archive:
        for name in sorted(FILES):
            item = zipfile.ZipInfo(name, (1980, 1, 1, 0, 0, 0))
            item.compress_type = zipfile.ZIP_DEFLATED
            archive.writestr(item, (package / name).read_bytes())
    archive = archive_path.read_bytes()
    manifest = {'schema': 1, 'candidate': candidate, 'project': PROJECT, 'service': NAME,
                'contractSha256': sha(canonical(contract())), 'sourceSha256': sha(archive),
                'files': archive_files(archive)}
    write(output / 'source-manifest.json', manifest)
    return manifest


def check_package(directory, candidate=None):
    m = read(directory / 'source-manifest.json')
    require(set(m) == {'schema', 'candidate', 'project', 'service', 'contractSha256', 'sourceSha256', 'files'}
            and m['schema'] == 1 and m['project'] == PROJECT and m['service'] == NAME
            and COMMIT.fullmatch(m['candidate']) and (candidate is None or m['candidate'] == candidate)
            and m['contractSha256'] == sha(canonical(contract())), 'Manifeste hors contrat ou candidat')
    data = (directory / 'service.zip').read_bytes()
    require(sha(data) == m['sourceSha256'] and archive_files(data) == m['files'], 'Archive de service alteree')
    return m, data


def identity(row):
    return {'name': row['name'], 'state': row['state'], 'revision': row['serviceConfig']['revision'],
            'updateTime': row['updateTime'], 'commit': row.get('labels', {}).get('livepalmes-commit')}


def function_record(row):
    trigger = row.get('eventTrigger') or {}
    if 'eventFilters' in trigger:
        # The API can return the same conjunction of filters in a different order.
        filters = trigger['eventFilters']
        require(isinstance(filters, list), 'Filtres declencheur invalides')
        row = row | {'eventTrigger': trigger | {'eventFilters': sorted(filters, key=canonical)}}
    return identity(row) | {'configurationSha256': sha(canonical(row))}


def verify_transition(before, after):
    require(set(before) == set(after) == {'functions', 'hosting', 'rules'}, 'Snapshot invalide')
    prior = {r['name']: r for r in before['functions']}
    current = {r['name']: r for r in after['functions']}
    require(len(prior) == len(before['functions']) == contract()['existingFunctions']
            and len(current) == len(after['functions']) == len(prior) + 1 and TARGET not in prior
            and set(current) == set(prior) | {TARGET}, 'Inventaire apres creation inattendu')
    require(all(current[n] == row for n, row in prior.items()) and after['hosting'] == before['hosting']
            and after['rules'] == before['rules'], 'Derive NAP, Hosting commun ou Rules')
    return current[TARGET]


def receipt_target(receipt, info):
    target = verify_transition(receipt['before'], receipt['after'])
    require(receipt.get('schema') == 1 and receipt['project'] == PROJECT and receipt['service'] == NAME
            and receipt['candidate'] == info['head_sha'] and receipt['run'] == info['id']
            and receipt['contractSha256'] == sha(canonical(contract())) and SHA.fullmatch(receipt['sourceSha256'])
            and receipt['target'] == target and target['commit'] == receipt['candidate'] and target['state'] == 'ACTIVE'
            and receipt['noSessionStatus'] == 401 and receipt['readOnly'] is True and receipt['productionTouched'] is False
            and receipt['invocation'] == {'role': 'roles/run.invoker', 'members': ['allUsers']}
            and set(receipt['archive']['files']) == FILES and all(SHA.fullmatch(v) for v in receipt['archive']['files'].values()),
            'Recu Multisport TEST invalide')
    return {k: target[k] for k in ('name', 'state', 'revision', 'updateTime', 'commit')}


def authenticate_receipt(run_id, destination, cycle):
    info = cycle.artifact(run_id, 'multisport-test-service-proof', destination, WORKFLOW)
    receipt = read(destination / 'multisport-test-service-proof.json')
    return receipt, receipt_target(receipt, info)


def reader_update_target(receipt, info, prior):
    require(receipt.get('schema') == 1 and receipt['operation'] == 'reader-sources-labels'
            and receipt['project'] == PROJECT and receipt['service'] == NAME and receipt['run'] == info['id']
            and receipt['candidate'] == info['head_sha'] and receipt['originalInstallRun'] == prior['run']
            and receipt['before'] == prior['after'] and receipt['previousTarget'] == prior['target']
            and receipt['contractSha256'] == sha(canonical(contract())) and SHA.fullmatch(receipt['sourceSha256'])
            and receipt['beforeArchive']['generation'] == prior['archive']['generation']
            and receipt['beforeArchive']['files'] == prior['archive']['files']
            and SHA.fullmatch(receipt['beforeArchive']['archiveSha256'])
            and set(receipt['archive']['files']) == FILES and all(SHA.fullmatch(v) for v in receipt['archive']['files'].values())
            and SHA.fullmatch(receipt['archive']['archiveSha256']) and SHA.fullmatch(receipt['configurationSha256'])
            and SHA.fullmatch(receipt['invocationSha256']) and receipt['noSessionStatus'] == 401
            and receipt['readOnly'] is True and receipt['productionTouched'] is False, 'Recu reprise lecteur TEST invalide')
    old = {r['name']: r for r in receipt['before']['functions']}
    new = {r['name']: r for r in receipt['after']['functions']}
    require(len(old) == len(receipt['before']['functions']) == len(new) == len(receipt['after']['functions']) == contract()['existingFunctions'] + 1
            and set(old) == set(new) and all(new[n] == row for n, row in old.items() if n != TARGET)
            and receipt['after']['hosting'] == receipt['before']['hosting'] and receipt['after']['rules'] == receipt['before']['rules']
            and new[TARGET] == receipt['target'] and new[TARGET]['state'] == 'ACTIVE' and new[TARGET]['commit'] == receipt['candidate']
            and new[TARGET]['revision'] != old[TARGET]['revision'] and new[TARGET]['updateTime'] != old[TARGET]['updateTime'],
            'Reprise lecteur ou fonctions NAP hors contrat')
    return {k: new[TARGET][k] for k in ('name', 'state', 'revision', 'updateTime', 'commit')}


def authenticate_reader_update(run_id, destination, cycle):
    info = cycle.artifact(run_id, 'multisport-test-reader-update-proof', destination, READER_UPDATE_WORKFLOW)
    receipt = read(destination / 'multisport-test-reader-update-proof.json')
    prior, _ = authenticate_receipt(receipt['originalInstallRun'], destination / 'original-install', cycle)
    return receipt, reader_update_target(receipt, info, prior)


def admin_contract():
    return {'schema':1,'project':PROJECT,'service':ADMIN_NAME,'region':REGION,'codebase':'multisport-test-admin',
            'origin':PERMANENT_ORIGIN,'runtime':contract()['runtime'],'runtimeAccount':contract()['runtimeAccount'],
            'secret':SECRET,'secretVersion':contract()['secretVersion'],'recipeTargetDigest':contract()['recipeTargetDigest'],
            'migration':'004-r13-discipline-admin','role':'admin.full','route':'/api/multisport/admin/**','productionTouched':False}


def admin_target(receipt, info, reader):
    require(receipt.get('schema')==1 and receipt['project']==PROJECT and receipt['service']==ADMIN_NAME
            and receipt['candidate']==info['head_sha'] and receipt['run']==info['id'] and receipt['readerUpdateRun']==reader['run']
            and receipt['readerCandidate']==reader['candidate'] and receipt['before']==reader['after']
            and receipt['contractSha256']==sha(canonical(admin_contract())) and SHA.fullmatch(receipt['sourceSha256'])
            and SHA.fullmatch(receipt['migrationSha256']) and set(receipt['archive']['files'])==FILES
            and all(SHA.fullmatch(v) for v in receipt['archive']['files'].values()) and SHA.fullmatch(receipt['archive']['archiveSha256'])
            and receipt['invocation']=={'role':'roles/run.invoker','members':['allUsers']} and receipt['refusals']==[401,401,403]
            and receipt['productionTouched'] is False and receipt['dataMutationByWorkflow'] is False, 'Recu administration TEST invalide')
    old={r['name']:r for r in receipt['before']['functions']};new={r['name']:r for r in receipt['after']['functions']}
    require(len(old)==len(receipt['before']['functions'])==contract()['existingFunctions']+1
            and len(new)==len(receipt['after']['functions'])==len(old)+1 and set(new)==set(old)|{ADMIN_TARGET}
            and all(new[n]==row for n,row in old.items()) and receipt['after']['hosting']==receipt['before']['hosting']
            and receipt['after']['rules']==receipt['before']['rules'] and new[ADMIN_TARGET]==receipt['target']
            and new[ADMIN_TARGET]['state']=='ACTIVE' and new[ADMIN_TARGET]['commit']==receipt['candidate'], 'Creation admin ou conservation NAP hors contrat')
    return {k:new[ADMIN_TARGET][k] for k in ('name','state','revision','updateTime','commit')}


def authenticate_admin_receipt(run_id,destination,cycle):
    info=cycle.artifact(run_id,'multisport-test-admin-service-proof',destination,ADMIN_WORKFLOW)
    receipt=read(destination/'multisport-test-admin-service-proof.json')
    reader,_=authenticate_reader_update(receipt['readerUpdateRun'],destination/'reader-update',cycle)
    return receipt,admin_target(receipt,info,reader),reader


def added_service(expected, observed):
    # No generic exception for unknown TEST drift or for changes in NAP.
    if expected.get('hosting') != observed.get('hosting'):
        return None
    old = {r['name']: r for r in expected['functions']}
    new = {r['name']: r for r in observed['functions']}
    if len(old) != len(expected['functions']) or len(new) != len(observed['functions']):
        return None
    if TARGET in old or set(new) != set(old) | {TARGET} or any(new[n] != row for n, row in old.items()):
        return None
    return new[TARGET]


def find_receipt(candidate, workflow, artifact_name, cycle):
    repo=os.environ['GITHUB_REPOSITORY'];require(repo=='ffessmnap/LivePalmes','Depot interdit')
    require(COMMIT.fullmatch(candidate or ''),'Origine du service Multisport absente')
    runs=cycle.gh(f'repos/{repo}/actions/workflows/{Path(workflow).name}/runs?branch=main&head_sha={candidate}&per_page=30')['workflow_runs']
    found=[]
    for run in runs:
        if run.get('conclusion')!='success' or run.get('head_sha')!=candidate or run.get('run_attempt')!=1:
            continue
        artifacts=cycle.gh(f'repos/{repo}/actions/runs/{run["id"]}/artifacts?per_page=100')['artifacts']
        if any(a['name']==artifact_name and not a['expired'] for a in artifacts):found.append(run['id'])
    require(len(found)<=1,'Recu Multisport ambigu')
    return found[0] if found else None


def snapshot_identity(state):
    return {'hosting':state['hosting'],'functions':sorted([{k:r[k] for k in ('name','state','revision','updateTime','commit')}
            for r in state['functions']],key=lambda r:r['name'])}



# Sources-only transitions after the authenticated installation of both TEST services.
SOURCES_WORKFLOW = '.github/workflows/livepalmes-multisport-test-sources-update.yml'
SOURCES_ROOT_RUN = 53275709899
SOURCES_ROOT_HOSTING = 53278992233
SOURCE_NAMES = {'reader': NAME, 'admin': ADMIN_NAME}
# 006 adds a separate, authenticated workflow surface and a voluntary signup UI.
WORKFLOWS_MIGRATION = '006-r15-access-workflows'
WORKFLOWS_SQL = ROOT/'tools/multisport/migrations'/f'{WORKFLOWS_MIGRATION}.up.sql'
SIGNUP_CONFIG = ('https://identitytoolkit.googleapis.com/admin/v2/projects/livepalmes-test/config'
                 '?fields=name,authorizedDomains,signIn(email(enabled,passwordRequired)),client(permissions(disabledUserSignup,disabledUserDeletion))')
WORKFLOW_PROBES = (
    ('GET','/api/multisport/admin/workflows/context'),
    ('GET','/api/multisport/admin/workflows/options'),
    ('GET','/api/multisport/admin/workflows/roster'),
    ('GET','/api/multisport/admin/workflows/clubs'),
    ('GET','/api/multisport/admin/workflows/cases?view=mine'),
    ('POST','/api/multisport/admin/workflows/requests'),
    ('POST','/api/multisport/admin/workflows/invitations'),
    ('POST','/api/multisport/admin/workflows/invitations/accept'),
    ('POST','/api/multisport/admin/workflows/requests/00000000-0000-4000-8000-000000000001/decision'),
    ('POST','/api/multisport/admin/workflows/invitations/00000000-0000-4000-8000-000000000001/revoke'),
)


CLUB_SPACE_RELEASE = 'club-space'
CLUB_SPACE_PROBES = (
    ('GET','/api/multisport/admin/club-space'),
    ('GET','/api/multisport/admin/club-space/1'),
    ('POST','/api/multisport/admin/club-space/1'),
    ('GET','/api/multisport/admin/club-space/1/responsibles'),
    ('GET','/api/multisport/admin/club-space/1/invitations'),
    ('GET','/api/multisport/admin/club-territories/1'),
    ('POST','/api/multisport/admin/club-territories/1'),
)
PEOPLE_MIGRATION = '007-r16-people'
PEOPLE_READY_RELEASE = 'people-ready'
SOURCE_RELEASE_RANK = {'access':0, 'workflows':1, CLUB_SPACE_RELEASE:2, PEOPLE_READY_RELEASE:3}


def source_release_kind():
    known={'001-r10','002-r11-preview','003-r12-preview','004-r13-discipline-admin','005-r15-access-admin',WORKFLOWS_MIGRATION,PEOPLE_MIGRATION}
    found={p.name.removesuffix('.up.sql') for p in (ROOT/'tools/multisport/migrations').glob('*.up.sql')}
    require(found<=known,'Migration sans parcours de publication TEST qualifie')
    club_space=ROOT/'tools/multisport/apps/server/club-space.mjs'
    club_territories=ROOT/'tools/multisport/apps/server/club-territory-admin.mjs'
    if PEOPLE_MIGRATION in found:
        require(WORKFLOWS_SQL.is_file() and club_space.is_file() and club_territories.is_file()
                and (ROOT/'tools/multisport/apps/server/people.mjs').is_file(),
                'Preparation personnes incomplete')
        return PEOPLE_READY_RELEASE
    if club_space.is_file() or club_territories.is_file():
        require(WORKFLOWS_SQL.is_file() and club_space.is_file() and club_territories.is_file(),
                'Livraison espace club et territoire incomplete')
        return CLUB_SPACE_RELEASE
    return 'workflows' if WORKFLOWS_SQL.is_file() else 'access'


def source_probe_paths(kind,release_kind='access'):
    require(kind in SOURCE_NAMES and release_kind in SOURCE_RELEASE_RANK,'Profil sources inconnu')
    if kind=='reader':return [('GET','/api/multisport/directory')]
    result=[('GET','/api/multisport/admin/catalog'),('GET','/api/multisport/admin/access/me')]
    if release_kind!='access':result.extend(WORKFLOW_PROBES)
    if release_kind in (CLUB_SPACE_RELEASE,PEOPLE_READY_RELEASE):result.extend(CLUB_SPACE_PROBES)
    return result




def probe_requests(url,method):
    require(method in ('GET','POST'),'Methode probe interdite')
    headers={'Origin':PERMANENT_ORIGIN,'Content-Type':'application/json'} if method=='POST' else {}
    data=b'{}' if method=='POST' else None
    for extra,expected in (({},401),({'Authorization':'Bearer invalid-token'},401),({'Origin':'https://example.invalid'},403)):
        yield urllib.request.Request(url,data=data,method=method,headers=headers|extra),expected


def signup_policy(config):
    require(config.get('name') in (f'projects/{PROJECT}/config',f'projects/{PROJECT_NUMBER}/config'),'Configuration inscription hors TEST')
    email=config.get('signIn',{}).get('email',{});permissions=config.get('client',{}).get('permissions',{})
    domains=config.get('authorizedDomains',[]);require(isinstance(domains,list) and all(isinstance(d,str) for d in domains),'Domaines Auth TEST invalides')
    policy={'emailEnabled':email.get('enabled',False),'passwordRequired':email.get('passwordRequired',False),
            'disabledUserSignup':permissions.get('disabledUserSignup',False),'disabledUserDeletion':permissions.get('disabledUserDeletion',False),
            'dedicatedDomainAuthorized':'livepalmes-test-multisport.web.app' in domains,
            'defaultAuthDomainAuthorized':'livepalmes-test.firebaseapp.com' in domains}
    require(all(type(v) is bool for v in policy.values()) and policy['emailEnabled'] and not policy['disabledUserSignup'],'Inscription volontaire TEST indisponible ; aucun changement Auth autorise')
    return policy


def check_signup_policy(policy):
    require(set(policy)=={'emailEnabled','passwordRequired','disabledUserSignup','disabledUserDeletion','dedicatedDomainAuthorized','defaultAuthDomainAuthorized'}
            and all(type(v) is bool for v in policy.values()) and policy['emailEnabled'] and not policy['disabledUserSignup'], 'Recu politique inscription TEST invalide')


def sources_artifact(kind):
    require(kind in SOURCE_NAMES, 'Cible Multisport inconnue')
    return 'multisport-test-' + kind + '-sources-proof'


def sources_contract(kind,release_kind='access'):
    require(kind in SOURCE_NAMES and release_kind in SOURCE_RELEASE_RANK, 'Cible Multisport inconnue')
    value={'schema': 1, 'operation': 'sources-labels', 'project': PROJECT, 'service': SOURCE_NAMES[kind],
           'region': REGION, 'runtime': contract()['runtime'], 'runtimeAccount': contract()['runtimeAccount'],
           'secret': SECRET, 'secretVersion': contract()['secretVersion'], 'recipeTargetDigest': contract()['recipeTargetDigest'],
           'inventoryCount': contract()['existingFunctions'] + 2, 'rootRun': SOURCES_ROOT_RUN,
           'updateMask': 'build_config.source,labels', 'productionTouched': False}
    if release_kind!='access':
        value.update({'releaseKind':release_kind,'migration':WORKFLOWS_MIGRATION,'probes':source_probe_paths(kind,release_kind),'signupPolicyReadOnly':True})
    if release_kind==PEOPLE_READY_RELEASE:
        value.update({'migration':PEOPLE_MIGRATION,'peopleEndpointsEnabled':False,'ddlExecutedByWorkflow':False})
    return value


def check_source_archive(archive):
    require(set(archive) == {'generation', 'files', 'archiveSha256'} and str(archive['generation']).isdigit()
            and set(archive['files']) == FILES and all(SHA.fullmatch(v) for v in archive['files'].values())
            and SHA.fullmatch(archive['archiveSha256']), 'Preuve archive Multisport invalide')


def target_record(state, kind):
    return next(row for row in state['backend']['functions'] if row['name'] == PREFIX + SOURCE_NAMES[kind])


def sources_root(chain):
    original, reader, admin, hosting = (chain[k] for k in ('original', 'reader', 'admin', 'hosting'))
    receipt_target(original, {'id': original['run'], 'head_sha': original['candidate']})
    reader_update_target(reader, {'id': reader['run'], 'head_sha': reader['candidate']}, original)
    admin_target(admin, {'id': SOURCES_ROOT_RUN, 'head_sha': admin['candidate']}, reader)
    require(hosting['schema'] == 1 and hosting['project'] == PROJECT and hosting['site'] == 'livepalmes-test-multisport'
            and hosting['productionTouched'] is False and hosting['before'] == hosting['after']
            and hosting['after']['backend'] == admin['after'] and SHA.fullmatch(hosting['after']['authSha256'])
            and set(hosting['after']['invocationSha256']) == set(SOURCE_NAMES.values())
            and all(SHA.fullmatch(v) for v in hosting['after']['invocationSha256'].values()), 'Reference Hosting TEST incompatible')
    return hosting['after']


def verify_sources_transition(receipt, previous_state, previous_run, previous_kind, previous_archive):
    kind = receipt['kind']; name = SOURCE_NAMES.get(kind);release_kind=receipt.get('releaseKind','access')
    prior = target_record(previous_state, kind)
    require(receipt['schema'] == 1 and receipt['operation'] == 'sources-labels' and receipt['project'] == PROJECT
            and name and receipt['service'] == name and type(receipt['run']) is int and receipt['run'] > 0
            and COMMIT.fullmatch(receipt['candidate']) and receipt['previousRun'] == previous_run
            and receipt['previousKind'] == previous_kind and receipt['before'] == previous_state
            and receipt['previousTarget'] == prior and receipt['beforeArchive'] == previous_archive
            and receipt['contractSha256'] == sha(canonical(sources_contract(kind,release_kind)))
            and SHA.fullmatch(receipt['sourceSha256']) and SHA.fullmatch(receipt['configurationSha256'])
            and receipt['productionTouched'] is False and receipt['dataMutationByWorkflow'] is False
            and receipt['refusals'] == [401,401,403]*len(source_probe_paths(kind,release_kind)), 'Recu sources TEST invalide')
    if release_kind!='access':check_signup_policy(receipt['signupPolicy'])
    else:require('signupPolicy' not in receipt,'Temoin inscription hors livraison')
    check_source_archive(receipt['beforeArchive']);check_source_archive(receipt['archive'])
    require(receipt['archive']['files'] != previous_archive['files'] and receipt['archive']['generation'] != previous_archive['generation'], 'Source ou generation non modifiee')
    after = receipt['after']; old = previous_state['backend']; new = after['backend']
    old_rows = {r['name']: r for r in old['functions']}; new_rows = {r['name']: r for r in new['functions']}
    target = target_record(after, kind)
    count = contract()['existingFunctions'] + 2
    require(len(old_rows) == len(old['functions']) == len(new_rows) == len(new['functions']) == count
            and set(old_rows) == set(new_rows) and all(new_rows[n] == row for n,row in old_rows.items() if n != target['name'])
            and after['authSha256'] == previous_state['authSha256'] and after['invocationSha256'] == previous_state['invocationSha256']
            and old['rules'] == new['rules'] and old['hosting'] == new['hosting']
            and receipt['target'] == target and target['state'] == 'ACTIVE' and target['commit'] == receipt['candidate']
            and target['revision'] != prior['revision'] and target['updateTime'] != prior['updateTime'], 'Derive ou revision Multisport hors contrat')
    return after


def sources_chain_state(chain):
    state = sources_root(chain)
    packages = {'reader': chain['reader'], 'admin': chain['admin']}
    previous_run, previous_kind = SOURCES_ROOT_RUN, 'root'
    seen = {previous_run};policy=None;rank=0
    for receipt in chain['steps']:
        require(receipt['run'] not in seen and receipt['kind'] in packages, 'Chaine sources cyclique ou inconnue')
        kind = receipt['kind']
        state = verify_sources_transition(receipt, state, previous_run, previous_kind, packages[kind]['archive'])
        release=receipt.get('releaseKind','access')
        next_rank=SOURCE_RELEASE_RANK[release]
        require(next_rank>=rank,'Retour a une revision de contrat anterieure interdit')
        if release!='access':
            require(policy is None or policy==receipt['signupPolicy'],'Politique inscription a derive entre mises a jour');policy=receipt['signupPolicy']
        rank=next_rank
        seen.add(receipt['run']);packages[kind] = receipt
        previous_run, previous_kind = receipt['run'], kind
    return state, packages, previous_run, previous_kind


def authenticate_sources_chain(run, kind, destination, cycle):
    require(kind in ('root', *SOURCE_NAMES) and type(run) is int and run > 0, 'Reference sources invalide')
    destination = Path(destination);destination.mkdir(parents=True, exist_ok=True)
    steps = [];seen = set()
    while kind != 'root':
        require(run not in seen and len(seen) < 100 and kind in SOURCE_NAMES, 'Chaine sources invalide')
        seen.add(run);name = sources_artifact(kind);folder = destination / str(run)
        info = cycle.artifact(run, name, folder, SOURCES_WORKFLOW)
        receipt = read(folder / 'sources-proof.json')
        require(receipt['run'] == info['id'] == run and receipt['candidate'] == info['head_sha'] and receipt['kind'] == kind, 'Recu hors run ou cible')
        steps.append(receipt);run,kind = receipt['previousRun'],receipt['previousKind']
    require(run == SOURCES_ROOT_RUN, 'Ancrage sources TEST interdit')
    root = destination / 'root';admin,_,reader = authenticate_admin_receipt(run, root, cycle)
    original = read(root/'reader-update/original-install/multisport-test-service-proof.json')
    hosting_info=cycle.artifact(SOURCES_ROOT_HOSTING, 'multisport-permanent-hosting-proof', root/'hosting', '.github/workflows/livepalmes-multisport-test-hosting.yml')
    hosting = read(root/'hosting/permanent-test-hosting-proof.json')
    require(hosting['candidate']==hosting_info['head_sha'],'Preuve Hosting hors candidat')
    chain = {'admin':admin,'reader':reader,'original':original,'hosting':hosting,'steps':list(reversed(steps))}
    sources_chain_state(chain)
    return chain


def reconcile_sources_snapshot(expected, observed, destination, cycle):
    new = {r['name']: r for r in observed['functions']}
    for kind,name in SOURCE_NAMES.items():
        row = new.get(PREFIX + name)
        if not row:
            continue
        run = find_receipt(row.get('commit'), SOURCES_WORKFLOW, sources_artifact(kind), cycle)
        if run is None:
            continue
        chain = authenticate_sources_chain(run,kind,destination/kind,cycle)
        state,_,_,_ = sources_chain_state(chain)
        if snapshot_identity(state['backend']) != observed:
            continue
        prior = [chain['original']['before'],chain['original']['after'],chain['reader']['after'],chain['admin']['after']]
        prior += [r['after']['backend'] for r in chain['steps']]
        require(any(snapshot_identity(s) == expected for s in prior), 'Reference TEST non atteste dans la chaine sources')
        last=chain['steps'][-1]
        return {'run':run,'candidate':last['candidate'],'target':row,'sourceSha256':last['sourceSha256'],'sourceRuns':[r['run'] for r in chain['steps']]}
    return None


def reconcile_test_snapshot(expected, observed, destination, cycle):
    if expected.get('hosting')!=observed.get('hosting'):return None
    old={r['name']:r for r in expected['functions']};new={r['name']:r for r in observed['functions']}
    if len(old)!=len(expected['functions']) or len(new)!=len(observed['functions']):return None
    known={TARGET,ADMIN_TARGET}
    if {n:r for n,r in old.items() if n not in known}!={n:r for n,r in new.items() if n not in known}:return None
    # Admin creation can accompany the already attested source update, but only through the two receipts.
    if ADMIN_TARGET in new and ADMIN_TARGET not in old:
        run=find_receipt(new[ADMIN_TARGET].get('commit'),ADMIN_WORKFLOW,'multisport-test-admin-service-proof',cycle)
        if run is not None:
            receipt,proven,reader=authenticate_admin_receipt(run,destination,cycle)
            if snapshot_identity(receipt['after'])==observed:
                require(proven==new[ADMIN_TARGET], 'Inventaire admin TEST non atteste')
                prior=snapshot_identity(reader['before'])['functions'];previous=next(r for r in prior if r['name']==TARGET)
                require(old.get(TARGET) in (None,previous,new[TARGET]),'Ancienne revision lecteur non atteste')
                return {'run':run,'candidate':receipt['candidate'],'target':proven,'sourceSha256':receipt['sourceSha256'],'readerUpdateRun':reader['run']}
    if ADMIN_TARGET in new or ADMIN_TARGET in old:
        return reconcile_sources_snapshot(expected,observed,destination,cycle)
    target=new.get(TARGET)
    if not target or target==old.get(TARGET):return None
    install=find_receipt(target.get('commit'),WORKFLOW,'multisport-test-service-proof',cycle)
    update=find_receipt(target.get('commit'),READER_UPDATE_WORKFLOW,'multisport-test-reader-update-proof',cycle)
    require((install is not None)!=(update is not None),'Recu authentique du lecteur Multisport absent ou ambigu')
    if install is not None:
        require(TARGET not in old,'Installation ne prouve pas une modification du lecteur existant')
        receipt,proven=authenticate_receipt(install,destination,cycle);run=install
    else:
        receipt,proven=authenticate_reader_update(update,destination,cycle);run=update
        previous=snapshot_identity(receipt['before'])['functions'];previous_target=next(r for r in previous if r['name']==TARGET)
        require(old.get(TARGET) in (None,previous_target),'Revision precedente du lecteur non attestee')
    require(proven==target and snapshot_identity(receipt['after'])==observed,'Revision Multisport TEST non attestee')
    return {'run':run,'candidate':receipt['candidate'],'target':proven,'sourceSha256':receipt['sourceSha256']}


def preview_backend(request, package, destination, cycle):
    require(set(request) == {'schema', 'backendRun'} and request['schema'] == 1
            and type(request['backendRun']) is int and request['backendRun'] > 0, 'Recu backend TEST explicit requis')
    manifest, _ = check_package(package)
    receipt, target = authenticate_receipt(request['backendRun'], destination, cycle)
    require(receipt['sourceSha256'] == manifest['sourceSha256'], 'Source du serveur PR differente de la source TEST attestee')
    proof = {'schema': 1, 'project': PROJECT, 'service': NAME, 'candidate': manifest['candidate'],
             'backendRun': receipt['run'], 'backendCandidate': receipt['candidate'], 'target': target,
             'sourceSha256': receipt['sourceSha256'], 'contractSha256': receipt['contractSha256']}
    write(destination / 'preview-backend.json', proof)
    return proof


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def allowed_api(url, method):
    u = urllib.parse.urlsplit(url)
    if u.scheme != 'https' or u.username or u.password or u.port not in (None, 443):
        return False
    p = urllib.parse.unquote(u.path)
    if u.hostname == 'cloudfunctions.googleapis.com':
        if method == 'GET':
            return p in {f'/v2/projects/{PROJECT}/locations/-/functions', '/v2/' + TARGET} or bool(re.fullmatch(
                rf'/v2/projects/(?:{PROJECT}|{PROJECT_NUMBER})/locations/{REGION}/operations/[A-Za-z0-9_-]+', p))
        return method == 'POST' and p in {'/v2/' + PREFIX.rstrip('/') + ':generateUploadUrl',
                                           '/v2/' + PREFIX.rstrip('/'), '/v2/' + TARGET + ':generateDownloadUrl'} and (
            p != '/v2/' + PREFIX.rstrip('/') or urllib.parse.parse_qs(u.query) == {'functionId': [NAME]})
    if u.hostname == 'firebasehosting.googleapis.com':
        return method == 'GET' and p == f'/v1beta1/sites/{PROJECT}/releases'
    if u.hostname == 'firebaserules.googleapis.com':
        return method == 'GET' and p in {f'/v1/projects/{PROJECT}/releases/cloud.firestore',
                                         f'/v1/projects/{PROJECT}/releases/firebase.storage/{PROJECT}.firebasestorage.app'}
    if u.hostname == 'cloudresourcemanager.googleapis.com':
        return method == 'POST' and p == f'/v1/projects/{PROJECT}:testIamPermissions'
    if u.hostname == 'iam.googleapis.com':
        return method == 'POST' and bool(re.fullmatch(rf'/v1/projects/{PROJECT}/serviceAccounts/[^/]+:testIamPermissions', p))
    if u.hostname == 'secretmanager.googleapis.com':
        return method == 'GET' and p == f'/v1/projects/{PROJECT}/secrets/{SECRET}/versions/1'
    if u.hostname == 'run.googleapis.com':
        match = re.fullmatch(rf'/v2/projects/(?:{PROJECT}|{PROJECT_NUMBER})/locations/{REGION}/services/{NAME.lower()}:(getIamPolicy|setIamPolicy)', p)
        return bool(match) and method == ('GET' if match[1] == 'getIamPolicy' else 'POST')
    return False


class Google:
    def __init__(self):
        credentials = read(os.environ['GOOGLE_APPLICATION_CREDENTIALS'])
        require(credentials.get('project_id') == PROJECT, 'Identite de deploiement hors TEST')
        self.token = subprocess.check_output(['gcloud', 'auth', 'application-default', 'print-access-token'],
                                             text=True, stderr=subprocess.DEVNULL).strip()
        self.opener = urllib.request.build_opener(NoRedirect())

    def request(self, url, method='GET', body=None):
        require(allowed_api(url, method), 'API hors contrat TEST')
        data = canonical(body) if body is not None else None
        request = urllib.request.Request(url, data=data, method=method,
            headers={'Authorization': 'Bearer ' + self.token, 'Content-Type': 'application/json'})
        try:
            with self.opener.open(request, timeout=60) as response:
                return json.load(response)
        except urllib.error.HTTPError as error:
            raise ValueError('API TEST HTTP ' + str(error.code)) from None

    def inventory(self):
        rows, page = [], None
        for _ in range(10):
            url = API + f'projects/{PROJECT}/locations/-/functions?pageSize=100'
            if page:
                url += '&pageToken=' + urllib.parse.quote(page, safe='')
            value = self.request(url)
            require(not value.get('unreachable'), 'Inventaire incomplet')
            rows.extend(value.get('functions', []))
            page = value.get('nextPageToken')
            if not page:
                break
        require(not page and all(r['name'].startswith(f'projects/{PROJECT}/locations/') for r in rows), 'Inventaire incomplet ou hors projet')
        return rows

    def snapshot(self):
        rows = self.inventory()
        release = self.request(f'https://firebasehosting.googleapis.com/v1beta1/sites/{PROJECT}/releases?pageSize=1')['releases'][0]
        rules = {key: self.request(f'https://firebaserules.googleapis.com/v1/projects/{PROJECT}/releases/{suffix}')['rulesetName']
                 for key, suffix in [('firestore', 'cloud.firestore'), ('storage', f'firebase.storage/{PROJECT}.firebasestorage.app')]}
        state = {'functions': sorted([function_record(r) for r in rows], key=lambda r: r['name']),
                 'hosting': {'name': release['name'], 'version': release['version']['name'], 'message': release.get('message', '')},
                 'rules': rules}
        return rows, state

    def permissions(self, account):
        result = self.request(f'https://cloudresourcemanager.googleapis.com/v1/projects/{PROJECT}:testIamPermissions', 'POST', {'permissions': PERMISSIONS})
        require(set(PERMISSIONS) <= set(result.get('permissions', [])), 'Permissions de creation ou verification TEST manquantes')
        iam = self.request(f'https://iam.googleapis.com/v1/projects/{PROJECT}/serviceAccounts/{urllib.parse.quote(account, safe="@.")}:testIamPermissions', 'POST', {'permissions': ['iam.serviceAccounts.actAs']})
        require('iam.serviceAccounts.actAs' in iam.get('permissions', []), 'Identite execution TEST non utilisable')
        version = self.request(f'https://secretmanager.googleapis.com/v1/projects/{PROJECT}/secrets/{SECRET}/versions/1')
        require(version.get('state') == 'ENABLED', 'Recette v1 indisponible')

    def upload(self, data):
        upload = self.request(API + PREFIX.rstrip('/') + ':generateUploadUrl', 'POST', {})
        url = urllib.parse.urlsplit(upload['uploadUrl'])
        require(url.scheme == 'https' and url.hostname and (url.hostname == 'storage.googleapis.com' or url.hostname.endswith('.storage.googleapis.com')), 'Destination upload interdite')
        require('storageSource' in upload, 'Origine source absente')
        with self.opener.open(urllib.request.Request(upload['uploadUrl'], data=data, method='PUT', headers={'Content-Type': 'application/zip'}), timeout=120):
            pass
        return upload['storageSource']

    def wait(self, operation):
        for _ in range(180):
            if operation.get('done'):
                require('error' not in operation, 'Creation du service TEST en echec')
                return
            time.sleep(5)
            operation = self.request(API + operation['name'])
        raise ValueError('Operation TEST encore indeterminee ; examiner le service sans relancer')

    def attest_archive(self, row, expected):
        source = row['buildConfig']['source']['storageSource']
        require(source['bucket'] == f'gcf-v2-sources-{PROJECT_NUMBER}-{REGION}'
                and source['object'] == NAME + '/function-source.zip' and str(source.get('generation', '')).isdigit(),
                'Archive geree hors TEST ou generation absente')
        signed = self.request(API + TARGET + ':generateDownloadUrl', 'POST', {})['downloadUrl']
        url = urllib.parse.urlsplit(signed)
        require(url.scheme == 'https' and url.hostname == 'storage.googleapis.com'
                and urllib.parse.unquote(url.path).lstrip('/') == source['bucket'] + '/' + source['object'], 'Archive hors service')
        with self.opener.open(signed, timeout=60) as response:
            require(response.headers.get('x-goog-generation') == str(source['generation']), 'Generation archive differente')
            data = response.read(10 * 1024**2 + 1)
        require(len(data) <= 10 * 1024**2 and archive_files(data) == expected, 'Archive installee hors candidat')
        return {'generation': str(source['generation']), 'files': expected}

    def no_session(self):
        url = f'https://{REGION}-{PROJECT}.cloudfunctions.net/{NAME}/api/multisport/directory'
        try:
            with self.opener.open(url, timeout=30):
                raise ValueError('Requete sans session acceptee')
        except urllib.error.HTTPError as error:
            require(error.code == 401, 'Refus sans session non confirme')
        return 401


def donor(rows):
    found = {row['name']: row for row in rows}
    require(len(rows) == contract()['existingFunctions'] == len(found) and TARGET not in found
            and all(r['state'] == 'ACTIVE' for r in rows), 'Inventaire initial TEST different')
    reference = found[PREFIX + contract()['runtimeReference']]['serviceConfig']
    account = reference['serviceAccountEmail']
    require(any(b.get('secret') == SECRET and b.get('version') == '1' for b in reference['secretEnvironmentVariables'])
            and account == contract()['runtimeAccount'] == found[PREFIX + 'getCurrentAccessUser']['serviceConfig']['serviceAccountEmail'], 'Identite recette/Auth non equivalente')
    return account


def readiness(directory, candidate, google):
    manifest, _ = check_package(directory, candidate)
    rows, before = google.snapshot()
    account = donor(rows)
    google.permissions(account)
    plan = {'schema': 1, 'ready': True, 'project': PROJECT, 'candidate': candidate,
            'observedAtUtc': datetime.now(timezone.utc).isoformat(), 'manifest': manifest,
            'runtimeAccount': account, 'before': before}
    write(directory / 'plan.json', plan)
    return plan


def service_config(account):
    return {'serviceAccountEmail': account, 'secretEnvironmentVariables': [
            {'key': SECRET, 'projectId': PROJECT, 'secret': SECRET, 'version': '1'}],
            'environmentVariables': {'LP_MS_TEST_TARGET_DIGEST': contract()['recipeTargetDigest'],
                                     'LP_MS_TEST_RUNTIME_SA': account, 'GCLOUD_PROJECT': PROJECT,
                                     'FIREBASE_CONFIG': json.dumps({'projectId': PROJECT}, separators=(',', ':'))},
            'timeoutSeconds': 20, 'maxInstanceRequestConcurrency': 8, 'maxInstanceCount': 2,
            'availableMemory': '256Mi', 'availableCpu': '1', 'ingressSettings': 'ALLOW_ALL'}


def install(directory, candidate, google):
    m, data = check_package(directory, candidate)
    plan = read(directory / 'plan.json')
    require(plan.get('ready') is True and plan['project'] == PROJECT and plan['candidate'] == candidate
            and plan['manifest'] == m, 'Preflight hors candidat')
    age = (datetime.now(timezone.utc) - datetime.fromisoformat(plan['observedAtUtc'])).total_seconds()
    require(0 <= age <= 3600, 'Preflight perime')
    rows, before = google.snapshot()
    account = donor(rows)
    require(before == plan['before'] and account == plan['runtimeAccount'], 'Derive TEST avant installation')
    google.permissions(account)
    service = service_config(account)
    source = google.upload(data)
    build = {'runtime': 'nodejs22', 'entryPoint': NAME, 'source': {'storageSource': source}}
    labels = {'livepalmes-commit': candidate, 'firebase-functions-codebase': contract()['codebase'], 'multisport-test-only': 'true'}
    operation = google.request(API + PREFIX.rstrip('/') + '?functionId=' + NAME, 'POST', {
        'name': TARGET, 'environment': 'GEN_2', 'buildConfig': build, 'serviceConfig': service, 'labels': labels})
    write(directory / 'progress.json', {'candidate': candidate, 'service': TARGET, 'stage': 'create-requested'})
    google.wait(operation)
    row = google.request(API + TARGET)
    write(directory / 'progress.json', {'candidate': candidate, 'target': identity(row), 'stage': 'created-private'})
    actual = row['serviceConfig']
    require(row['name'] == TARGET and row['environment'] == 'GEN_2' and row['state'] == 'ACTIVE' and not row.get('eventTrigger')
            and all(row['labels'].get(k) == v for k, v in labels.items())
            and all(row['buildConfig'].get(k) == build[k] for k in ('runtime', 'entryPoint'))
            and all(actual.get(k) == v for k, v in service.items() if k not in ('secretEnvironmentVariables', 'environmentVariables'))
            and all(actual['environmentVariables'].get(k) == v for k, v in service['environmentVariables'].items())
            and len(actual['secretEnvironmentVariables']) == 1
            and all(actual['secretEnvironmentVariables'][0].get(k) == v for k, v in service['secretEnvironmentVariables'][0].items() if k != 'projectId')
            and actual['secretEnvironmentVariables'][0].get('projectId') in (PROJECT, PROJECT_NUMBER)
            and not actual.get('secretVolumes') and not actual.get('vpcConnector') and not actual.get('directVpcNetworkInterface'), 'Service cree hors contrat')
    archive = google.attest_archive(row, m['files'])
    _, private_after = google.snapshot()
    verify_transition(before, private_after)
    url = 'https://run.googleapis.com/v2/' + actual['service']
    policy = google.request(url + ':getIamPolicy')
    require(not policy.get('bindings') and policy.get('etag'), 'Politique initiale du service inattendue')
    binding = {'role': 'roles/run.invoker', 'members': ['allUsers']}
    google.request(url + ':setIamPolicy', 'POST', {'policy': {**policy, 'bindings': [binding]}, 'updateMask': 'bindings,etag'})
    require(google.request(url + ':getIamPolicy').get('bindings') == [binding], 'Invocation hors contrat')
    write(directory / 'progress.json', {'candidate': candidate, 'target': identity(row), 'stage': 'invocation-bound'})
    denied = google.no_session()
    _, after = google.snapshot()
    target = verify_transition(before, after)
    require(target == function_record(row), 'Revision du nouveau service modifiee en cours de verification')
    receipt = {'schema': 1, 'project': PROJECT, 'candidate': candidate, 'run': int(os.environ['GITHUB_RUN_ID']),
               'service': NAME, 'contractSha256': m['contractSha256'], 'sourceSha256': m['sourceSha256'],
               'archive': archive, 'before': before, 'after': after, 'target': target, 'noSessionStatus': denied,
               'invocation': binding, 'readOnly': True, 'productionTouched': False}
    write(directory / 'multisport-test-service-proof.json', receipt)
    return receipt


def verify_installed(directory, candidate, google):
    receipt = read(directory / 'multisport-test-service-proof.json')
    target = receipt_target(receipt, {'head_sha': candidate, 'id': receipt['run']})
    _, observed = google.snapshot()
    require(observed == receipt['after'], 'Derive TEST depuis installation')
    require(google.no_session() == 401, 'Refus sans session non confirme')
    proof = {'schema': 1, 'project': PROJECT, 'candidate': candidate, 'installationRun': receipt['run'],
             'observedAtUtc': datetime.now(timezone.utc).isoformat(), 'target': target, 'observed': observed,
             'noSessionStatus': 401, 'readOnly': True}
    write(directory / 'multisport-test-observation.json', proof)
    return proof


def workflow_context(candidate):
    require(os.environ.get('GITHUB_REPOSITORY') == 'ffessmnap/LivePalmes' and os.environ.get('GITHUB_REF') == 'refs/heads/main'
            and os.environ.get('GITHUB_WORKFLOW_REF') == 'ffessmnap/LivePalmes/' + WORKFLOW + '@refs/heads/main'
            and os.environ.get('GITHUB_RUN_ATTEMPT') == '1' and os.environ.get('GITHUB_SHA') == candidate
            and os.environ.get('CONFIRMATION') == 'livepalmes-test-multisport-read-only', 'Workflow ou confirmation hors contrat')


def load_cycle():
    spec = importlib.util.spec_from_file_location('release_cycle', ROOT / 'tools/release-cycle.py')
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def main():
    mode, *args = sys.argv[1:]
    if mode == 'pack':
        package, output, candidate = args
        print(json.dumps(pack(Path(package), Path(output), candidate)))
    elif mode == 'check':
        directory, candidate = args
        check_package(Path(directory), candidate)
    elif mode == 'preview-backend':
        request, package, destination = map(Path, args)
        print(json.dumps(preview_backend(read(request), package, destination, load_cycle())))
    elif mode == 'download-readiness':
        run, directory, candidate = args
        workflow_context(candidate)
        require(run.isdigit() and int(run) > 0, 'Run de preflight requis')
        info = load_cycle().artifact(run, 'multisport-test-readiness', directory, WORKFLOW)
        require(info['head_sha'] == candidate, 'Preflight hors main exact')
        check_package(Path(directory), candidate)
    elif mode == 'download-receipt':
        run, directory, candidate = args
        workflow_context(candidate)
        require(run.isdigit() and int(run) > 0, 'Run installation requis')
        receipt, _ = authenticate_receipt(run, Path(directory), load_cycle())
        require(receipt['candidate'] == candidate, 'Installation hors main exact')
    elif mode in ('readiness', 'install', 'verify'):
        directory, candidate = args
        workflow_context(candidate)
        require(os.environ.get('EXPECTED_MODE') == mode, 'Mode non confirme')
        if mode == 'install':
            require(os.environ.get('INVOCATION_CONFIRMED') == 'true', 'Invocation HTTPS du service non autorisee')
        else:
            require(os.environ.get('INVOCATION_CONFIRMED') == 'false', 'Lecture seule sans autorisation invocation')
        action = {'readiness': readiness, 'install': install, 'verify': verify_installed}[mode]
        result = action(Path(directory), candidate, Google())
        print(json.dumps({'project': PROJECT, 'service': NAME, 'candidate': candidate, 'mode': mode, 'success': bool(result)}))
    else:
        raise ValueError('Mode interdit')


if __name__ == '__main__':
    main()
