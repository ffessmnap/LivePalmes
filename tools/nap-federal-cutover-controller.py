"""One-purpose protected source transport for the federal NAP cutover.

This controller does not open or close LivePalmes, create secret versions,
modify SQL, or invoke functions. The local operator owns the two live locks and
the decision to reopen; the protected publisher can only move source and the
numeric SQL binding while remote maintenance is independently observed.
"""
from concurrent.futures import ThreadPoolExecutor
import importlib.util
import json
import os
from pathlib import Path
import re
import subprocess
from threading import Lock
import time
from urllib.parse import urlsplit, unquote
from urllib.error import HTTPError
from urllib.request import Request, urlopen

ROOT = Path(__file__).resolve().parents[1]
WORKFLOW = '.github/workflows/livepalmes-production-release.yml'
REPO = 'ffessmnap/LivePalmes'
RUN_URL = 'https://run.googleapis.com/v2/'
FUNCTION_URL = 'https://cloudfunctions.googleapis.com/v2/'


def load(name):
    spec = importlib.util.spec_from_file_location(name, ROOT / 'tools' / name)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


policy = load('nap-federal-cutover-policy.py')
require = policy.require


def write(path, value):
    path = Path(path)
    temporary = path.with_suffix(path.suffix + '.tmp')
    temporary.write_text(json.dumps(value, indent=2, ensure_ascii=False) + '\n', encoding='utf-8')
    temporary.replace(path)


def read(path):
    return json.loads(Path(path).read_bytes())


def context(env, *, credentials=False):
    require(env.get('GITHUB_WORKFLOW_REF') == REPO + '/' + WORKFLOW + '@refs/heads/main'
            and env.get('GITHUB_REPOSITORY') == REPO and env.get('GITHUB_REF') == 'refs/heads/main'
            and env.get('GITHUB_EVENT_NAME') == 'workflow_dispatch' and env.get('GITHUB_RUN_ATTEMPT') == '1'
            and env.get('NAP_FEDERAL_CONFIRMATION') == 'true' and env.get('VERIFIED_MAIN_CI') == 'true'
            and re.fullmatch('[1-9][0-9]*', env.get('GITHUB_RUN_ID', '')) is not None,
            'Contexte GitHub fédéral non autorisé')
    if credentials:
        value = read(env['GOOGLE_APPLICATION_CREDENTIALS'])
        account = ('github-actions-livepalmes@livepalmes.iam.gserviceaccount.com' if credentials == 'hosting'
                   else 'github-actions-livepalmes-back@livepalmes.iam.gserviceaccount.com')
        require(value.get('project_id') == 'livepalmes' and value.get('client_email') ==
                account, 'Identité de publication PROD exigée')


def inputs(raw):
    c = policy.contract()
    value = json.loads(raw)
    require(isinstance(value, dict) and set(value) == {'operation', 'secretVersion', 'maintenanceVersion',
            'frozenDataReceiptSha256', 'deadlineUtc'} and value['operation'] in ('forward', 'restore', 'finalize', 'finish')
            and re.fullmatch('[1-9][0-9]*', str(value['secretVersion'])) is not None
            and int(value['secretVersion']) == int(c['oldNumericSecretVersion']) + 1
            and re.fullmatch(r'sites/livepalmes/versions/[A-Za-z0-9_-]+', str(value['maintenanceVersion'])) is not None
            and value['maintenanceVersion'] != c['productionHosting']['version']
            and re.fullmatch('[a-f0-9]{64}', value['frozenDataReceiptSha256']) is not None
            and type(value['deadlineUtc']) is int and value['deadlineUtc'] > time.time(),
            'Entrées de migration hors contrat ou échéance dépassée')
    allowance = {'forward': 75*60, 'restore': 45*60, 'finalize': 30*60, 'finish': 20*60}[value['operation']]
    require(value['deadlineUtc'] <= time.time() + allowance, 'Budget de migration hors fenêtre réservée')
    return value


# Only this first migration attempt stopped before either Google identity
# was obtained. It is not a publication receipt or a new baseline.
PREPARATION_FAILURE_RUN = 53190367409
PREPARATION_FAILURE_HEAD = '4065aa8bc67c9d0f046458663d5c31272678ca85'
PREPARATION_FAILURE_REQUEST = {
    'operation': 'forward', 'secretVersion': '3',
    'maintenanceVersion': 'sites/livepalmes/versions/e4598444b42ae406',
    'frozenDataReceiptSha256': '394695b186ac9b73886111d2a14f80a87bcf3bfa40b910febf2247fc354e4485',
    'deadlineUtc': 1798835950,
}


def verify_initial_reference(cycle, value, skip):
    c = policy.contract()
    workflow = 'livepalmes-production-release.yml'
    latest = cycle.latest_run_info(workflow, skip=skip)
    if latest['id'] == c['productionRun']:
        require(latest['status'] == 'completed' and latest['conclusion'] == 'success',
                'Référence initiale non réussie')
        return
    require(latest['id'] == PREPARATION_FAILURE_RUN and value == PREPARATION_FAILURE_REQUEST,
            'Dernière publication différente du contrat')
    run = cycle.gh(f'repos/{REPO}/actions/runs/{PREPARATION_FAILURE_RUN}')
    require(run['id'] == PREPARATION_FAILURE_RUN and run['head_sha'] == PREPARATION_FAILURE_HEAD
            and run['head_branch'] == 'main' and run['run_attempt'] == 1
            and run['path'] == WORKFLOW and run['event'] == 'workflow_dispatch'
            and run['status'] == 'completed' and run['conclusion'] == 'failure',
            'Tentative de préparation non authentifiée')
    history = cycle.gh(f'repos/{REPO}/actions/workflows/{workflow}/runs?branch=main&event=workflow_dispatch&per_page=20')
    rows = [r for r in history['workflow_runs'] if r['id'] != int(skip)]
    require(len(rows) >= 2 and rows[0]['id'] == PREPARATION_FAILURE_RUN
            and rows[1]['id'] == c['productionRun'] and rows[1]['status'] == 'completed'
            and rows[1]['conclusion'] == 'success', 'Historique PROD modifié')
    response = cycle.gh(f'repos/{REPO}/actions/runs/{PREPARATION_FAILURE_RUN}/jobs?per_page=100')
    jobs = response['jobs']
    source = [j for j in jobs if j['name'] == 'nap_federal_cutover']
    require(response['total_count'] == len(jobs) == 10 and len(source) == 1
            and all(j['status'] == 'completed' and j['conclusion'] == 'skipped' for j in jobs if j not in source),
            'Autre job PROD exécuté')
    job = source[0]
    steps = {s['number']: s for s in job['steps']}
    require(job['id'] == 164714104156 and job['conclusion'] == 'failure'
            and len(steps) == len(job['steps'])
            and steps.get(6, {}).get('name') == 'Authentifier le candidat, les 100 fonctions et la référence PROD'
            and steps[6]['conclusion'] == 'failure'
            and all(steps.get(n, {}).get('status') == 'completed'
                    and steps[n]['conclusion'] == 'skipped' for n in (*range(7, 20), *range(21, 26)))
            and all(steps.get(n, {}).get('conclusion') == 'success' for n in range(1, 6)),
            'Arrêt avant les identités et les écritures non attesté')
    artifacts = cycle.gh(f'repos/{REPO}/actions/runs/{PREPARATION_FAILURE_RUN}/artifacts?per_page=100')
    require(artifacts['total_count'] == 0 and artifacts['artifacts'] == [],
            'Artefact inattendu de la tentative sans écriture')


