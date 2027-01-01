"""One-purpose TEST-only source and SQL secret-alias switch. No business-data calls."""
from concurrent.futures import ThreadPoolExecutor
import hashlib
import io
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import zipfile

ROOT = Path(__file__).resolve().parents[1]
PROJECT = 'livepalmes-test'
NUMBER = '206080168534'
PREFIX = f'projects/{PROJECT}/locations/europe-west1/functions/'
API = 'https://cloudfunctions.googleapis.com/v2/'
BUCKET = f'gcf-v2-sources-{NUMBER}-europe-west1'
OLD = 'LIVEPALMES_NAP_PASSWORD'
NEW = 'LIVEPALMES_NAP_RECIPE_CONFIG'
DEPLOYER = 'github-livepalmes-test-backend@livepalmes-test.iam.gserviceaccount.com'
WORKFLOW = 'ffessmnap/LivePalmes/.github/workflows/livepalmes-test-nap-recipe.yml@refs/heads/main'
MODULE = 'nap-connection.js'
COMPATIBILITY_MODULES = ('nap-competition-create.js', 'nap-course-addition.js', 'nap-open-water-reference-addition.js',
                         'nap-direct-store.js', 'nap-team-leader-state.js', 'nap-team-leader-create.js', 'nap-team-leader-change.js',
                         'nap-dtn-source-stamp.js', 'nap-import-write.js', 'nap-competition-documents.js',
                         'nap-competition-document-delete.js', 'nap-featured-documents.js', 'nap-import-deletion.js',
                         'nap-import-status-results.js', 'nap-dtn-season-service.js', 'nap-dtn-service-proof.js',
                         'nap-public-privacy.js', 'nap-open-water-reference-backup.js', 'nap-dtn-source.js',
                         'nap-club-qualification-evidence.js')
RECIPE_BASELINE = '8a4fcdf9e446abdb423fa5b92c214e801b7a2032'
MAX_ARCHIVE = 64 * 1024**2
# This exporter has a separately deployed application revision. Keep its
# existing application source rather than including a cache evolution in the
# connection-only deployment. The extra label records the exact SQL patch.
PRESERVED_ORIGINS = {'exportNapPublicPage': 'c952834f2500f292cae3ee0772c54b217c6f9396'}


def require(condition, message):
    if not condition:
        raise ValueError(message)


def digest(value):
    return hashlib.sha256(json.dumps(value, sort_keys=True, separators=(',', ':')).encode()).hexdigest()


def identity(row):
    return {'name': row['name'], 'revision': row['serviceConfig']['revision'], 'updateTime': row['updateTime'],
            'state': row['state'], 'commit': row.get('labels', {}).get('livepalmes-commit')}


def normalize(row):
    filters = row.get('eventTrigger', {}).get('eventFilters')
    if filters is not None:
        row['eventTrigger']['eventFilters'] = sorted(filters, key=lambda x: json.dumps(x, sort_keys=True))
    return row


def configuration(row):
    # Compare writable configuration, not generated service URLs/revisions.
    keys = {'timeoutSeconds', 'availableMemory', 'availableCpu', 'maxInstanceCount', 'minInstanceCount',
            'maxInstanceRequestConcurrency', 'ingressSettings', 'serviceAccountEmail', 'environmentVariables',
            'allTrafficOnLatestRevision', 'vpcConnector', 'vpcConnectorEgressSettings', 'secretEnvironmentVariables',
            'secretVolumes', 'securityLevel', 'binaryAuthorizationPolicy', 'directVpcNetworkInterface', 'directVpcEgress'}
    build = {'runtime', 'entryPoint', 'environmentVariables', 'workerPool', 'dockerRepository', 'serviceAccount'}
    config = {k: v for k, v in row['serviceConfig'].items() if k in keys}
    if 'secretEnvironmentVariables' in config:
        config['secretEnvironmentVariables'] = sorted(config['secretEnvironmentVariables'], key=lambda x: x['key'])
    return {'service': config, 'build': {k: v for k, v in row['buildConfig'].items() if k in build},
            'trigger': row.get('eventTrigger')}


