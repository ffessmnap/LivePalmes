"""Closed TEST-only source receipt for national Direct attachments."""
import hashlib
import json
from pathlib import Path
import re
import subprocess

ROOT = Path(__file__).resolve().parents[1]
OPTION = 'directAttachments'
CONTRACT_PATH = '.github/releases/evidence/20261202-direct-attachments-test-contract.json'
CONTRACT_SHA256 = 'fd73c6d9dc0df485205c545f745bf62b8102d0e76cb612188c29dc2d30f48e70'
NAMES = frozenset({'manageLivePalmesDirect', 'readNapPublicSwimmer'})
RETAINED_NAME = 'exportNapPublicPage'


def require(condition, message):
    if not condition:
        raise ValueError(message)


def git(*args):
    return subprocess.check_output(['git', *args], cwd=ROOT, text=True, stderr=subprocess.DEVNULL).strip()


def contract():
    raw = (ROOT / CONTRACT_PATH).read_bytes().replace(b'\r\n', b'\n')
    require(hashlib.sha256(raw).hexdigest() == CONTRACT_SHA256, 'Contrat rattachements Direct TEST modifie')
    value = json.loads(raw)
    require(value['schema'] == 2 and value['id'] == 'direct-attachments-test-v2'
            and value['project'] == 'livepalmes-test'
            and value['allowedFunctions'] == sorted(NAMES)
            and set(value['fingerprints']) == NAMES
            and value['retained']['name'] == RETAINED_NAME, 'Perimetre rattachements Direct TEST invalide')
    return value


def manifest(request, run_git=None):
    run_git = run_git or git
    value = contract()
    require(request.get('schema') == 2 and request.get(OPTION) == CONTRACT_SHA256
            and request.get('functions') == value['allowedFunctions']
            and request.get('approval') == value['approval']
            and all(request.get(key) == value[key] for key in ('baselineRun', 'baselineCandidate', 'baselineHosting')),
            'Manifeste ou accord rattachements Direct TEST hors contrat')
    candidate = request.get('candidate', '')
    require(re.fullmatch('[a-f0-9]{40}', str(candidate)), 'Candidat rattachements Direct TEST exact requis')
    run_git('merge-base', '--is-ancestor', value['applicationCommit'], candidate)
    changed = run_git('diff', '--name-only', '--no-renames', value['applicationCommit'], candidate).splitlines()
    require(set(changed) <= set(value['toolingPaths']), 'Application rattachements Direct modifiee apres gel')
    return value


def fingerprints(request, calculate):
    value = manifest(request)
    desired, anchored = calculate(request['candidate']), calculate(value['applicationCommit'])
    require(desired == anchored and desired.get(RETAINED_NAME) == value['retained']['candidateFingerprint']
            and calculate(value['baselineCandidate']).get(RETAINED_NAME) == desired[RETAINED_NAME]
            and all(desired.get(name) == fingerprint
            for name, fingerprint in value['fingerprints'].items()), 'Sources rattachements Direct differentes du candidat teste')