def prior(cycle, directory, *, skip, value):
    c = policy.contract()
    verify_initial_reference(cycle, value, skip)
    for kind in ('release-plan', 'production-after', 'production-hosting-after'):
        cycle.artifact(c['productionRun'], kind, directory / kind, WORKFLOW)
    plan = read(directory / 'release-plan/request.json')
    after = read(directory / 'production-after/production-after.json')
    hosting = read(directory / 'production-hosting-after/production-hosting-after.json')
    require(plan['candidate'] == after['candidate'] == c['productionCommit'] and after['errors'] == []
            and hosting == c['productionHosting'] and len(after['functions']) == c['functionsCount'],
            'Référence PROD initiale incohérente')
    old = {row['name']: row for row in read(directory/'release-plan/prod-before.json')['functions']}
    selected = set(read(directory/'release-plan/selection.json'))
    functions = [{**row, 'commit': c['productionCommit'] if row['name'].removeprefix(policy.PREFIX) in selected
                  else old[row['name']]['commit']} for row in after['functions']]
    return {'functions': functions, 'hosting': {**hosting,
            'message': f"LivePalmes {c['productionCommit']} run {c['productionRun']}"}}


def verify_test_proof(proof, c):
    state = {r['name']: r for r in proof['state']['functions']}
    receipts = {r['identity']['name']: r for r in proof['functions']}
    prefix = 'projects/livepalmes-test/locations/europe-west1/functions/'
    require(proof['candidate'] == c['candidate'] and proof['project'] == 'livepalmes-test' and
            proof['productionTouched'] is False and proof['otherFunctionsUnchanged'] is True
            and proof['allNapAliasesOnRecipe'] is True and len(state) == len(proof['state']['functions']) == 123
            and len(receipts) == len(proof['functions']) == 103, 'Preuve TEST fédérale incomplète')
    for name in c['selected']:
        full = prefix + name
        row = receipts.get(full, {})
        alias = name != 'syncNapClubAccountEmails'  # deliberately neutralized in TEST
        require(row.get('identity') == state.get(full) and state.get(full, {}).get('state') == 'ACTIVE'
                and row.get('candidateEquivalent') is True and row.get('alias') is alias
                and (not alias or row.get('newSecret') == 'LIVEPALMES_NAP_RECIPE_CONFIG'
                     and row.get('version') == proof['secretVersion']), 'Source TEST exacte non attestée : '+name)


def prepare(directory, raw):
    context(os.environ)
    c = policy.contract()
    value = inputs(raw)
    require(value['operation'] == 'forward', 'Préparation réservée à la bascule initiale')
    cycle = load('release-cycle.py')
    ci = cycle.gh(f"repos/{REPO}/actions/runs/{c['candidateCi']}")
    require(ci['head_sha'] == c['candidate'] and ci['head_branch'] == 'main' and ci['run_attempt'] == 1
            and ci['conclusion'] == 'success' and ci['path'] == '.github/workflows/livepalmes-verification-preview.yml',
            'CI du candidat fédéral absente')
    proof_dir = directory / 'test'
    # Exact official TEST source receipt, including the 123 active functions.
    test_run = cycle.artifact(c['testRun'], 'nap-recipe-test-proof', proof_dir, '.github/workflows/livepalmes-test-nap-recipe.yml')
    require(test_run['head_sha'] == c['candidate'], 'Run TEST différent du candidat gelé')
    proof = read(proof_dir / 'recipe-switch-proof.json')
    verify_test_proof(proof, c)
    before = prior(cycle, directory / 'reference', skip=int(os.environ['GITHUB_RUN_ID']), value=value)
    discovery = directory/'discovery'
    cycle.artifact(c['qualificationRun'], 'production-discovery-backend', discovery,
                   '.github/workflows/livepalmes-production-readiness.yml')
    metadata = read(discovery/'production-discovery-migration-backend.json')
    require(metadata['candidate'] == c['candidate'] and metadata['productionModified'] is False
            and metadata['secretPayloadReads'] == 0 and len(metadata['observations']['functions']) == c['functionsCount'],
            'Découverte fédérale incompatible')
    write(directory/'discovered-functions.json', metadata['observations']['functions'])
    write(directory/'discovered-services.json', metadata['observations']['runServices']['functionsServices'])
    hosting_evidence = directory/'discovery-hosting'
    cycle.artifact(c['qualificationRun'], 'production-discovery-hosting', hosting_evidence,
                   '.github/workflows/livepalmes-production-readiness.yml')
    firebase = read(hosting_evidence/'production-discovery-hosting.json')
    storage = read(hosting_evidence/'production-discovery-migration-hosting.json')['observations']['knownStorageRelease']
    write(directory/'original-rules.json', {'firestore': firebase['rules']['rulesetName'], 'storage': storage['rulesetName']})
    write(directory / 'prod-before.json', before)
    write(directory / 'selection.json', c['selected'])
    write(directory / 'request.json', {'candidate': c['candidate'], 'napFederalCutoverStage': value,
                                      'contractSha256': policy.CONTRACT_SHA})
    (directory / 'common.zip').write_bytes(policy.common_archive())