def binding(row, version):
    bindings = row['serviceConfig'].get('secretEnvironmentVariables', [])
    selected = [item for item in bindings if item.get('key') == OLD]
    require(len(selected) <= 1, 'Alias NAP duplique')
    if not selected:
        return bindings, False, False
    old = selected[0]
    require(old.get('secret') in {OLD, NEW} and str(old.get('projectId')) in {PROJECT, NUMBER}
            and re.fullmatch(r'latest|[1-9][0-9]*', str(old.get('version'))), 'Alias NAP externe ou inconnu')
    wanted = {**old, 'secret': NEW, 'projectId': old['projectId'], 'version': version}
    return [wanted if item is old else item for item in bindings], True, old == wanted


def guarded_context(candidate):
    env = os.environ
    require(env.get('GITHUB_WORKFLOW_REF') == WORKFLOW and env.get('GITHUB_REF') == 'refs/heads/main'
            and env.get('GITHUB_RUN_ATTEMPT') == '1' and env.get('GITHUB_SHA') == candidate
            and env.get('GITHUB_REPOSITORY') == 'ffessmnap/LivePalmes' and env.get('GITHUB_EVENT_NAME') == 'workflow_dispatch'
            and env.get('TARGET_FIREBASE_PROJECT') == PROJECT and env.get('VERIFIED_MAIN_CI') == 'true'
            and env.get('CONFIRMATION') == 'livepalmes-test-recette-uniquement', 'Contexte GitHub TEST non autorise')
    credentials = json.loads(Path(env['GOOGLE_APPLICATION_CREDENTIALS']).read_text())
    require(credentials.get('project_id') == PROJECT and credentials.get('client_email') == DEPLOYER,
            'Compte backend TEST inattendu')
    require(subprocess.check_output(['git', 'rev-parse', 'HEAD'], cwd=ROOT, text=True).strip() == candidate,
            'Candidat non identique a la CI')


class Api:
    def __init__(self):
        self.lock = threading.Lock()
        self.token, self.expires = '', 0.0

    def access_token(self):
        with self.lock:
            if time.monotonic() > self.expires:
                self.token = subprocess.check_output(['gcloud', 'auth', 'application-default', 'print-access-token'],
                                                     text=True, stderr=subprocess.DEVNULL).strip()
                self.expires = time.monotonic() + 2400
            return self.token

    def call(self, endpoint, method='GET', body=None):
        require(endpoint.startswith(f'projects/{PROJECT}/') or endpoint.startswith(f'projects/{NUMBER}/'),
                'Ressource hors projet TEST')
        require(method in {'GET', 'POST', 'PATCH'}, 'Methode interdite')
        request = urllib.request.Request(API + endpoint, method=method,
                data=None if body is None else json.dumps(body).encode(),
                headers={'Authorization': 'Bearer ' + self.access_token(), 'Content-Type': 'application/json'})
        try:
            with urllib.request.urlopen(request, timeout=60) as response:
                return json.load(response)
        except urllib.error.HTTPError as error:
            raise ValueError(f'API Functions TEST HTTP {error.code}') from None

    def inventory(self):
        rows, page = [], ''
        for _ in range(10):
            endpoint = f'projects/{PROJECT}/locations/-/functions?pageSize=100'
            if page:
                endpoint += '&pageToken=' + urllib.parse.quote(page, safe='')
            value = self.call(endpoint)
            require(not value.get('unreachable'), 'Inventaire TEST incomplet')
            rows.extend(normalize(row) for row in value.get('functions', []))
            page = value.get('nextPageToken')
            if not page:
                break
        require(not page and rows and len({row['name'] for row in rows}) == len(rows), 'Inventaire TEST incomplet ou duplique')
        for row in rows:
            name = row['name'].removeprefix(PREFIX)
            require(row['name'] == PREFIX + name and re.fullmatch('[A-Za-z][A-Za-z0-9_]*', name)
                    and row.get('state') == 'ACTIVE' and row.get('environment') == 'GEN_2'
                    and row['buildConfig']['runtime'] == 'nodejs22', 'Fonction TEST hors perimetre')
        return sorted(rows, key=lambda row: row['name'])

    def wait(self, operation):
        for _ in range(180):
            if operation.get('done'):
                require(not operation.get('error'), 'Mise a jour Functions TEST en echec')
                return
            time.sleep(10)
            operation = self.call(operation['name'])
        raise ValueError('Operation Functions TEST non terminee')


def managed_source(row):
    name = row['name'].removeprefix(PREFIX)
    build = row['buildConfig']
    source = build.get('source', {}).get('storageSource', {})
    require(source == build.get('sourceProvenance', {}).get('resolvedStorageSource')
            and source.get('bucket') == BUCKET and source.get('object') == f'{name}/function-source.zip'
            and re.fullmatch('[1-9][0-9]*', str(source.get('generation', ''))), 'Source geree TEST non attestee')
    return source


