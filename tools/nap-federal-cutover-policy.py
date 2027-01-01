"""Closed source/SQL secret policy for the federal NAP migration.

No credentials, network transport, deployment entry point or data operations.
The calling protected publication must separately prove maintenance, backup,
fresh inventory and authorization before executing the returned requests.
"""
import copy
from concurrent.futures import ThreadPoolExecutor
import hashlib
import io
from itertools import permutations
import json
from pathlib import Path
import re
import subprocess
from threading import Event, Lock
import zipfile

ROOT = Path(__file__).resolve().parents[1]
CONTRACT = ROOT / '.github/releases/evidence/20270101-nap-federal-cutover.json'
CONTRACT_SHA = '75404ff5f0737b9797294c057d46e78b3d2dea2cc9f94e8a21f7adc35aed998d'
PREFIX = 'projects/livepalmes/locations/europe-west1/functions/'
SECRET = 'LIVEPALMES_NAP_PASSWORD'


def require(condition, message):
    if not condition:
        raise ValueError(message)


def sha(content):
    return hashlib.sha256(content).hexdigest()


def digest(value):
    return sha(json.dumps(value, sort_keys=True, separators=(',', ':'), ensure_ascii=False).encode())


def observation_matches(row, observed_digest):
    """Authenticate the historical raw discovery digest, including unordered Eventarc filters.

    The pinned discovery used the provider's raw list order. All filters are
    conjunctive. Accept only permutations of the same distinct attributes and
    bound the legacy compatibility check; all other fields remain byte-exact.
    """
    value = {key: row.get(key) for key in ('buildConfig', 'serviceConfig', 'environment', 'eventTrigger', 'labels')}
    if digest(value) == observed_digest:
        return True
    trigger = value.get('eventTrigger') or {}
    filters = trigger.get('eventFilters', [])
    if (not isinstance(filters, list) or not 1 < len(filters) <= 6 or not all(isinstance(item, dict)
            and isinstance(item.get('attribute'), str) for item in filters)
            or len({item['attribute'] for item in filters}) != len(filters)):
        return False
    return any(digest({**value, 'eventTrigger': {**trigger, 'eventFilters': list(order)}}) == observed_digest
               for order in permutations(filters))


def contract():
    raw = CONTRACT.read_bytes()
    require(sha(raw) == CONTRACT_SHA, 'Contrat fédéral altéré')
    value = json.loads(raw)
    require(value['schema'] == 1 and value['kind'] == 'nap-federal-production-cutover'
            and value['functionsCount'] == 120 and len(value['selected']) == len(set(value['selected'])) == 100
            and value['standalone'] in value['selected'] and value['oldNumericSecretVersion'] == '2'
            and value['updateMask'] == 'build_config.source,labels,service_config.secret_environment_variables',
            'Périmètre fédéral invalide')
    return value


def identity(row):
    return {key: row.get(key) for key in ('name', 'state', 'updateTime')} | {
        'revision': row['serviceConfig']['revision'], 'commit': row.get('labels', {}).get('livepalmes-commit')}


def configuration(row):
    """Keep every writable field, while excluding generated source/revision metadata."""
    service = {'timeoutSeconds', 'availableMemory', 'availableCpu', 'maxInstanceCount', 'minInstanceCount',
               'maxInstanceRequestConcurrency', 'ingressSettings', 'serviceAccountEmail', 'environmentVariables',
               'allTrafficOnLatestRevision', 'vpcConnector', 'vpcConnectorEgressSettings', 'secretEnvironmentVariables',
               'secretVolumes', 'securityLevel', 'binaryAuthorizationPolicy', 'directVpcNetworkInterface', 'directVpcEgress'}
    build = {'runtime', 'entryPoint', 'environmentVariables', 'workerPool', 'dockerRepository', 'dockerRegistry', 'serviceAccount',
             'automaticUpdatePolicy', 'onDeployUpdatePolicy'}
    result = {'service': {k: v for k, v in row['serviceConfig'].items() if k in service},
              'build': {k: v for k, v in row['buildConfig'].items() if k in build},
              'trigger': row.get('eventTrigger'), 'environment': row.get('environment')}
    result = copy.deepcopy(result)
    if 'secretEnvironmentVariables' in result['service']:
        result['service']['secretEnvironmentVariables'].sort(key=lambda item: item['key'])
    if result['trigger'] and 'eventFilters' in result['trigger']:
        result['trigger']['eventFilters'].sort(key=lambda item: json.dumps(item, sort_keys=True))
    return result