def rules(plan, mode):
    context(os.environ, credentials='hosting')
    require(mode in ('closed', 'restored'), 'Contrôle Rules hors périmètre')
    targets = {'firestore': 'cloud.firestore', 'storage': 'firebase.storage/livepalmes.firebasestorage.app'}
    expected_hash = {'firestore': '7bff2de50c73415a3b12a6783f42ff621b1b04803ffc4e2634e6ba68e5d655f9',
                     'storage': 'deb2a0ac9bb722ce52ff55d36c9cab56b965f59b45c5d48e80f2126af3dd3482'}
    original = read(plan/'original-rules.json')
    token = subprocess.check_output(['gcloud', 'auth', 'application-default', 'print-access-token'],
                                     text=True, stderr=subprocess.DEVNULL).strip()
    def get(path):
        require(re.fullmatch(r'projects/(livepalmes|718081132564)/(releases/(cloud\.firestore|firebase\.storage/livepalmes\.firebasestorage\.app)|rulesets/[A-Za-z0-9_-]+)', path),
                'Rules hors périmètre')
        with urlopen(Request('https://firebaserules.googleapis.com/v1/'+path,
                             headers={'Authorization': 'Bearer '+token}), timeout=30) as response:
            return json.load(response)
    for kind, path in targets.items():
        active = get('projects/livepalmes/releases/'+path)['rulesetName']
        if mode == 'restored':
            require(active == original[kind], 'Rules initiales non restaurées')
        else:
            candidate = get(active)['source']['files']
            require(len(candidate) == 1 and policy.sha(candidate[0]['content'].encode()) == expected_hash[kind],
                    'Rules de maintenance non attestées')
    write(plan / ('rules-' + mode + '.json'), {'mode': mode, 'verifiedAt': int(time.time()), 'run': int(os.environ['GITHUB_RUN_ID'])})


class Backend:
    """Existing publication identity and transport; no service or IAM updates."""
    def __init__(self, deadline, services):
        context(os.environ, credentials=True)
        self.deadline = deadline
        self.services = {item['name'].replace('projects/718081132564/', 'projects/livepalmes/') for item in services}
        require(len(self.services) == policy.contract()['functionsCount'], 'Inventaire de fermeture incomplet')
        self.state = load('production-release-state.py')
        self.publisher = load('standard-source-publish.py')
        self.lock = Lock()
        self.token, self.expires = '', 0.0

    def get(self, name):
        require(name.startswith(policy.PREFIX), 'Function hors projet')
        return self.state.request(FUNCTION_URL + name)

    def download(self, row):
        expected = policy.source(row)
        require(policy.unchanged(row, self.get(row['name'])), 'Origine dérivée avant lecture')
        signed = self.state.request(FUNCTION_URL + row['name'] + ':generateDownloadUrl', 'POST', {})['downloadUrl']
        url = urlsplit(signed)
        require(url.scheme == 'https' and url.hostname == 'storage.googleapis.com' and
                unquote(url.path).lstrip('/') == expected['bucket'] + '/' + expected['object'], 'Archive hors projet')
        with urlopen(signed, timeout=120) as response:
            require(response.headers.get('x-goog-generation') == expected['generation'], 'Génération d’archive différente')
            data = response.read(64 * 1024**2 + 1)
        policy.archive_receipt(data)
        require(policy.unchanged(row, self.get(row['name'])), 'Origine dérivée pendant lecture')
        return data

    def metadata(self, url):
        target = urlsplit(url)
        require(target.scheme == 'https' and target.hostname in {'run.googleapis.com', 'secretmanager.googleapis.com',
                'cloudscheduler.googleapis.com', 'cloudtasks.googleapis.com', 'firebasehosting.googleapis.com'}
                and ':access' not in target.path and ('/projects/livepalmes/' in target.path or
                '/sites/livepalmes/' in target.path), 'Métadonnée hors périmètre')
        with self.lock:
            if time.monotonic() >= self.expires:
                self.token = subprocess.check_output(['gcloud', 'auth', 'application-default', 'print-access-token'],
                                                       text=True, stderr=subprocess.DEVNULL).strip()
                self.expires = time.monotonic()+2400
            token = self.token
        with urlopen(Request(url, headers={'Authorization': 'Bearer ' + token}), timeout=30) as response:
            return json.load(response)

    def closure(self, value, full=None):
        if full:
            row = self.get(full)
            name = row['serviceConfig']['service']
            require(name.replace('projects/718081132564/', 'projects/livepalmes/') in self.services,
                    'Service Cloud Run différent')
            rows = [self.metadata(RUN_URL + name.replace('projects/718081132564/', 'projects/livepalmes/'))]
        else:
            rows, page = [], ''
            from urllib.parse import urlencode
            while True:
                response = self.metadata(RUN_URL + 'projects/livepalmes/locations/europe-west1/services?' +
                                         urlencode({'pageSize': 100, **({'pageToken': page} if page else {})}))
                rows.extend(response.get('services', [])); page = response.get('nextPageToken')
                if not page:
                    break
                require(len(rows) < 121, 'Inventaire Cloud Run inattendu')
            require(len(rows) == len(self.services) and {r['name'].replace('projects/718081132564/', 'projects/livepalmes/')
                    for r in rows} == self.services, 'Inventaire Cloud Run incomplet')
            hosting = self.metadata('https://firebasehosting.googleapis.com/v1beta1/sites/livepalmes/releases?pageSize=1')['releases'][0]
            require(hosting['version']['name'] == value['maintenanceVersion'], 'Hosting hors maintenance')
            job = self.metadata('https://cloudscheduler.googleapis.com/v1/projects/livepalmes/locations/europe-west1/jobs/firebase-schedule-closeDueEngagementCompetitions-europe-west1')
            queue = self.metadata('https://cloudtasks.googleapis.com/v2/projects/livepalmes/locations/europe-west1/queues/processNapNotificationTask')
            require(job['state'] == 'PAUSED' and queue['state'] == 'PAUSED', 'Producteur automatique actif')
        require(all(row.get('scaling', {}).get('scalingMode') == 'MANUAL' and
                    row['scaling'].get('manualInstanceCount') == 0 and not any(t.get('tag') for t in
                    row.get('traffic', []) + row.get('trafficStatuses', [])) for row in rows), 'Service Cloud Run non fermé')

    def update_and_wait(self, name, mask, body):
        c = policy.contract()
        require(time.time() < self.deadline and name.startswith(policy.PREFIX) and
                name.removeprefix(policy.PREFIX) in c['selected'] and mask == c['updateMask'] and
                name == body['name'] and set(body) == {'name', 'buildConfig', 'labels', 'serviceConfig'} and
                set(body['buildConfig']) == {'source'} and set(body['serviceConfig']) == {'secretEnvironmentVariables'},
                'Masque fédéral, cible ou budget hors contrat')
        self.state.wait_operation(self.state.request(FUNCTION_URL + name + '?updateMask=' + mask, 'PATCH', body))


