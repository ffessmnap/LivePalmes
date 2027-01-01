"""Read-only inventory of the exact Firebase NAP migration boundary.

No business endpoint, task payload or secret value is read. Two bounded Cloud Run validation-only requests cannot persist changes.
The returned metadata is evidence for preparation, never a deployment permit.
"""
from concurrent.futures import ThreadPoolExecutor
import copy
import hashlib
import json
from pathlib import Path
import re
import subprocess
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode, urlsplit
from urllib.request import Request, urlopen

PROJECT = 'livepalmes'
NUMBER = '718081132564'
CANDIDATE = '8db17f5ee56fac97b16904340c4521b19267712a'
REGION = 'europe-west1'
PROJECT_PATH = 'projects/' + PROJECT
FUNCTIONS = 'https://cloudfunctions.googleapis.com/v2/' + PROJECT_PATH + '/locations/-/functions'
RUN = 'https://run.googleapis.com/v2/'
RULES = 'https://firebaserules.googleapis.com/v1/'
RESOURCE = 'https://cloudresourcemanager.googleapis.com/v1/' + PROJECT_PATH
SECRET = 'https://secretmanager.googleapis.com/v1/' + PROJECT_PATH + '/secrets/LIVEPALMES_NAP_PASSWORD'
SCHEDULER = 'https://cloudscheduler.googleapis.com/v1/' + PROJECT_PATH + '/locations/' + REGION + '/jobs'
QUEUES = 'https://cloudtasks.googleapis.com/v2/' + PROJECT_PATH + '/locations/' + REGION + '/queues'
EVENTARC = 'https://eventarc.googleapis.com/v1/' + PROJECT_PATH + '/locations/'
HOSTING_PERMS = ('firebaserules.releases.list', 'firebaserules.releases.get', 'firebaserules.releases.update',
                 'firebaserules.rulesets.get', 'firebaserules.rulesets.create', 'firebaserules.rulesets.test',
                 'firebasehosting.sites.get', 'firebasehosting.sites.update')
BACKEND_PERMS = ('cloudfunctions.functions.get', 'cloudfunctions.functions.list', 'cloudfunctions.functions.update',
                 'cloudfunctions.functions.sourceCodeGet', 'cloudfunctions.functions.sourceCodeSet',
                 'run.services.get', 'run.services.list', 'run.services.update',
                 'run.services.getIamPolicy', 'run.services.setIamPolicy',
                 'cloudscheduler.jobs.list', 'cloudscheduler.jobs.get', 'cloudscheduler.jobs.pause',
                 'cloudscheduler.jobs.enable', 'cloudtasks.queues.list', 'cloudtasks.queues.get',
                 'cloudtasks.queues.pause', 'cloudtasks.queues.resume', 'eventarc.triggers.list',
                 'secretmanager.versions.list', 'secretmanager.versions.get', 'secretmanager.versions.add',
                 'secretmanager.versions.access', 'resourcemanager.projects.getIamPolicy')
VALIDATION_SERVICES = tuple(PROJECT_PATH + '/locations/' + REGION + '/services/' + name
                            for name in ('setrolepins', 'syncofficialresulttopublicindex'))
V1_PREFIX = 'https://europe-west1-run.googleapis.com/apis/serving.knative.dev/v1/namespaces/livepalmes/services/'
V1_SERVICE_URLS = {name: V1_PREFIX + name.split('/')[-1] for name in VALIDATION_SERVICES}
HOSTS = {'cloudfunctions.googleapis.com', 'run.googleapis.com', 'firebaserules.googleapis.com',
         'cloudresourcemanager.googleapis.com', 'secretmanager.googleapis.com',
         'cloudscheduler.googleapis.com', 'cloudtasks.googleapis.com', 'eventarc.googleapis.com', 'iam.googleapis.com'}


def digest(row):
    return hashlib.sha256(json.dumps(row, sort_keys=True, separators=(',', ':'), ensure_ascii=False).encode()).hexdigest()