def archive_files(data):
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        items = archive.infolist()
        require(len(items) <= 5000 and sum(i.file_size for i in items) <= MAX_ARCHIVE
                and len({i.filename for i in items}) == len(items), 'Archive source invalide')
        require(all(not i.is_dir() and not i.filename.startswith('/') and '\\' not in i.filename
                    and '..' not in i.filename.split('/') and (i.external_attr >> 28) != 10 for i in items),
                'Chemin archive source invalide')
        return {i.filename: archive.read(i) for i in items}


def archive_sha(files):
    return digest([(name, hashlib.sha256(data).hexdigest()) for name, data in sorted(files.items())])


def download(api, row):
    source = managed_source(row)
    require(identity(normalize(api.call(row['name']))) == identity(row), 'Source TEST derivee avant lecture')
    signed = api.call(row['name'] + ':generateDownloadUrl', 'POST', {})['downloadUrl']
    url = urllib.parse.urlsplit(signed)
    require(url.scheme == 'https' and url.hostname == 'storage.googleapis.com'
            and urllib.parse.unquote(url.path).lstrip('/') == BUCKET + '/' + source['object'], 'URL archive TEST interdite')
    with urllib.request.urlopen(signed, timeout=120) as response:
        require(response.headers.get('x-goog-generation') == source['generation'], 'Generation source TEST differente')
        data = response.read(MAX_ARCHIVE + 1)
    require(len(data) <= MAX_ARCHIVE, 'Archive TEST hors limite')
    current = normalize(api.call(row['name']))
    require(identity(current) == identity(row) and managed_source(current) == source, 'Source TEST derivee pendant lecture')
    return data


def upload(api, data):
    value = api.call(f'projects/{PROJECT}/locations/europe-west1/functions:generateUploadUrl', 'POST', {})
    url = urllib.parse.urlsplit(value['uploadUrl'])
    require(url.scheme == 'https' and (url.hostname == 'storage.googleapis.com' or url.hostname.endswith('.storage.googleapis.com')),
            'URL upload TEST interdite')
    target = urllib.parse.unquote(url.path).lstrip('/').split('/', 1) if url.hostname == 'storage.googleapis.com' else [url.hostname.removesuffix('.storage.googleapis.com'), urllib.parse.unquote(url.path).lstrip('/')]
    require(target == [value['storageSource']['bucket'], value['storageSource']['object']]
            and NUMBER in target[0], 'Bucket upload hors TEST')
    with urllib.request.urlopen(urllib.request.Request(value['uploadUrl'], data=data, method='PUT', headers={'Content-Type': 'application/zip'}), timeout=120) as response:
        generation = response.headers.get('x-goog-generation')
    source = {**value['storageSource']}
    if generation:
        source['generation'] = generation
    require(re.fullmatch('[1-9][0-9]*', str(source.get('generation', ''))), 'Generation upload TEST absente')
    return source


def fingerprints(rows, candidate):
    items = [{'name': row['name'].removeprefix(PREFIX), 'commit': identity(row)['commit']} for row in rows]
    return json.loads(subprocess.check_output(['node', 'tools/nap-test-recipe-fingerprints.js', candidate],
                                             cwd=ROOT, input=json.dumps(items).encode(), timeout=240))


def write(path, value):
    path.write_text(json.dumps(value, indent=2, ensure_ascii=False) + '\n', encoding='utf8')