def capture(plan, backup):
    context(os.environ, credentials=True)
    request = read(plan / 'request.json')
    value = request['napFederalCutoverStage']
    require(value['operation'] == 'forward' and request['contractSha256'] == policy.CONTRACT_SHA, 'Plan hors contrat')
    assert_rules_receipt(plan, 'closed')
    backend = Backend(value['deadlineUtc'], read(plan/'discovered-services.json'))
    backend.closure(value)
    latest = backend.metadata('https://secretmanager.googleapis.com/v1/projects/livepalmes/secrets/LIVEPALMES_NAP_PASSWORD/versions/latest')
    require(latest['state'] == 'ENABLED' and latest['name'].endswith('/' + policy.contract()['oldNumericSecretVersion']),
            'Version SQL historique modifiée avant sauvegarde')
    original = backend.state.inventory()
    known = policy.original_bindings(original)
    expected = {r['name']: r for r in read(plan / 'prod-before.json')['functions']}
    require(known.keys() == expected.keys() and all(policy.identity(row) == expected[name]
            for name, row in known.items()), 'Dérive avant sauvegarde complète')
    discovered = {r['name']: r for r in read(plan/'discovered-functions.json')}
    require(discovered.keys() == known.keys() and all(policy.observation_matches(row, discovered[name]['configurationSha256'])
            for name, row in known.items()), 'Configuration différente de la découverte')
    backup.mkdir(); (backup / 'sources').mkdir()
    selected = policy.contract()['selected']
    entries = {}
    name = policy.contract()['standalone']
    with ThreadPoolExecutor(max_workers=5) as executor:
        for selected_name, data in zip(selected, executor.map(lambda n: backend.download(known[policy.PREFIX + n]), selected)):
            digest = policy.sha(data)
            dest = backup / 'sources' / (digest + '.zip')
            if not dest.exists():
                dest.write_bytes(data)
            entries[selected_name] = digest
    independent = policy.standalone_archive((backup/'sources'/f'{entries[name]}.zip').read_bytes(),
                                            known[policy.PREFIX + name]['labels']['livepalmes-commit'])
    (backup / 'common.zip').write_bytes((plan / 'common.zip').read_bytes())
    (backup / 'standalone.zip').write_bytes(independent)
    write(backup / 'functions.json', original)
    write(backup / 'source-index.json', entries)
    write(backup / 'report.json', {'candidate': policy.contract()['candidate'], 'contractSha256': policy.CONTRACT_SHA,
            'errors': [], 'functions': selected, 'newFunctions': []})
    backend.closure(value)


def apply(plan, backup, result):
    context(os.environ, credentials=True)
    request = read(plan / 'request.json'); value = request['napFederalCutoverStage']; c = policy.contract()
    require(request['contractSha256'] == policy.CONTRACT_SHA and value['operation'] == 'forward', 'Plan fédéral incompatible')
    assert_rules_receipt(plan, 'closed')
    link = read(plan / f"code-backup-link-{os.environ['GITHUB_RUN_ID']}.json")
    require(link['type'] == 'original' and link['producerRun'] == int(os.environ['GITHUB_RUN_ID'])
            and link['candidate'] == c['candidate'], 'Sauvegarde originale non authentifiée')
    original = read(backup / 'functions.json'); index = read(backup / 'source-index.json')
    check_archive_index(backup, index)
    backend = Backend(value['deadlineUtc'], read(plan/'discovered-services.json')); backend.closure(value)
    current = policy.original_bindings(backend.state.inventory())
    before = policy.original_bindings(original)
    require(all(policy.unchanged(before[name], current[name]) for name in before), 'Dérive depuis la sauvegarde')
    # The local operator creates the new version only after the encrypted
    # backup artifact has been emitted and verified by this protected run.
    secret_url = 'https://secretmanager.googleapis.com/v1/projects/livepalmes/secrets/LIVEPALMES_NAP_PASSWORD/versions/'
    wait_until = min(value['deadlineUtc'], time.time()+300)
    while True:
        try:
            secret = backend.metadata(secret_url + str(value['secretVersion']))
            break
        except HTTPError as error:
            require(error.code == 404 and time.time() < wait_until, 'Version SQL nouvelle absente ou inaccessible')
            backend.closure(value)
            time.sleep(5)
    old_secret = backend.metadata('https://secretmanager.googleapis.com/v1/projects/livepalmes/secrets/LIVEPALMES_NAP_PASSWORD/versions/' + c['oldNumericSecretVersion'])
    latest = backend.metadata('https://secretmanager.googleapis.com/v1/projects/livepalmes/secrets/LIVEPALMES_NAP_PASSWORD/versions/latest')
    require(secret['state'] == old_secret['state'] == 'ENABLED' and secret['name'] == latest['name'] and
            secret['name'].endswith('/' + str(value['secretVersion'])), 'Versions SQL absentes ou dérivées')
    result.mkdir(exist_ok=True)
    progress = {}
    def journal(name, receipt):
        progress[name] = receipt
        write(result/'progress.json', progress)
    write(result/'progress.json', progress)
    common = (backup/'common.zip').read_bytes(); independent = (backup/'standalone.zip').read_bytes()
    require(policy.archive_receipt(common) == c['archives']['common'] and
            policy.archive_receipt(independent) == c['archives']['standalone'], 'Archive candidate altérée')
    upload = {k: backend.publisher.upload_source(backend.state, raw) for k, raw in [('common', common), ('standalone', independent)]}
    requests = policy.prepare_requests(original, str(value['secretVersion']), common, independent, upload)
    expected = {name: c['archives']['standalone' if name == c['standalone'] else 'common'] for name in c['selected']}
    for offset in range(0, len(c['selected']), 4):
        require(time.time() < value['deadlineUtc'], 'Budget de raccordement atteint')
        policy.transport_batch(original, requests, current, c['selected'][offset:offset+4], backend, expected,
                               lambda full=None: backend.closure(value, full), journal)
    verified = policy.verify_progress(original, backend.state.inventory(), requests, progress)
    require(len(progress) == 100, 'Reçus de source incomplets')
    write(result/'source-stage.json', {'candidate': c['candidate'], 'contractSha256': policy.CONTRACT_SHA,
          'state': 'closed', 'functions': [policy.identity(row) for row in verified.values()],
          'configurations': {name: policy.digest(policy.configuration(row)) for name, row in verified.items()},
          'progress': progress, 'backup': link, 'frozenDataReceiptSha256': value['frozenDataReceiptSha256']})