def read_only_transport(token):
    def read(url, body=None):
        if body is None and url in V1_SERVICE_URLS.values():
            request = Request(url, method='GET', headers={'Authorization': 'Bearer ' + token})
            with urlopen(request, timeout=30) as response:
                return json.load(response)
        target = urlsplit(url)
        if (target.scheme != 'https' or target.netloc not in HOSTS or target.fragment
                or not re.search(r'/projects/(?:livepalmes|718081132564)(?:/|:|$)', target.path)
                or ':access' in target.path or '%' in target.path
                or (target.netloc == 'secretmanager.googleapis.com' and not re.fullmatch(
                    r'/v1/projects/livepalmes/secrets/LIVEPALMES_NAP_PASSWORD(?:/versions/(?:latest|[1-9][0-9]*)|:testIamPermissions)', target.path))
                or (body is not None and not target.path.endswith((':testIamPermissions', ':getIamPolicy')))):
            raise ValueError('Observation hors périmètre')
        request = Request(url, method='GET' if body is None else 'POST',
                          data=None if body is None else json.dumps(body).encode(),
                          headers={'Authorization': 'Bearer ' + token, 'Content-Type': 'application/json'})
        with urlopen(request, timeout=30) as response:
            return json.load(response)
    return read


def pages(read, url, key, *, page_size=100, limit=500):
    rows, seen = [], set()
    token = None
    for _ in range(10):
        query = {'pageSize': page_size}
        if token:
            query['pageToken'] = token
        batch = read(url + ('&' if '?' in url else '?') + urlencode(query))
        if batch.get('unreachable'):
            raise ValueError('Inventaire inaccessible')
        rows.extend(batch.get(key, []))
        if len(rows) > limit:
            raise ValueError('Inventaire hors limite')
        token = batch.get('nextPageToken')
        if not token:
            if len({r.get('name') for r in rows}) != len(rows) or any(not r.get('name') for r in rows):
                raise ValueError('Inventaire ambigu')
            return rows
        if token in seen:
            raise ValueError('Pagination répétée')
        seen.add(token)
    raise ValueError('Inventaire incomplet')


def resource(name, kind):
    if not re.fullmatch(r'projects/(?:livepalmes|718081132564)/locations/europe-west1/' + kind + r'/[A-Za-z0-9_-]+', name):
        raise ValueError('Ressource hors périmètre')
    return PROJECT_PATH + '/locations/' + REGION + '/' + kind + '/' + name.split('/')[-1]


def scaling_validation_request(token, name, before):
    """Use the v1 dry-run transport; preserve the service spec and resourceVersion."""
    if name not in VALIDATION_SERVICES or not isinstance(before, dict):
        raise ValueError('Validation de fermeture hors périmètre')
    metadata = before.get('metadata', {})
    if (metadata.get('name') != name.split('/')[-1] or metadata.get('namespace') not in ('livepalmes', '718081132564')
            or not metadata.get('resourceVersion') or any(t.get('tag') for t in before.get('spec', {}).get('traffic', []))):
        raise ValueError('Service ou trafic hors périmètre')
    body = copy.deepcopy(before)
    body['metadata'].setdefault('annotations', {}).update({'run.googleapis.com/scalingMode': 'manual',
                                                           'run.googleapis.com/manualInstanceCount': '0'})
    return Request(V1_SERVICE_URLS[name] + '?dryRun=all', method='PUT', data=json.dumps(body).encode(),
                   headers={'Authorization': 'Bearer ' + token, 'Content-Type': 'application/json'})


def validate_zero_capacity(token, read, name):
    before = read(V1_SERVICE_URLS[name])
    result = {'name': name, 'dryRun': 'all', 'validated': False}
    try:
        with urlopen(scaling_validation_request(token, name, before), timeout=30) as response:
            validated = json.load(response)
        annotations = validated.get('metadata', {}).get('annotations', {})
        result['revisionSpecPreserved'] = validated.get('spec', {}).get('template') == before.get('spec', {}).get('template')
        result['validated'] = (annotations.get('run.googleapis.com/scalingMode') == 'manual'
                               and annotations.get('run.googleapis.com/manualInstanceCount') == '0'
                               and result['revisionSpecPreserved'])
    except (HTTPError, URLError, TimeoutError, ValueError, KeyError) as error:
        result['errorType'] = type(error).__name__
        result['status'] = getattr(error, 'code', None)
    after = read(V1_SERVICE_URLS[name])
    result['unchanged'] = digest(after) == digest(before)
    result['originalRevision'] = before.get('status', {}).get('latestReadyRevisionName')
    if not result['unchanged']:
        raise ValueError('Derive observee lors de la validation sans persistance')
    return result