def source(row):
    value = row['buildConfig'].get('source', {}).get('storageSource')
    require(value and value == row['buildConfig'].get('sourceProvenance', {}).get('resolvedStorageSource')
            and value.get('bucket') == 'gcf-v2-sources-718081132564-europe-west1'
            and value.get('object') == row['name'].removeprefix(PREFIX) + '/function-source.zip'
            and re.fullmatch('[1-9][0-9]*', str(value.get('generation', ''))), 'Source PROD non attestée')
    return value


def sql_binding(row):
    bindings = row['serviceConfig'].get('secretEnvironmentVariables', [])
    keys = [b.get('key') for b in bindings]
    require(len(keys) == len(set(keys)), 'Liaison de secret dupliquée')
    selected = [b for b in bindings if b.get('key') == SECRET]
    if not selected:
        return None
    b, = selected
    require(set(b) == {'key', 'secret', 'projectId', 'version'} and b['secret'] == SECRET
            and str(b['projectId']) in {'livepalmes', '718081132564'}
            and re.fullmatch('latest|[1-9][0-9]*', str(b['version'])), 'Liaison SQL hors contrat')
    return b


def select(rows, c=None):
    c = c or contract()
    names = {row['name']: row for row in rows}
    require(len(names) == len(rows) == c['functionsCount'] and all(name.startswith(PREFIX)
            and re.fullmatch('[A-Za-z][A-Za-z0-9]*', name.removeprefix(PREFIX)) for name in names),
            'Inventaire PROD incomplet ou ambigu')
    require(all(row.get('state') == 'ACTIVE' and row.get('environment') == 'GEN_2' for row in rows),
            'Fonction non active ou génération inattendue')
    chosen = sorted(row['name'].removeprefix(PREFIX) for row in rows if sql_binding(row))
    require(chosen == c['selected'], 'Sélection SQL différente du périmètre fermé')
    return names


def original_bindings(rows, c=None):
    c = c or contract()
    rows = select(rows, c)
    for name in c['selected']:
        b = sql_binding(rows[PREFIX + name])
        require(b['version'] in ('latest', c['oldNumericSecretVersion']), 'Version SQL initiale différente')
    return rows


def patch(original, uploaded, version, *, restore=False, c=None):
    c = c or contract()
    name = original['name']
    old = sql_binding(original)
    require(name.startswith(PREFIX) and name.removeprefix(PREFIX) in c['selected'] and old is not None,
            'Fonction hors sélection')
    require(re.fullmatch('[1-9][0-9]*', str(version)) is not None and
            (str(version) == c['oldNumericSecretVersion'] if restore else int(version) > int(c['oldNumericSecretVersion'])),
            'Version SQL incompatible avec le sens de bascule')
    require(old['version'] in ('latest', c['oldNumericSecretVersion']), 'Snapshot SQL initial incompatible')
    require(set(uploaded) == {'bucket', 'object', 'generation'} and
            re.fullmatch('[1-9][0-9]*', str(uploaded['generation'])) and
            uploaded['bucket'] == 'gcf-v2-uploads-718081132564.europe-west1.cloudfunctions.appspot.com'
            and uploaded['object'] and not any(part in ('', '.', '..') for part in uploaded['object'].split('/')),
            'Source uploadée hors projet PROD')
    bindings = [dict(b, version=str(version)) if b['key'] == SECRET else dict(b)
                for b in original['serviceConfig']['secretEnvironmentVariables']]
    labels = dict(original.get('labels', {}))
    if not restore:
        labels['livepalmes-commit'] = c['candidate']
    return {'name': name, 'buildConfig': {'source': {'storageSource': uploaded}}, 'labels': labels,
            'serviceConfig': {'secretEnvironmentVariables': bindings}}