def prepare(api, candidate, version, directory):
    before = api.inventory()
    calculated = fingerprints(before, candidate)
    new_modules = {name: (ROOT / 'functions' / name).read_bytes().replace(b'\r\n', b'\n') for name in (MODULE, *COMPATIBILITY_MODULES)}
    plan = {'candidate': candidate, 'project': PROJECT, 'secretVersion': version, 'before': [], 'selected': [], 'alreadyReady': []}
    groups = {}
    for row in before:
        name = row['name'].removeprefix(PREFIX)
        _, uses_nap, already_alias = binding(row, version)
        fingerprints_for_name = calculated[name]
        compatibility = fingerprints_for_name['compatibilityModules']
        require(set(compatibility) <= set(COMPATIBILITY_MODULES), 'Module de compatibilite hors perimetre')
        planned = uses_nap or fingerprints_for_name['changedByConnectionModule'] or compatibility
        plan['before'].append({'identity': identity(row), 'configHash': digest(configuration(row)), 'source': managed_source(row), 'labelsHash': digest(row.get('labels', {}))})
        if not planned:
            continue
        equivalent = fingerprints_for_name['candidateEquivalent']
        origin = identity(row)['commit']
        require(equivalent or PRESERVED_ORIGINS.get(name) == origin,
                'Autres changements applicatifs non relies a la recette : ' + name)
        expected_commit = candidate if equivalent else origin
        modules = [MODULE, *compatibility]
        ready_source = origin == candidate if equivalent else row.get('labels', {}).get('livepalmes-recipe-commit') == candidate
        if ready_source and (not uses_nap or already_alias):
            actual = archive_files(download(api, row))
            require(all(actual.get(module, b'').replace(b'\r\n', b'\n') == new_modules[module] for module in modules), 'Revision candidate sans garde recette : ' + name)
            plan['alreadyReady'].append({'identity': identity(row), 'configHash': digest(configuration(row)),
                'archiveIdentity': archive_sha(actual), 'alias': uses_nap, 'newSecret': NEW if uses_nap else None,
                'version': version if uses_nap else None, 'candidateEquivalent': equivalent})
            continue
        plan['selected'].append({'name': name, 'alias': uses_nap, 'expectedCommit': expected_commit, 'candidateEquivalent': equivalent, 'modules': modules})
    require(plan['selected'] or plan['alreadyReady'], 'Aucune source NAP TEST trouvee')
    by_name = {row['name'].removeprefix(PREFIX): row for row in before}
    def patch(item):
        row = by_name[item['name']]
        actual = archive_files(download(api, row))
        item['oldArchiveIdentity'] = archive_sha(actual)
        for module in item['modules']:
            origin = identity(row)['commit']
            if module == MODULE and row.get('labels', {}).get('livepalmes-recipe-commit'):
                require(item['name'] in PRESERVED_ORIGINS and row['labels']['livepalmes-recipe-commit'] == RECIPE_BASELINE,
                        'Origine du correctif recette inconnue')
                origin = RECIPE_BASELINE
            previous = subprocess.check_output(['git', 'show', f"{origin}:functions/{module}"], cwd=ROOT).replace(b'\r\n', b'\n')
            require(actual.get(module, b'').replace(b'\r\n', b'\n') == previous, 'Module precedent divergent : ' + item['name'] + '/' + module)
            actual[module] = new_modules[module]
        item['archiveIdentity'] = archive_sha(actual)
        buffer = io.BytesIO()
        with zipfile.ZipFile(buffer, 'w', compression=zipfile.ZIP_DEFLATED) as archive:
            for name, value in actual.items(): archive.writestr(name, value)
        return item, buffer.getvalue()
    with ThreadPoolExecutor(max_workers=5) as executor:
        for item, data in executor.map(patch, plan['selected']):
            key = item['archiveIdentity']
            if key not in groups:
                filename = 'source-' + key + '.zip'
                (directory / filename).write_bytes(data)
                groups[key] = {'file': filename, 'sha256': hashlib.sha256(data).hexdigest()}
    plan['archives'] = groups
    write(directory / 'plan.json', plan)
    print(f"Inventaire TEST : {len(before)} fonctions ; {len(plan['selected'])} sources a raccorder, {len(plan['alreadyReady'])} deja raccordees.", flush=True)
    return plan