# Only the already-running second source attempt can qualify for this
# final bounded batch. Antoine explicitly extended the authorized maintenance window on January 1; retain the same source run and a bounded final transport.
FINISH_SOURCE_RUN = 53191998328
FINISH_SOURCE_HEAD = '0f31e50e67112e9f94013373c9b1f566c65ea53c'


def finish_selection(progress, c=None):
    c = c or policy.contract()
    count = len(progress)
    require(count in (80, 84, 88, 92, 96, 100) and set(progress) == set(c['selected'][:count]),
            'Finition réservée aux derniers lots complets authentifiés')
    require(all(receipt.get('archiveAttested') is True
                and receipt.get('archive') == c['archives']['standalone' if name == c['standalone'] else 'common']
                for name, receipt in progress.items()), 'Archive partielle hors candidat')
    return c['selected'][count:]


def verify_finish_attempt(cycle, info, value, original):
    require(info['id'] == FINISH_SOURCE_RUN and info['head_sha'] == FINISH_SOURCE_HEAD
            and info['conclusion'] == 'failure' and original == PREPARATION_FAILURE_REQUEST
            and all(value[k] == original[k] for k in ('secretVersion', 'maintenanceVersion', 'frozenDataReceiptSha256'))
            and original['deadlineUtc'] < value['deadlineUtc'] <= original['deadlineUtc'] + 20*60,
            'Finition hors tentative ou réserve de retour')
    response = cycle.gh(f'repos/{REPO}/actions/runs/{FINISH_SOURCE_RUN}/jobs?per_page=100')
    jobs = [j for j in response['jobs'] if j['name'] == 'nap_federal_cutover']
    require(response['total_count'] == len(response['jobs']) == 10 and len(jobs) == 1
            and all(j['status'] == 'completed' and j['conclusion'] == 'skipped' for j in response['jobs'] if j not in jobs),
            'Autre job PROD exécuté')
    job = jobs[0]
    steps = {step['number']: step for step in job['steps']}
    require(job['id'] == 164719269617 and job['conclusion'] == 'failure'
            and steps.get(13, {}).get('conclusion') == 'success'
            and steps.get(16, {}).get('conclusion') == 'success'
            and steps.get(17, {}).get('conclusion') == 'success'
            and steps.get(18, {}).get('name') == 'Raccorder les 100 sources et liaisons SQL, services toujours fermés'
            and steps[18]['conclusion'] == 'failure'
            and steps.get(19, {}).get('conclusion') == 'skipped'
            and steps.get(20, {}).get('conclusion') == 'success', 'Échec de limite non attesté')
    # gh's terminal escape guard rejects raw Actions logs by default. These
    # bytes are captured in memory only, never displayed or interpreted.
    # The sole use is the fixed ASCII failure-marker comparison below.
    logs = subprocess.check_output(['gh', 'api', '--allow-escape-sequences',
                                    f'repos/{REPO}/actions/jobs/{job["id"]}/logs'], timeout=30,
                                   stderr=subprocess.PIPE)
    require(b'ValueError: Budget de raccordement atteint' in logs,
            'La tentative ne s’est pas arrêtée à la limite entre deux lots')


def finish(plan, backup, forward_progress, result, raw):
    context(os.environ, credentials=True)
    c = policy.contract()
    value = inputs(raw)
    request = read(plan/'request.json')
    require(value['operation'] == 'finish' and request['contractSha256'] == policy.CONTRACT_SHA
            and request['napFederalCutoverStage'] == PREPARATION_FAILURE_REQUEST,
            'Plan de finition incompatible')
    assert_rules_receipt(plan, 'closed')
    link = read(plan/f"code-backup-link-{os.environ['GITHUB_RUN_ID']}.json")
    require(link['type'] == 'copy' and link['originRun'] == FINISH_SOURCE_RUN
            and link['parentRun'] == FINISH_SOURCE_RUN and link['candidate'] == c['candidate'],
            'Sauvegarde originale non authentifiée')
    original = read(backup/'functions.json')
    check_archive_index(backup, read(backup/'source-index.json'))
    before = policy.original_bindings(original)
    progress = read(forward_progress)
    remaining = finish_selection(progress, c)
    inert = {'bucket': 'gcf-v2-uploads-718081132564.europe-west1.cloudfunctions.appspot.com',
             'object': 'verification-only/unused.zip', 'generation': '1'}
    requests = {name: policy.patch(before[policy.PREFIX+name], inert, str(value['secretVersion']))
                for name in c['selected']}
    backend = Backend(value['deadlineUtc'], read(plan/'discovered-services.json'))
    backend.closure(value)
    current = policy.verify_progress(original, backend.state.inventory(), requests, progress)
    secret_url = 'https://secretmanager.googleapis.com/v1/projects/livepalmes/secrets/LIVEPALMES_NAP_PASSWORD/versions/'
    old = backend.metadata(secret_url+c['oldNumericSecretVersion'])
    latest = backend.metadata(secret_url+'latest')
    require(old['state'] == latest['state'] == 'ENABLED' and latest['name'].endswith('/'+str(value['secretVersion'])),
            'Versions SQL de finition non conformes')
    common = (backup/'common.zip').read_bytes()
    standalone = (backup/'standalone.zip').read_bytes()
    require(policy.archive_receipt(common) == c['archives']['common']
            and policy.archive_receipt(standalone) == c['archives']['standalone'], 'Archive candidate altérée')
    result.mkdir(exist_ok=True)
    def journal(name, receipt):
        progress[name] = receipt
        write(result/'progress.json', progress)
    write(result/'progress.json', progress)
    needed = {('standalone' if name == c['standalone'] else 'common') for name in remaining}
    payloads = {'common': common, 'standalone': standalone}
    uploads = {kind: backend.publisher.upload_source(backend.state, payloads[kind]) for kind in sorted(needed)}
    expected = {}
    for name in remaining:
        kind = 'standalone' if name == c['standalone'] else 'common'
        requests[name] = policy.patch(before[policy.PREFIX+name], uploads[kind], str(value['secretVersion']))
        expected[name] = c['archives'][kind]
    for offset in range(0, len(remaining), 4):
        require(time.time() < value['deadlineUtc'], 'Budget de finition atteint')
        policy.transport_batch(original, requests, current, remaining[offset:offset+4], backend, expected,
                               lambda full=None: backend.closure(value, full), journal)
    verified = policy.verify_progress(original, backend.state.inventory(), requests, progress)
    require(len(progress) == 100, 'Reçus de source incomplets')
    write(result/'source-stage.json', {'candidate': c['candidate'], 'contractSha256': policy.CONTRACT_SHA,
          'state': 'closed', 'functions': [policy.identity(row) for row in verified.values()],
          'configurations': {name: policy.digest(policy.configuration(row)) for name, row in verified.items()},
          'progress': progress, 'backup': link, 'frozenDataReceiptSha256': value['frozenDataReceiptSha256']})


