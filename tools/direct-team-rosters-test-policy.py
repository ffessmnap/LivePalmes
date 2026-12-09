"""Closed TEST-only sources and labels for Direct team rosters."""
import hashlib
import json
from pathlib import Path
import re
import subprocess

ROOT = Path(__file__).resolve().parents[1]
OPTION = 'directTeamRosters'
CONTRACT_PATH = '.github/releases/evidence/20261209-direct-team-rosters-test-contract.json'
CONTRACT_SHA256 = '6a2d311b1efe4eeeac3d057ffcc3c0cb4171b77d4a935fc98b546fdaf1e94360'
NAMES = frozenset({'manageLivePalmesDirect', 'readNapPublicSwimmer'})
RETAINED_NAME = 'exportNapPublicPage'


def require(condition, message):
    if not condition:
        raise ValueError(message)


def git(*args):
    return subprocess.check_output(['git', *args], cwd=ROOT, text=True, stderr=subprocess.DEVNULL).strip()


def contract():
    raw = (ROOT / CONTRACT_PATH).read_bytes().replace(b'\r\n', b'\n')
    require(hashlib.sha256(raw).hexdigest() == CONTRACT_SHA256, 'Contrat equipes engagees TEST modifie')
    value = json.loads(raw)
    require(value['schema'] == 2 and value['id'] == 'direct-team-rosters-test-v2'
            and value['project'] == 'livepalmes-test' and value['allowedFunctions'] == sorted(NAMES)
            and set(value['fingerprints']) == NAMES and value['retained']['name'] == RETAINED_NAME,
            'Perimetre equipes engagees TEST invalide')
    return value


def manifest(request, run_git=None):
    run_git = run_git or git
    value = contract()
    require(request.get('schema') == 2 and request.get(OPTION) == CONTRACT_SHA256
            and request.get('functions') == value['allowedFunctions']
            and request.get('approval') == value['approval']
            and all(request.get(key) == value[key] for key in ('baselineRun', 'baselineCandidate', 'baselineHosting')),
            'Manifeste ou accord equipes engagees TEST hors contrat')
    candidate = request.get('candidate', '')
    require(re.fullmatch('[a-f0-9]{40}', str(candidate)), 'Candidat equipes engagees TEST exact requis')
    run_git('merge-base', '--is-ancestor', value['applicationCommit'], candidate)
    changed = run_git('diff', '--name-only', '--no-renames', value['applicationCommit'], candidate).splitlines()
    require(set(changed) <= set(value['toolingPaths']), 'Application equipes engagees modifiee apres gel')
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
            'Sources equipes engagees differentes du candidat TEST convenu')