def verify_after(original, observed, body):
    expected = configuration(original)
    expected['service']['secretEnvironmentVariables'] = sorted(body['serviceConfig']['secretEnvironmentVariables'],
                                                               key=lambda item: item['key'])
    require(observed['name'] == original['name'] == body['name'] and observed['state'] == 'ACTIVE'
            and configuration(observed) == expected and observed.get('labels', {}) == body['labels'],
            'Configuration ou liaisons dérivées après mise à jour')


def archive_files(raw):
    require(0 < len(raw) <= 64 * 1024**2, 'Archive hors limite')
    with zipfile.ZipFile(io.BytesIO(raw)) as archive:
        items = archive.infolist()
        require(0 < len(items) <= 10000 and sum(i.file_size for i in items) <= 64 * 1024**2
                and len({i.filename for i in items}) == len(items) and all(not i.is_dir()
                    and not i.filename.startswith('/') and '\\' not in i.orig_filename
                    and not any(p in ('.', '..') for p in i.filename.split('/'))
                    and (i.external_attr >> 28) != 10 for i in items), 'Chemins archive invalides')
        return {i.filename: archive.read(i) for i in items}


def archive_receipt(raw):
    content = [[name, sha(data)] for name, data in sorted(archive_files(raw).items())]
    return {'files': len(content), 'contentSha256': sha(json.dumps(content, separators=(',', ':')).encode())}


def pack(files):
    out = io.BytesIO()
    with zipfile.ZipFile(out, 'w', zipfile.ZIP_DEFLATED) as archive:
        for name, data in sorted(files.items()):
            archive.writestr(zipfile.ZipInfo(name), data, compress_type=zipfile.ZIP_DEFLATED)
    return out.getvalue()


def blob(ref, path):
    return subprocess.check_output(['git', 'show', ref + ':functions/' + path], cwd=ROOT, timeout=30)


def common_archive(c=None):
    c = c or contract()
    # The frozen archive was attested with CRLF conversion on Windows. Set
    # the same Git archive conversion explicitly, independent of runner config.
    raw_tree = subprocess.check_output(['git', '-c', 'core.autocrlf=true', 'archive', '--format=zip',
                                        c['candidate'], 'functions/'],
                                       cwd=ROOT, timeout=60)
    with zipfile.ZipFile(io.BytesIO(raw_tree)) as tree:
        names = [i.filename for i in tree.infolist() if not i.is_dir() and i.filename.split('/')[-1] != 'AGENTS.md'
                 and not any(part.startswith('.') for part in i.filename.split('/'))]
        require(all(name.startswith('functions/') for name in names) and len(names) == len(set(names)),
                'Arbre candidat invalide')
        raw = pack({name.removeprefix('functions/'): tree.read(name) for name in names})
    require(archive_receipt(raw) == c['archives']['common'], 'Archive commune hors candidat')
    return raw


def standalone_archive(original, commit, c=None):
    c = c or contract()
    require(sha(original) == c['standaloneOriginalArchiveSha256'], 'Archive indépendante initiale différente')
    old = archive_files(original)
    changed = dict(old)
    for name in c['standaloneModules']:
        require(old.get(name) == blob(commit, name), 'Module indépendant hors origine attestée')
        changed[name] = blob(c['candidate'], name)
    require(sorted(name for name in old if old[name] != changed[name]) == sorted(c['standaloneModules']),
            'Remplacement indépendant incomplet')
    raw = pack(changed)
    require(archive_receipt(raw) == c['archives']['standalone'], 'Archive indépendante hors candidat')
    return raw


def unchanged(original, observed):
    return (identity(original) == identity(observed) and configuration(original) == configuration(observed)
            and original.get('labels', {}) == observed.get('labels', {}) and source(original) == source(observed))