def apply(api, plan, directory):
    candidate, version = plan['candidate'], plan['secretVersion']
    before = {item['identity']['name']: item for item in plan['before']}
    inventory = {row['name']: row for row in api.inventory()}
    require(set(before) == set(inventory), 'Inventaire TEST a change avant la bascule')
    def unchanged(row, initial):
        return identity(row) == initial['identity'] and digest(configuration(row)) == initial['configHash'] and managed_source(row) == initial['source'] and digest(row.get('labels', {})) == initial['labelsHash']
    require(all(unchanged(row, before[name]) for name, row in inventory.items()), 'Derive avant la bascule TEST')
    uploaded = {}
    for key, archive in plan['archives'].items():
        path = directory / archive['file']
        require(path.parent == directory and path.name == f'source-{key}.zip', 'Chemin archive interdit')
        data = path.read_bytes()
        require(hashlib.sha256(data).hexdigest() == archive['sha256'] and archive_sha(archive_files(data)) == key, 'Archive de recette alteree')
        uploaded[key] = upload(api, data)
    write(directory / 'uploads.json', uploaded)
    receipts = []
    lock, stopped = threading.Lock(), threading.Event()
    def one(item):
        if stopped.is_set(): return
        name = PREFIX + item['name']
        try:
            row = normalize(api.call(name)); initial = before[name]
            require(unchanged(row, initial), 'Derive fraiche avant PATCH : ' + item['name'])
            bindings, uses_nap, already_alias = binding(row, version)
            labels = {**row.get('labels', {}), 'livepalmes-commit': item['expectedCommit']}
            if not item['candidateEquivalent']:
                labels['livepalmes-recipe-commit'] = candidate
            body = {'name': name, 'buildConfig': {'source': {'storageSource': uploaded[item['archiveIdentity']]}}, 'labels': labels}
            mask = 'build_config.source,labels'
            if uses_nap and not already_alias:
                body['serviceConfig'] = {'secretEnvironmentVariables': bindings}
                mask += ',service_config.secret_environment_variables'
            expected = configuration(row)
            if uses_nap: expected['service']['secretEnvironmentVariables'] = sorted(bindings, key=lambda value: value['key'])
            require(not stopped.is_set(), 'Deploiement interrompu')
            api.wait(api.call(name + '?updateMask=' + mask, 'PATCH', body))
            after = normalize(api.call(name))
            require(identity(after)['commit'] == item['expectedCommit'] and after.get('labels') == body['labels']
                    and configuration(after) == expected and after['state'] == 'ACTIVE', 'Configuration TEST apres PATCH inattendue')
            actual = archive_files(download(api, after))
            require(archive_sha(actual) == item['archiveIdentity'], 'Source installee divergente')
            receipt = {'identity': identity(after), 'configHash': digest(configuration(after)), 'archiveIdentity': item['archiveIdentity'],
                       'alias': uses_nap, 'newSecret': NEW if uses_nap else None, 'version': version if uses_nap else None,
                       'candidateEquivalent': item['candidateEquivalent']}
            with lock:
                receipts.append(receipt); write(directory / 'progress.json', receipts)
            print('Source et recette TEST verifiees : ' + item['name'], flush=True)
        except BaseException:
            stopped.set()
            raise
    with ThreadPoolExecutor(max_workers=3) as executor:
        list(executor.map(one, plan['selected']))
    require(len(receipts) == len(plan['selected']), 'Recus de bascule TEST incomplets')
    after = {row['name']: row for row in api.inventory()}
    require(set(after) == set(before), 'Inventaire TEST modifie')
    selected = {receipt['identity']['name']: receipt for receipt in receipts}
    for name, row in after.items():
        if name in selected:
            require(identity(row) == selected[name]['identity'] and digest(configuration(row)) == selected[name]['configHash'], 'Revision recette TEST derivee')
        else:
            require(unchanged(row, before[name]), 'Fonction TEST hors selection modifiee')
        _, uses_nap, ready = binding(row, version)
        require(not uses_nap or ready, 'Ancienne liaison NAP encore presente dans TEST : ' + name)
    receipt = {'schema': 1, 'candidate': candidate, 'project': PROJECT, 'secretVersion': version,
               'selected': sorted(item['name'] for item in plan['selected']), 'otherFunctionsUnchanged': True,
               'allNapAliasesOnRecipe': True, 'productionTouched': False, 'functions': receipts,
               'alreadyReady': plan['alreadyReady'], 'state': {'functions': [identity(row) for row in after.values()]}}
    write(directory / 'recipe-switch-proof.json', receipt)
    print(f"Bascule TEST verifiee : {len(receipts)} nouvelles revisions ; tous les alias NAP diriges vers la recette.", flush=True)


def main(mode, candidate, version, destination):
    guarded_context(candidate)
    require(mode in {'prepare', 'apply'} and re.fullmatch('[1-9][0-9]*', version), 'Mode ou version de secret interdits')
    directory = Path(destination).resolve()
    directory.mkdir(parents=True, exist_ok=True)
    api = Api()
    if mode == 'prepare':
        prepare(api, candidate, version, directory)
    else:
        plan = json.loads((directory / 'plan.json').read_text())
        require(plan['project'] == PROJECT and plan['candidate'] == candidate and plan['secretVersion'] == version,
                'Plan de raccordement hors candidat TEST')
        apply(api, plan, directory)


if __name__ == '__main__':
    main(*sys.argv[1:])
