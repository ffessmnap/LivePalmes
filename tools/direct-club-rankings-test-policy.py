"""Closed TEST-only sources and labels for Direct club rankings."""
import hashlib
import json
from pathlib import Path
import re
import subprocess

ROOT = Path(__file__).resolve().parents[1]
OPTION = 'directClubRankings'
CONTRACT_PATH = '.github/releases/evidence/20261204-direct-club-rankings-test-contract.json'
CONTRACT_SHA256 = 'f005095df3a905fdd089338ad92e958a7a71792f7412f12c7ad492d298af56d6'
NAMES = frozenset({'manageLivePalmesDirect', 'readNapPublicSwimmer'})
RETAINED_NAME = 'exportNapPublicPage'


def require(condition, message):
    if not condition:
        raise ValueError(message)


def git(*args):
    return subprocess.check_output(['git', *args], cwd=ROOT, text=True, stderr=subprocess.DEVNULL).strip()


def contract():
    raw = (ROOT / CONTRACT_PATH).read_bytes().replace(b'\r\n', b'\n')
    require(hashlib.sha256(raw).hexdigest() == CONTRACT_SHA256, 'Contrat classements clubs TEST modifie')
    value = json.loads(raw)
    require(value['schema'] == 2 and value['id'] == 'direct-club-rankings-test-v2'
            and value['project'] == 'livepalmes-test' and value['allowedFunctions'] == sorted(NAMES)
            and set(value['fingerprints']) == NAMES and value['retained']['name'] == RETAINED_NAME,
            'Perimetre classements clubs TEST invalide')
    return value


def manifest(request, run_git=None):
    run_git = run_git or git
    value = contract()
    require(request.get('schema') == 2 and request.get(OPTION) == CONTRACT_SHA256
            and request.get('functions') == value['allowedFunctions']
            and request.get('approval') == value['approval']
            and all(request.get(key) == value[key] for key in ('baselineRun', 'baselineCandidate', 'baselineHosting')),
            'Manifeste ou accord classements clubs TEST hors contrat')
    candidate = request.get('candidate', '')
    require(re.fullmatch('[a-f0-9]{40}', str(candidate)), 'Candidat classements clubs TEST exact requis')
    run_git('merge-base', '--is-ancestor', value['applicationCommit'], candidate)
    changed = run_git('diff', '--name-only', '--no-renames', value['applicationCommit'], candidate).splitlines()
    require(set(changed) <= set(value['toolingPaths']), 'Application classements clubs modifiee apres gel')
    return value


def fingerprints(request, calculate):
    value = manifest(request)
    desired = calculate(request['candidate'])
    anchored = calculate(value['applicationCommit'])
    baseline = calculate(value['baselineCandidate'])
    require(desired == anchored and set(anchored) == set(baseline)
            and {name for name in anchored if anchored[name] != baseline[name]} == NAMES
            and anchored.get(RETAINED_NAME) == value['retained']['candidateFingerprint']
            and all(anchored.get(name) == digest for name, digest in value['fingerprints'].items()),
            'Sources classements clubs differentes du candidat TEST convenu')