def prepare_requests(original, version, common, independent, uploaded):
    """Produce the complete forward request family from the verified snapshot.

    The returned data is inert. Upload references must be supplied by the
    protected publisher after its archive has been reopened and compared.
    """
    c = contract()
    rows = original_bindings(original, c)
    require(archive_receipt(common) == c['archives']['common'] and
            archive_receipt(independent) == c['archives']['standalone'], 'Paquets fédéraux non attestés')
    require(set(uploaded) == {'common', 'standalone'}, 'Deux archives candidates attendues')
    return {name: patch(rows[PREFIX + name], uploaded['standalone' if name == c['standalone'] else 'common'],
                        version, c=c) for name in c['selected']}


def verify_progress(original, current, forward, progress):
    """Reject an unknown revision before continuation or controlled rollback.

    Progress is the set of archive-attested receipts from this exact attempt;
    authentication of the archive and receipt is the protected caller's task.
    """
    c = contract()
    before = original_bindings(original, c)
    observed = select(current, c)
    require(set(forward) == set(c['selected']) and set(progress) <= set(forward), 'Progression hors sélection')
    for full, row in observed.items():
        name = full.removeprefix(PREFIX)
        if name in progress:
            receipt = progress[name]
            require(receipt['identity'] == identity(row) and receipt['configurationSha256'] == digest(configuration(row))
                    and receipt['archiveAttested'] is True and receipt['source'] == source(row), 'Révision partielle non attestée')
            verify_after(before[full], row, forward[name])
        else:
            require(unchanged(before[full], row), 'Dérive sur une révision non attestée')
    return observed


def rollback_selection(original, progress):
    """Even an untouched legacy `latest` binding has to be pinned on return.

    Creation of the new version changes what `latest` means before redeployment.
    All other untouched functions keep their original deployment identity.
    """
    c = contract()
    before = original_bindings(original, c)
    require(set(progress) <= set(c['selected']), 'Progression de retour hors contrat')
    return sorted(set(progress) | {name for name in c['selected']
                                   if sql_binding(before[PREFIX + name])['version'] == 'latest'})


def transport_batch(original, requests, current, selected, backend, expected_archives, attest_closure, journal):
    """Apply one bounded batch behind an externally authenticated closure and backup.

    The backend supplies get, update-and-wait, and archive download methods.
    The returned receipts are safe to record without credentials or values.
    Never reopen on its own. Unknown or partially applied revisions must be
    reconciled against an authenticated prior receipt before a further batch.
    """
    c = contract()
    before = original_bindings(original, c)
    chosen = set(selected)
    require(len(chosen) == len(selected) and 0 < len(chosen) <= 4 and chosen <= set(c['selected'])
            and chosen <= set(requests) and chosen <= set(expected_archives), 'Lot de transport hors contrat')
    require(set(current) == set(before), 'Inventaire du lot incomplet')
    attest_closure()  # All services must be closed before each bounded batch.
    stopped, lock = Event(), Lock()

    def one(name):
        full = PREFIX + name
        try:
            row = backend.get(full)
            require(unchanged(current[full], row), 'Dérive fraîche avant mise à jour')
            body = requests[name]
            reference = before[full]
            # Reconstruct the only acceptable body from the original backup.
            version = next(b['version'] for b in body['serviceConfig']['secretEnvironmentVariables'] if b['key'] == SECRET)
            restore = str(version) == c['oldNumericSecretVersion']
            wanted = patch(reference, body['buildConfig']['source']['storageSource'], version, restore=restore, c=c)
            require(body == wanted, 'Corps de mise à jour hors contrat')
            attest_closure(full)
            require(not stopped.is_set(), 'Lot arrêté avant PATCH')
            backend.update_and_wait(full, c['updateMask'], body)
            delivered = backend.get(full)
            verify_after(reference, delivered, body)
            content = backend.download(delivered)
            require(archive_receipt(content) == expected_archives[name], 'Archive installée différente')
            attest_closure(full)
            receipt = {'identity': identity(delivered), 'configurationSha256': digest(configuration(delivered)),
                       'archiveAttested': True, 'archive': expected_archives[name], 'source': source(delivered),
                       'version': str(version)}
            with lock:
                journal(name, receipt)
                current[full] = delivered
        except BaseException:
            stopped.set()
            raise

    with ThreadPoolExecutor(max_workers=len(selected)) as executor:
        list(executor.map(one, selected))
    attest_closure()