def restore(plan, backup, forward_progress, result, raw):
    """Restore only known revisions, including the initial latest binding.

    `forward_progress` must be retrieved from the original authenticated source
    attempt. The caller must attest that writes never resumed on the new base.
    An unknown partial update is a hard stop, not an instruction to rebaseline.
    """
    context(os.environ, credentials=True)
    c = policy.contract(); value = inputs(raw)
    request = read(plan/'request.json')
    require(value['operation'] == 'restore' and request['contractSha256'] == policy.CONTRACT_SHA and
            request['napFederalCutoverStage']['operation'] == 'forward' and
            value['secretVersion'] == request['napFederalCutoverStage']['secretVersion'] and
            value['maintenanceVersion'] == request['napFederalCutoverStage']['maintenanceVersion'] and
            value['frozenDataReceiptSha256'] == request['napFederalCutoverStage']['frozenDataReceiptSha256'],
            'Retour hors tentative ou gel initial')
    assert_rules_receipt(plan, 'closed')
    original = read(backup/'functions.json'); index = read(backup/'source-index.json')
    check_archive_index(backup, index)
    before = policy.original_bindings(original)
    # The forward upload location is not used for a restore. Reconstruct the
    # expected forward bindings and labels only to reject unknown revisions.
    inert = {'bucket': 'gcf-v2-uploads-718081132564.europe-west1.cloudfunctions.appspot.com',
             'object': 'verification-only/unused.zip', 'generation': '1'}
    forward = {name: policy.patch(before[policy.PREFIX+name], inert, str(value['secretVersion'])) for name in c['selected']}
    progress = read(forward_progress)
    require(all(name in c['selected'] and receipt['archive'] == c['archives']['standalone' if name == c['standalone'] else 'common']
                for name, receipt in progress.items()), 'Archive partielle hors candidat')
    backend = Backend(value['deadlineUtc'], read(plan/'discovered-services.json')); backend.closure(value)
    current = policy.verify_progress(original, backend.state.inventory(), forward, progress)
    selected = policy.rollback_selection(original, progress)
    # Require the old version to remain enabled, not resolve `latest` again.
    original_secret = backend.metadata('https://secretmanager.googleapis.com/v1/projects/livepalmes/secrets/LIVEPALMES_NAP_PASSWORD/versions/' + c['oldNumericSecretVersion'])
    require(original_secret['state'] == 'ENABLED', 'Version SQL de retour indisponible')
    archives = {digest: (backup/'sources'/f'{digest}.zip').read_bytes() for digest in {index[n] for n in selected}}
    uploads = {digest: backend.publisher.upload_source(backend.state, data) for digest, data in archives.items()}
    requests = {name: policy.patch(before[policy.PREFIX+name], uploads[index[name]], c['oldNumericSecretVersion'], restore=True)
                for name in selected}
    expected = {name: policy.archive_receipt(archives[index[name]]) for name in selected}
    result.mkdir(exist_ok=True)
    receipts = {}
    def journal(name, receipt):
        receipts[name] = receipt
        write(result/'rollback-progress.json', receipts)
    write(result/'rollback-progress.json', receipts)
    for offset in range(0, len(selected), 4):
        require(time.time() < value['deadlineUtc'], 'Budget de retour atteint')
        policy.transport_batch(original, requests, current, selected[offset:offset+4], backend, expected,
                               lambda full=None: backend.closure(value, full), journal)
    verified = policy.select(backend.state.inventory())
    require(set(receipts) == set(selected) and all(policy.identity(verified[name]) == policy.identity(row)
            and policy.configuration(verified[name]) == policy.configuration(row) for name, row in current.items()),
            'État de retour non attesté')
    require(all(policy.sql_binding(row)['version'] == c['oldNumericSecretVersion'] for row in verified.values()
                if policy.sql_binding(row)), 'Version SQL de retour non épinglée')
    write(result/'source-stage.json', {'candidate': c['productionCommit'], 'contractSha256': policy.CONTRACT_SHA,
          'state': 'closed-restored', 'functions': [policy.identity(row) for row in verified.values()],
          'configurations': {name: policy.digest(policy.configuration(row)) for name, row in verified.items()},
          'progress': receipts, 'frozenDataReceiptSha256': value['frozenDataReceiptSha256']})


def assert_rules_receipt(plan, mode):
    value = read(plan/('rules-' + mode + '.json'))
    require(value['mode'] == mode and value['run'] == int(os.environ['GITHUB_RUN_ID']) and
            0 <= time.time()-value['verifiedAt'] <= 900, 'Preuve Rules absente ou trop ancienne')


def check_archive_index(backup, index):
    require(set(index) == set(policy.contract()['selected']) and all(isinstance(digest, str)
            and re.fullmatch('[a-f0-9]{64}', digest) is not None
            and policy.sha((backup/'sources'/f'{digest}.zip').read_bytes()) == digest
            for digest in set(index.values())), 'Sauvegarde de retour incomplète')


