"""Closed TEST-only source deployment for WinPalme Masters relay categories."""
import hashlib
import json
from pathlib import Path
import re
import subprocess

ROOT = Path(__file__).resolve().parents[1]
OPTION = 'winpalmeMastersRelays'
CONTRACT_PATH = '.github/releases/evidence/20261204-winpalme-masters-relays-test-contract.json'
CONTRACT_SHA256 = 'bb6c7440b115d523abbdd7a964ebb73f4c57c6af5dafbddfb9e0c1857e2e4b84'
NAMES = frozenset({'closeDueEngagementCompetitions', 'processNapCompetitionNotifications', 'processNapNotificationTask'})
ORDINARY = frozenset({'generateEngagementCompetitionTxtExport', 'grantEngagementQualificationException',
                      'notifyEngagementCompetitionDocuments', 'processEngagementQualificationJob',
                      'updateEngagementCompetition'})


def require(condition, message):
    if not condition:
        raise ValueError(message)


def git(*args):
    return subprocess.check_output(['git', *args], cwd=ROOT, text=True).strip()


def contract():
    raw = (ROOT / CONTRACT_PATH).read_bytes().replace(b'\r\n', b'\n')
    require(hashlib.sha256(raw).hexdigest() == CONTRACT_SHA256, 'Contrat relais Masters WinPalme TEST modifie')
    value = json.loads(raw)
    require(value['schema'] == 1 and value['id'] == 'winpalme-masters-relays-test-v1'
            and value['project'] == 'livepalmes-test'
            and value['allowedFunctions'] == sorted(NAMES) and value['ordinaryFunctions'] == sorted(ORDINARY)
            and set(value['fingerprints']) == NAMES | ORDINARY
            and value['retained']['name'] == 'exportNapPublicPage', 'Perimetre relais Masters WinPalme TEST invalide')
    return value


def manifest(request):
    value = contract()
    require(request.get('schema') == 2 and request.get(OPTION) == CONTRACT_SHA256
            and request.get('functions') == value['allowedFunctions'] and request.get('approval') == value['approval']
            and all(request.get(key) == value[key] for key in ('baselineRun', 'baselineCandidate', 'baselineHosting')),
            'Manifeste relais Masters WinPalme TEST hors contrat')
    candidate = request.get('candidate', '')
    require(re.fullmatch('[a-f0-9]{40}', str(candidate)), 'Candidat relais Masters WinPalme TEST exact requis')
    git('merge-base', '--is-ancestor', value['applicationCommit'], candidate)
    changed = git('diff', '--name-only', '--no-renames', value['applicationCommit'], candidate).splitlines()
    require(set(changed) <= set(value['toolingPaths']), 'Application relais Masters WinPalme modifiee apres gel')
    return value


def fingerprints(request, calculate):
    value = manifest(request)
    desired = calculate(request['candidate'])
    baseline = calculate(value['baselineCandidate'])
    retained = value['retained']
    require(desired == calculate(value['applicationCommit']) and set(desired) == set(baseline)
            and {name for name in desired if desired[name] != baseline[name]} == NAMES | ORDINARY
            and all(desired.get(name) == digest for name, digest in value['fingerprints'].items())
            and desired.get(retained['name']) == retained['candidateFingerprint'],
            'Dependances du lot relais Masters WinPalme differentes du lot ferme')
