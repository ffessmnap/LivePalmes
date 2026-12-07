"""TEST release for decision confirmations and club recap recipients."""
from copy import deepcopy
import hashlib
import json
from pathlib import Path
import re
import subprocess

ROOT = Path(__file__).resolve().parents[1]
CONTRACT = ROOT / '.github/releases/evidence/20261207-decision-recap-test-contract.json'
DIGEST = 'ca9b6cb9808436021fe7e77782ca7edcad87a359016db279766c24cae6665d40'
TARGET = 'resolveEngagementSwimmerChangeRequest'
REFERENCE = 'processNapNotificationTask'
PREFIX = 'projects/livepalmes-test/locations/europe-west1/functions/'
SMTP = {'LIVEPALMES_SMTP_HOST', 'LIVEPALMES_SMTP_PORT', 'LIVEPALMES_SMTP_USER',
        'LIVEPALMES_SMTP_PASS', 'LIVEPALMES_SMTP_SECURE', 'LIVEPALMES_MAIL_FROM'}


def require(condition, message):
    if not condition:
        raise ValueError(message)


def contract():
    raw = CONTRACT.read_bytes().replace(b'\r\n', b'\n')
    require(hashlib.sha256(raw).hexdigest() == DIGEST, 'Contrat TEST des confirmations modifié')
    return json.loads(raw)


def manifest(request):
    c = contract()
    require(request.get('decisionRecap') == DIGEST and request.get('schema') == 2
            and request['functions'] == c['allowedFunctions']
            and all(request[k] == c[k] for k in ('approval', 'baselineRun', 'baselineCandidate', 'baselineHosting')),
            'Manifeste TEST des confirmations hors contrat')
    candidate = request['candidate']
    require(re.fullmatch('[a-f0-9]{40}', candidate), 'Candidat TEST invalide')
    subprocess.run(['git', 'merge-base', '--is-ancestor', c['applicationCommit'], candidate], cwd=ROOT, check=True)
    paths = subprocess.check_output(['git', 'diff', '--name-only', '--no-renames', c['applicationCommit'], candidate], cwd=ROOT, text=True)
    require(set(paths.splitlines()) <= set(c['toolingPaths']), 'Application modifiée depuis le contrat TEST')
    return c


def check_sources(request, paths, policy, cycle):
    c = manifest(request)
    candidate, base = request['candidate'], c['baselineCandidate']
    # The sealed application commit contains the resolver declaration change.
    policy.source_paths(c['applicationCommit'], candidate, paths, cycle.git)
    # The same sealed commit removes this mail sender from the ordinary TEST lot.
    for path in set(policy.PROTECTED) - {'functions/index.js', 'tools/firebase-test-backend-lots.js'}:
        require(cycle.git('rev-parse', base+':'+path) == cycle.git('rev-parse', candidate+':'+path),
                'Configuration TEST hors contrat : '+path)
    desired, old = map(cycle.test_backend_fingerprints, [candidate, base])
    require(desired == cycle.test_backend_fingerprints(c['applicationCommit']) and set(old) == set(desired)
            and {n: h for n, h in desired.items() if old[n] != h} == c['fingerprints'],
            'Sélection des fonctions mail TEST différente')


def expected(before):
    rows = {f['name']: f for f in before}
    original = rows[PREFIX+TARGET]
    target = deepcopy(original)
    reference = rows[PREFIX+REFERENCE]['serviceConfig']
    config = target['serviceConfig']
    require(config.get('serviceAccountEmail') and config['serviceAccountEmail'] == reference.get('serviceAccountEmail'),
            'Compte de service SMTP TEST différent du résolveur')
    def checked(items, keys):
        require(len(items) == len(keys) and {v['key'] for v in items} == keys
                and all(v.get('secret') == v['key'] and str(v.get('projectId')) in {'livepalmes-test', '206080168534'}
                        and re.fullmatch('latest|[1-9][0-9]*', str(v.get('version'))) for v in items),
                'Liaisons TEST absentes, ambiguës ou externes')
        return items
    nap = checked(config.get('secretEnvironmentVariables', []), {'LIVEPALMES_NAP_PASSWORD'})
    refs = checked([v for v in reference.get('secretEnvironmentVariables', []) if v['key'] in SMTP], SMTP)
    config['secretEnvironmentVariables'] = nap + refs
    return [target if f is original else f for f in before]


def update(state, source_patch, previous, planned, source, sha):
    name = previous['name']
    current = state.request(state.API+name)
    filters = current.get('eventTrigger', {}).get('eventFilters')
    if filters is not None:
        current['eventTrigger']['eventFilters'] = sorted(filters, key=lambda x: json.dumps(x, sort_keys=True))
    require(current == previous, 'Dérive avant mise à jour TEST : '+name)
    body = source_patch(previous, source, sha)
    mask = 'build_config.source,labels'
    if name == PREFIX+TARGET:
        body['serviceConfig'] = {'secretEnvironmentVariables': planned['serviceConfig']['secretEnvironmentVariables']}
        mask += ',service_config.secret_environment_variables'
    state.wait_operation(state.request(state.API+name+'?updateMask='+mask, 'PATCH', body))


def receipt():
    return {'smtpBindingsAdded': {TARGET: sorted(SMTP)}, 'otherConfigurationsUnchanged': True,
            'operationalControls': 'not-requested'}


def publish(mode, request, directory, candidate, standard, module):
    # Use the grouped transport because these consumers have distinct bindings.
    grouped = standard.shared
    grouped.ALLOWED = frozenset(request['functions'])
    entry = {**standard.contract(), '_contractSha256': standard.CONTRACT_SHA256}
    grouped.contract = lambda release: entry
    grouped.guard = standard.guard
    grouped.baseline = standard.baseline
    grouped.select = standard.select
    grouped.main(mode, 'standard', directory, candidate, binding_policy=module)
    if mode == 'verify':
        path = Path(directory)/'test-backend-proof.json'
        proof = grouped.cycle.read(path)
        proof.update(standardManifest=request, baselineRun=request['baselineRun'])
        grouped.cycle.write(path, proof)