FINISH_PREFLIGHT_FAILURE_RUN = 53196559363
FINISH_PREFLIGHT_FAILURE_HEAD = '38d682a54afcb0343bb4933daf7954f24ee28b99'


def verify_latest_source_attempt(cycle, latest, run, value, skip):
    if latest['id'] == int(run):
        return
    # This one attempt authenticated neither Google identity and performed
    # no source writes. Resume the original immutable partial receipt only.
    require(latest['id'] == FINISH_PREFLIGHT_FAILURE_RUN and int(run) == FINISH_SOURCE_RUN
            and value['operation'] in ('finish', 'restore')
            and all(value[k] == PREPARATION_FAILURE_REQUEST[k]
                    for k in ('secretVersion', 'maintenanceVersion', 'frozenDataReceiptSha256')),
            'Une publication plus récente existe')
    failed = cycle.gh(f'repos/{REPO}/actions/runs/{FINISH_PREFLIGHT_FAILURE_RUN}')
    require(failed['id'] == FINISH_PREFLIGHT_FAILURE_RUN and failed['head_sha'] == FINISH_PREFLIGHT_FAILURE_HEAD
            and failed['head_branch'] == 'main' and failed['run_attempt'] == 1
            and failed['path'] == WORKFLOW and failed['event'] == 'workflow_dispatch'
            and failed['status'] == 'completed' and failed['conclusion'] == 'failure',
            'Tentative de lecture non authentifiée')
    history = cycle.gh(f'repos/{REPO}/actions/workflows/livepalmes-production-release.yml/runs?branch=main&event=workflow_dispatch&per_page=20')
    rows = [r for r in history['workflow_runs'] if r['id'] != int(skip)]
    require(len(rows) >= 2 and rows[0]['id'] == FINISH_PREFLIGHT_FAILURE_RUN
            and rows[1]['id'] == FINISH_SOURCE_RUN
            and rows[1]['status'] == 'completed' and rows[1]['conclusion'] == 'failure',
            'Historique du transport partiel modifié')
    response = cycle.gh(f'repos/{REPO}/actions/runs/{FINISH_PREFLIGHT_FAILURE_RUN}/jobs?per_page=100')
    jobs = response['jobs']
    source = [j for j in jobs if j['name'] == 'nap_federal_cutover']
    require(response['total_count'] == len(jobs) == 10 and len(source) == 1
            and all(j['status'] == 'completed' and j['conclusion'] == 'skipped' for j in jobs if j not in source),
            'Autre job PROD exécuté')
    job = source[0]
    steps = {s['number']: s for s in job['steps']}
    require(job['id'] == 164733831129 and job['conclusion'] == 'failure'
            and steps.get(7, {}).get('name') == 'Récupérer la tentative et la sauvegarde originales authentifiées'
            and steps[7]['conclusion'] == 'failure' and len(steps) == len(job['steps'])
            and all(steps.get(n, {}).get('status') == 'completed'
                    and steps[n]['conclusion'] == 'skipped' for n in (6, *range(8, 21), *range(22, 27)))
            and all(steps.get(n, {}).get('conclusion') == 'success' for n in range(1, 6)),
            'Arrêt avant les identités et les écritures non attesté')
    artifacts = cycle.gh(f'repos/{REPO}/actions/runs/{FINISH_PREFLIGHT_FAILURE_RUN}/artifacts?per_page=100')
    require(artifacts['total_count'] == 0 and artifacts['artifacts'] == [],
            'Artefact inattendu de la tentative sans écriture')


def previous_attempt(plan, encrypted, stage, run, raw):
    context(os.environ)
    require(str(run).isdigit() and int(run) > 0 and int(run) < int(os.environ['GITHUB_RUN_ID']), 'Run d’origine invalide')
    value = inputs(raw)
    require(value['operation'] in ('restore', 'finalize', 'finish'), 'Récupération hors mode')
    cycle = load('release-cycle.py')
    info = cycle.gh(f'repos/{REPO}/actions/runs/{run}')
    latest = cycle.latest_run_info('livepalmes-production-release.yml', skip=int(os.environ['GITHUB_RUN_ID']))
    verify_latest_source_attempt(cycle, latest, run, value, int(os.environ['GITHUB_RUN_ID']))
    require(info['path'] == WORKFLOW and info['head_branch'] == 'main' and info['run_attempt'] == 1
            and info['status'] == 'completed' and (value['operation'] in ('restore', 'finish') or info['conclusion'] == 'success'),
            'Tentative source non authentifiée')
    cycle.artifact(run, 'release-plan', plan)
    cycle.artifact(run, 'production-code-backup', encrypted)
    artifacts = cycle.gh(f'repos/{REPO}/actions/runs/{run}/artifacts?per_page=100')
    require(artifacts['total_count'] <= 100 and len(artifacts['artifacts']) == artifacts['total_count'],
            'Inventaire de reçus incomplet')
    named = [a for a in artifacts['artifacts'] if a['name'] == 'nap-federal-source-progress']
    if not named and value['operation'] == 'restore' and info['conclusion'] == 'failure':
        # A verified original backup may precede the very first source write.
        # Full fresh identity/config/source comparison in verify_progress must
        # still show zero unrecorded changes before restoring/pinning anything.
        stage.mkdir(parents=True, exist_ok=True)
        write(stage/'progress.json', {})
    else:
        require(len(named) == 1, 'Reçu de progression absent ou ambigu')
        cycle.artifact(run, 'nap-federal-source-progress', stage)
    request = read(plan/'request.json')
    require(request['contractSha256'] == policy.CONTRACT_SHA and request['candidate'] == policy.contract()['candidate'],
            'Tentative hors contrat')
    original = request['napFederalCutoverStage']
    require(all(original[k] == value[k] for k in ('secretVersion', 'maintenanceVersion', 'frozenDataReceiptSha256')),
            'Preuve de gel ou version SQL différente')
    if value['operation'] in ('restore', 'finish'):
        require((stage/'progress.json').is_file(), 'Progression originale indisponible')
        if value['operation'] == 'finish':
            verify_finish_attempt(cycle, info, value, original)
            finish_selection(read(stage/'progress.json'))
    else:
        require((stage/'source-stage.json').is_file(), 'Reçu de transport final absent')


