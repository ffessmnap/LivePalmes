"""Bound the TEST history transport to the reviewed two existing functions."""
import hashlib
import json
from pathlib import Path
import re
import subprocess

ROOT = Path(__file__).resolve().parents[1]
OPTION = 'historyArchive'
CONTRACT_PATH = '.github/releases/evidence/20261129-history-test-contract.json'
CONTRACT_SHA256 = '27f192c04e768e29fc014bf5906c186cfe7285f574c4ed38b0474fc427cb9e8d'
INDEX = 'functions/index.js'
FUNCTIONS = ['exportNapPublicPage', 'readNapPublicSwimmer']
WORKFLOW = '.github/workflows/livepalmes-test-mail-sources.yml'
REPOSITORY = 'ffessmnap/LivePalmes'


def require(condition, message):
    if not condition:
        raise ValueError(message)


def git(*args):
    return subprocess.check_output(['git', *args], cwd=ROOT, text=True).strip()


def contract():
    raw = (ROOT / CONTRACT_PATH).read_bytes().replace(b'\r\n', b'\n')
    require(hashlib.sha256(raw).hexdigest() == CONTRACT_SHA256, 'Contrat historique TEST modifié')
    value = json.loads(raw)
    require(value['project'] == 'livepalmes-test' and value['id'] == 'history-archive-test-v1'
            and value['allowedFunctions'] == FUNCTIONS and set(value['fingerprints']) == set(FUNCTIONS),
            'Périmètre historique TEST invalide')
    return value


def manifest(request, run_git=None):
    value = contract()
    require(request.get('schema') == 2 and request.get(OPTION) == CONTRACT_SHA256
            and request.get('functions') == FUNCTIONS
            and all(request.get(key) == value[key] for key in ('baselineRun', 'baselineCandidate', 'baselineHosting', 'approval')),
            'Manifeste ou accord historique TEST hors contrat')
    candidate = request.get('candidate')
    require(re.fullmatch('[0-9a-f]{40}', str(candidate)), 'Commit TEST exact requis')
    run_git = run_git or git
    run_git('merge-base', '--is-ancestor', value['applicationCommit'], candidate)
    changed = run_git('diff', '--name-only', '--no-renames', value['applicationCommit'], candidate).splitlines()
    require(set(changed) <= set(value['toolingPaths']), 'Application historique modifiée après le gel')
    return value


def check_sources(request, paths, policy, run_git, calculate):
    value = manifest(request, run_git)
    baseline, application, candidate = value['baselineCandidate'], value['applicationCommit'], request['candidate']
    require(run_git('rev-parse', baseline + ':' + INDEX) == value['indexBefore']
            and run_git('rev-parse', candidate + ':' + INDEX) == value['indexAfter'],
            'Routage historique différent du changement autorisé')
    for name in policy.PROTECTED:
        if name != INDEX:
            require(run_git('rev-parse', baseline + ':' + name) == run_git('rev-parse', application + ':' + name),
                    'Configuration hors contrat historique : ' + name)
    policy.source_paths(application, candidate, paths, run_git)
    desired = calculate(candidate)
    require(desired == calculate(application)
            and all(desired.get(name) == value['fingerprints'][name] for name in FUNCTIONS),
            'Empreintes différentes du candidat historique autorisé')


def after_previous_sources(request, before, directory, api):
    prior = contract().get('previousSources')
    if not prior:
        return before
    target = Path(directory) / 'previous-history-sources'
    source = api.artifact(prior['run'], 'test-backend-proof', target, WORKFLOW)
    require(source.get('event') == 'workflow_dispatch' and source.get('head_branch') == 'main'
            and source.get('path') == WORKFLOW and source.get('run_attempt') == 1 and source.get('conclusion') == 'success'
            and source.get('head_sha') == prior['candidate']
            and all(source.get(key, {}).get('full_name') == REPOSITORY for key in ['repository','head_repository']),
            'Lancement source précédent non authentifié')
    raw = (target / 'test-backend-proof.json').read_bytes()
    require(hashlib.sha256(raw).hexdigest() == prior['proofSha256'], 'Reçu source précédent différent')
    proof = json.loads(raw)
    require(proof['candidate'] == prior['candidate'] and proof['baselineRun'] == request['baselineRun']
            and proof['selected'] == FUNCTIONS and proof['currentTestState']['hosting'] == before['hosting']
            and all(proof.get(key) is True for key in ['configurationsUnchanged','otherFunctionsUnchanged','hostingUnchanged']),
            'Reçu source précédent hors reprise historique')
    replaced = {row['name']: row for row in proof['state']['functions']}
    require(sorted(name.split('/')[-1] for name in replaced) == FUNCTIONS
            and set(replaced) <= {row['name'] for row in before['functions']}
            and all(row['commit'] == prior['candidate'] and row['state'] == 'ACTIVE' for row in replaced.values()),
            'Révisions précédentes hors des deux fonctions historiques')
    merged = {**before, 'functions': [replaced.get(row['name'], row) for row in before['functions']]}
    require(merged == proof['currentTestState'], 'Dérive hors des deux fonctions historiques')
    return merged