def snapshot_function(row):
    service = row['serviceConfig']
    build = row['buildConfig']
    labels = row.get('labels', {})
    bindings = [{k: entry[k] for k in ('key', 'secret', 'projectId', 'version') if k in entry}
                for entry in service.get('secretEnvironmentVariables', [])]
    return {
        'name': resource(row['name'], 'functions'), 'state': row['state'], 'environment': row['environment'],
        'revision': service.get('revision'), 'updateTime': row['updateTime'], 'commit': labels.get('livepalmes-commit'),
        'source': build.get('source', {}).get('storageSource'), 'runtime': build.get('runtime'),
        'service': service.get('service'), 'account': service.get('serviceAccountEmail'),
        'ingress': service.get('ingressSettings'), 'secretBindings': bindings,
        'secretVolumeCount': len(service.get('secretVolumes', [])),
        'triggerType': row.get('eventTrigger', {}).get('eventType'),
        'triggerRetryPolicy': row.get('eventTrigger', {}).get('retryPolicy'),
        'configurationSha256': digest({k: row.get(k) for k in ('buildConfig', 'serviceConfig', 'environment', 'eventTrigger', 'labels')}),
        'environmentVariableNames': sorted(service.get('environmentVariables', {})),
    }


def observe(kind, directory, token=None, *, read=None):
    if kind not in ('hosting', 'backend'):
        raise ValueError('Identité inconnue')
    live = read is None
    if live:
        token = token or subprocess.check_output(['gcloud', 'auth', 'print-access-token'], text=True, stderr=subprocess.DEVNULL).strip()
        if not token or '\n' in token:
            raise ValueError('Identité absente')
        read = read_only_transport(token)
    report = {'schema': 1, 'candidate': CANDIDATE, 'project': PROJECT, 'kind': kind,
              'readOnly': True, 'productionModified': False, 'businessInvocations': 0,
              'secretPayloadReads': 0, 'errors': {}, 'observations': {}}
    o, errors = report['observations'], report['errors']

    def collect(key, action):
        try:
            o[key] = action()
        except (HTTPError, URLError, TimeoutError, ValueError, TypeError, KeyError) as error:
            errors[key] = {'type': type(error).__name__, 'status': getattr(error, 'code', None)}

    def permissions(url, expected):
        value = set(read(url + ':testIamPermissions', {'permissions': list(expected)}).get('permissions', []))
        return {'granted': sorted(value & set(expected)), 'missing': sorted(set(expected) - value)}

    collect('projectPermissions', lambda: permissions(RESOURCE, HOSTING_PERMS if kind == 'hosting' else BACKEND_PERMS))
    if kind == 'hosting':
        def releases():
            found = pages(read, RULES + PROJECT_PATH + '/releases', 'releases', limit=100)
            result = []
            for row in found:
                name, ruleset = row['name'], row['rulesetName']
                if not re.fullmatch(r'projects/(?:livepalmes|718081132564)/releases/(?:cloud\.firestore(?:/[^/]+)?|firebase\.storage/[^/]+)', name):
                    continue
                if not re.fullmatch(r'projects/(?:livepalmes|718081132564)/rulesets/[A-Za-z0-9_-]+', ruleset):
                    raise ValueError('Ruleset hors périmètre')
                source = read(RULES + ruleset)['source']['files']
                if not source or not all(isinstance(f.get('content'), str) for f in source):
                    raise ValueError('Source Rules absente')
                result.append({'name': name, 'rulesetName': ruleset, 'updateTime': row.get('updateTime'),
                               'source': source, 'sourceSha256': digest(source)})
            return result
        collect('rulesReleases', releases)
        # A scoped GET can be allowed even when the project-wide list is denied.
        def known_storage():
            name = PROJECT_PATH + '/releases/firebase.storage/livepalmes.firebasestorage.app'
            row = read(RULES + name)
            ruleset = row['rulesetName']
            if not re.fullmatch(r'projects/(?:livepalmes|718081132564)/rulesets/[A-Za-z0-9_-]+', ruleset):
                raise ValueError('Ruleset hors périmètre')
            source = read(RULES + ruleset)['source']['files']
            return {'name': row['name'], 'rulesetName': ruleset, 'updateTime': row.get('updateTime'),
                    'source': source, 'sourceSha256': digest(source)}
        if not any('/releases/firebase.storage/' in r['name'] for r in o.get('rulesReleases', [])):
            collect('knownStorageRelease', known_storage)
    else:
        collect('functions', lambda: [snapshot_function(r) for r in pages(read, FUNCTIONS, 'functions', page_size=500)])
        def runtime_accounts():
            accounts = {f['account'] for f in o['functions'] if any(b.get('key') == 'LIVEPALMES_NAP_PASSWORD' for b in f['secretBindings'])}
            if not accounts or len(accounts) > 10 or any(not re.fullmatch(r'[A-Za-z0-9._+-]+@[A-Za-z0-9.-]+', str(a)) for a in accounts):
                raise ValueError('Comptes SQL inconnus')
            return [{'account': a, **permissions('https://iam.googleapis.com/v1/' + PROJECT_PATH + '/serviceAccounts/' + a,
                                                ('iam.serviceAccounts.actAs',))} for a in sorted(accounts)]
        collect('runtimeAccounts', runtime_accounts)
        def run_services():
            rows = pages(read, RUN + PROJECT_PATH + '/locations/' + REGION + '/services', 'services')
            expected = {resource(r['service'], 'services') for r in o.get('functions', [])}
            named = {resource(r['name'], 'services'): r for r in rows}
            if len(named) != len(rows) or not expected or not expected <= named.keys():
                raise ValueError('Correspondance Functions/Run absente')
            def inspect(row):
                name = resource(row['name'], 'services')
                item = {'name': name, 'ingress': row.get('ingress'), 'invokerIamDisabled': row.get('invokerIamDisabled', False),
                        'traffic': row.get('traffic', []), 'trafficStatuses': row.get('trafficStatuses', []),
                        'latestReadyRevision': row.get('latestReadyRevision'), 'etag': row.get('etag'),
                        'scaling': row.get('scaling'), 'revisionScaling': row.get('template', {}).get('scaling')}
                try:
                    item['iamPolicy'] = read(RUN + name + ':getIamPolicy?options.requestedPolicyVersion=3')
                except (HTTPError, URLError, TimeoutError) as error:
                    item['iamPolicyError'] = {'type': type(error).__name__, 'status': getattr(error, 'code', None)}
                missing = set(o.get('projectPermissions', {}).get('missing', BACKEND_PERMS))
                requested = sorted(missing & {'run.services.getIamPolicy', 'run.services.setIamPolicy', 'run.services.update'})
                if requested:
                    try:
                        item['scopedPermissions'] = permissions(RUN + name, requested)
                    except (HTTPError, URLError, TimeoutError) as error:
                        item['permissionError'] = {'type': type(error).__name__, 'status': getattr(error, 'code', None)}
                return item
            with ThreadPoolExecutor(max_workers=8) as pool:
                services = list(pool.map(inspect, [named[n] for n in sorted(expected)]))
            return {'functionsServices': services, 'otherServices': sorted(named.keys() - expected)}
        collect('runServices', run_services)
        if live:
            collect('zeroCapacityValidation', lambda: [validate_zero_capacity(token, read, n) for n in VALIDATION_SERVICES])
        def project_iam():
            policy = read(RESOURCE + ':getIamPolicy', {'options': {'requestedPolicyVersion': 3}})
            return {'sha256': digest(policy), 'publicBindings': [
                {'role': b['role'], 'members': sorted(set(b.get('members', [])) & {'allUsers', 'allAuthenticatedUsers'}),
                 'condition': b.get('condition')}
                for b in policy.get('bindings', []) if set(b.get('members', [])) & {'allUsers', 'allAuthenticatedUsers'}]}
        collect('projectIam', project_iam)
        collect('projectParent', lambda: {'parent': read(RESOURCE).get('parent')})
        def scheduler_row(r):
            return {'name': resource(r['name'], 'jobs'), 'state': r.get('state'), 'schedule': r.get('schedule'),
                    'timeZone': r.get('timeZone'), 'configurationSha256': digest(r)}
        collect('scheduler', lambda: [scheduler_row(r) for r in pages(read, SCHEDULER, 'jobs')])
        if 'scheduler' not in o:
            collect('knownSchedulerJob', lambda: scheduler_row(read(SCHEDULER + '/firebase-schedule-closeDueEngagementCompetitions-europe-west1')))
        def queue_row(r):
            return {'name': resource(r['name'], 'queues'), 'state': r.get('state'), 'rateLimits': r.get('rateLimits'),
                    'retryConfig': r.get('retryConfig'), 'configurationSha256': digest(r)}
        collect('queues', lambda: [queue_row(r) for r in pages(read, QUEUES, 'queues')])
        if 'queues' not in o:
            collect('knownQueue', lambda: queue_row(read(QUEUES + '/processNapNotificationTask')))
        queue_names = [q['name'] for q in o.get('queues', [])] or [PROJECT_PATH + '/locations/' + REGION + '/queues/processNapNotificationTask']
        collect('queuePermissions', lambda: [{'name': n, **permissions('https://cloudtasks.googleapis.com/v2/' + n,
                          ('cloudtasks.queues.get', 'cloudtasks.queues.pause', 'cloudtasks.queues.resume'))} for n in queue_names])
        for region in ('eur3', REGION):
            collect('eventarc-' + region, lambda region=region: [
                {'name': r['name'], 'destination': r.get('destination'), 'serviceAccount': r.get('serviceAccount'),
                 'configurationSha256': digest(r)} for r in pages(read, EVENTARC + region + '/triggers', 'triggers')])
        def secret_metadata():
            row = read(SECRET + '/versions/latest')
            if not re.fullmatch(r'projects/(?:livepalmes|718081132564)/secrets/LIVEPALMES_NAP_PASSWORD/versions/[1-9][0-9]*', row['name']):
                raise ValueError('Version du secret inconnue')
            refs = {b.get('version') for f in o.get('functions', []) for b in f['secretBindings']
                    if b.get('secret') == 'LIVEPALMES_NAP_PASSWORD'}
            if any(not isinstance(v, str) or not re.fullmatch(r'latest|[1-9][0-9]*', v) for v in refs) or len(refs) > 20:
                raise ValueError('Versions de liaison inconnues')
            fixed = [read(SECRET + '/versions/' + v) for v in sorted(refs - {'latest'})]
            return {'name': row['name'], 'state': row.get('state'), 'createTime': row.get('createTime'),
                    'explicitVersions': [{'name': v['name'], 'state': v.get('state')} for v in fixed],
                    'permissions': permissions(SECRET, ('secretmanager.versions.get', 'secretmanager.versions.add',
                                                         'secretmanager.versions.access'))}
        collect('napSecretMetadata', secret_metadata)
    policy_failures = [s['name'] for s in o.get('runServices', {}).get('functionsServices', []) if 'iamPolicyError' in s or 'permissionError' in s]
    if policy_failures:
        report['runServicesWithIncompleteObservation'] = policy_failures
    validation_failures = [v['name'] for v in o.get('zeroCapacityValidation', []) if not v['validated'] or not v['unchanged']]
    report['nonPersistingValidationFailures'] = validation_failures
    report['observationComplete'] = not errors and not policy_failures and not validation_failures
    # Capability results are informative, never permission to execute a cutover.
    path = Path(directory) / ('production-discovery-migration-' + kind + '.json')
    path.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding='utf-8')
    return {'file': path.name, 'sha256': hashlib.sha256(path.read_bytes()).hexdigest(),
            'observationComplete': report['observationComplete'], 'errors': sorted(errors)}

