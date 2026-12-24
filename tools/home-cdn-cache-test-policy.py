"""Bound the approved TEST-only home cache change to the existing public reader."""
import hashlib
import json
from pathlib import Path
import re
import subprocess

ROOT = Path(__file__).resolve().parents[1]
OPTION = 'homeCdnCache'
CONTRACT_PATH = '.github/releases/evidence/20261224-home-cdn-cache-test-contract.json'
CONTRACT_SHA256 = 'c2725bb464d292f866700a89c0a8783203fec5168849d54141b8994432126ecf'
INDEX = 'functions/index.js'
FUNCTIONS = ['readNapPublicSwimmer']


def require(condition, message):
    if not condition:
        raise ValueError(message)


def git(*args):
    return subprocess.check_output(['git', *args], cwd=ROOT, text=True).strip()


def contract():
    raw = (ROOT / CONTRACT_PATH).read_bytes().replace(b'\r\n', b'\n')
    require(hashlib.sha256(raw).hexdigest() == CONTRACT_SHA256, 'Contrat cache accueil TEST modifie')
    value = json.loads(raw)
    require(value['schema'] == 2 and value['id'] == 'home-cdn-cache-test-v1'
            and value['project'] == 'livepalmes-test' and value['allowedFunctions'] == FUNCTIONS
            and set(value['fingerprints']) == set(FUNCTIONS)
            and value['retained']['name'] == 'exportNapPublicPage', 'Perimetre cache accueil TEST invalide')
    return value


def manifest(request, run_git=None):
    value = contract()
    require(request.get('schema') == 2 and request.get(OPTION) == CONTRACT_SHA256
            and request.get('functions') == FUNCTIONS
            and all(request.get(key) == value[key] for key in ('baselineRun', 'baselineCandidate', 'baselineHosting', 'approval')),
            'Manifeste ou accord cache accueil TEST hors contrat')
    candidate = request.get('candidate', '')
    require(re.fullmatch('[a-f0-9]{40}', str(candidate)), 'Candidat cache accueil TEST exact requis')
    run_git = run_git or git
    run_git('merge-base', '--is-ancestor', value['applicationCommit'], candidate)
    changed = run_git('diff', '--name-only', '--no-renames', value['applicationCommit'], candidate).splitlines()
    require(set(changed) <= set(value['toolingPaths']), 'Application cache accueil modifiee apres gel')
    return value


def check_sources(request, paths, policy, run_git, calculate):
    value = manifest(request, run_git)
    baseline, application, candidate = value['baselineCandidate'], value['applicationCommit'], request['candidate']
    require(run_git('rev-parse', baseline + ':' + INDEX) == value['indexBefore']
            and run_git('rev-parse', candidate + ':' + INDEX) == value['indexAfter'],
            'Routage cache accueil different du changement autorise')
    for name in policy.PROTECTED:
        if name != INDEX:
            require(run_git('rev-parse', baseline + ':' + name) == run_git('rev-parse', application + ':' + name),
                    'Configuration hors contrat accueil : ' + name)
    policy.source_paths(application, candidate, paths, run_git)
    before, desired = calculate(baseline), calculate(candidate)
    require(desired == calculate(application) and set(before) == set(desired)
            and sorted(name for name in desired if before[name] != desired[name]) == FUNCTIONS
            and desired['readNapPublicSwimmer'] == value['fingerprints']['readNapPublicSwimmer']
            and desired['exportNapPublicPage'] == value['retained']['candidateFingerprint'],
            'Empreintes cache accueil differentes du candidat autorise')