def finalize(plan, stage, result, raw):
    context(os.environ, credentials=True)
    value = inputs(raw); c = policy.contract()
    require(value['operation'] == 'finalize', 'Mode de fermeture du dossier absent')
    assert_rules_receipt(plan, 'restored')
    receipt = read(stage/'source-stage.json'); request = read(plan/'request.json')
    require(receipt['contractSha256'] == policy.CONTRACT_SHA and receipt['state'] in ('closed', 'closed-restored') and
            receipt['frozenDataReceiptSha256'] == value['frozenDataReceiptSha256'] and
            receipt['candidate'] == (c['candidate'] if receipt['state'] == 'closed' else c['productionCommit']),
            'Reçu final de transport incompatible')
    backend = Backend(value['deadlineUtc'], read(plan/'discovered-services.json'))
    state = load('release-cycle.py').snapshot('livepalmes')
    original = read(plan/'prod-before.json')
    require(state['hosting']['version'] == original['hosting']['version'] and
            state['hosting']['message'] == original['hosting']['message'], 'Version Hosting initiale non restaurée')
    rows = policy.select(backend.state.inventory()); expected = {r['name']: r for r in receipt['functions']}
    require(rows.keys() == expected.keys() and all(policy.identity(row) == expected[name] and
            policy.digest(policy.configuration(row)) == receipt['configurations'][name] for name, row in rows.items()),
            'Révisions ou configurations finales différentes')
    def verify_service(service):
        name = service['name'].replace('projects/718081132564/', 'projects/livepalmes/')
        active = backend.metadata(RUN_URL + name)
        iam = backend.metadata(RUN_URL + name + ':getIamPolicy?options.requestedPolicyVersion=3')
        require(active.get('scaling') == service.get('scaling') and active.get('traffic') == service.get('traffic') and
                active.get('invokerIamDisabled', False) == service.get('invokerIamDisabled', False) and
                iam == service['iamPolicy'], 'Capacité, trafic ou IAM non restauré')
    with ThreadPoolExecutor(max_workers=8) as executor:
        list(executor.map(verify_service, read(plan/'discovered-services.json')))
    job = backend.metadata('https://cloudscheduler.googleapis.com/v1/projects/livepalmes/locations/europe-west1/jobs/firebase-schedule-closeDueEngagementCompetitions-europe-west1')
    queue = backend.metadata('https://cloudtasks.googleapis.com/v2/projects/livepalmes/locations/europe-west1/queues/processNapNotificationTask')
    require(job['state'] == 'ENABLED' and queue['state'] == 'RUNNING', 'Traitement automatique non rétabli')
    result.mkdir(exist_ok=True)
    write(result/'production-after.json', {'candidate': receipt['candidate'], 'functions': state['functions'], 'errors': []})
    write(result/'production-hosting-after.json', state['hosting'])
    write(result/'nap-federal-finalization.json', {'candidate': receipt['candidate'], 'stageRun': int(os.environ['RESUME']),
          'contractSha256': policy.CONTRACT_SHA, 'outcome': receipt['state'], 'frozenDataReceiptSha256': value['frozenDataReceiptSha256'],
          'hosting': state['hosting'], 'functions': state['functions'], 'configurations': receipt['configurations']})
    write(plan/'request.json', {'candidate': receipt['candidate'], 'napFederalCutoverFinal': {'stageRun': int(os.environ['RESUME']),
           'contractSha256': policy.CONTRACT_SHA, 'outcome': receipt['state']}})


def preserved_reference(cycle, root, run_id):
    """Use only the authenticated read-only closure as a new release reference."""
    c = policy.contract(); plan = read(root/'production-plan'/'request.json')
    marker = plan['napFederalCutoverFinal']
    require(marker['contractSha256'] == policy.CONTRACT_SHA and marker['outcome'] in ('closed', 'closed-restored'),
            'Clôture fédérale hors contrat')
    out = root/'nap-cutover-finalization'
    cycle.artifact(run_id, 'nap-federal-finalization', out, WORKFLOW)
    receipt = read(out/'nap-federal-finalization.json')
    stage = root/'nap-cutover-stage'
    cycle.artifact(marker['stageRun'], 'nap-federal-source-progress', stage, WORKFLOW)
    source_stage = read(stage/'source-stage.json')
    after = read(root/'production-state/production-after.json')
    hosting = read(root/'production-hosting/production-hosting-after.json')
    expected = {r['name']: r for r in source_stage['functions']}
    observed = {r['name']: r for r in after['functions']}
    require(source_stage['contractSha256'] == receipt['contractSha256'] == policy.CONTRACT_SHA
            and receipt['stageRun'] == marker['stageRun'] and receipt['outcome'] == marker['outcome'] == source_stage['state']
            and plan['candidate'] == after['candidate'] == receipt['candidate'] == source_stage['candidate']
            and after['errors'] == [] and len(expected) == len(observed) == c['functionsCount'] and expected == observed
            and receipt['functions'] == after['functions'] and receipt['configurations'] == source_stage['configurations']
            and receipt['frozenDataReceiptSha256'] == source_stage['frozenDataReceiptSha256']
            and receipt['hosting'] == hosting and hosting['version'] == c['productionHosting']['version'],
            'Clôture fédérale incohérente')
    cycle.write(root/'baseline.json', {'productionRun': run_id, 'productionCommit': receipt['candidate'],
                                     'source': 'verified-publication-artifacts'})
    return {'hosting': hosting, 'functions': sorted(after['functions'], key=lambda row: row['name'])}


if __name__ == '__main__':
    import sys
    operation, *args = sys.argv[1:]
    # All actual source mutations remain gated by the protected main workflow.
    context(os.environ)
    if operation == 'prepare':
        prepare(Path(args[0]), args[1])
    elif operation == 'rules':
        rules(Path(args[0]), args[1])
    elif operation in ('capture', 'apply'):
        (capture if operation == 'capture' else apply)(*(Path(arg) for arg in args))
    elif operation == 'previous':
        previous_attempt(*(Path(arg) for arg in args[:3]), args[3], args[4])
    elif operation == 'finish':
        finish(*(Path(arg) for arg in args[:4]), args[4])
    elif operation == 'restore':
        restore(*(Path(arg) for arg in args[:4]), args[4])
    elif operation == 'finalize':
        finalize(*(Path(arg) for arg in args[:3]), args[3])
    else:
        raise ValueError('Opération fédérale non reconnue')
