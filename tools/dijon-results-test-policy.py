"""Exact TEST source contract for the reviewed Dijon results archive."""
import hashlib
import json
from pathlib import Path
import re
import subprocess

ROOT = Path(__file__).resolve().parents[1]
OPTION = 'dijonResults'
CONTRACT_PATH = '.github/releases/evidence/20261213-dijon-results-test-contract.json'
CONTRACT_SHA256 = 'a0dba3a521d3d484590ae40410c9fb8e45788502c9959434235e472894bb89aa'


def require(condition, message):
    if not condition:
        raise ValueError(message)


def git(*args):
    return subprocess.check_output(['git', *args], cwd=ROOT, text=True).strip()


def contract():
    raw = (ROOT / CONTRACT_PATH).read_bytes().replace(b'\r\n', b'\n')
    require(hashlib.sha256(raw).hexdigest() == CONTRACT_SHA256, 'Contrat Dijon TEST modifié')
    return json.loads(raw)


def manifest(request):
    value = contract()
    require(request.get('schema') == 2 and request.get(OPTION) == CONTRACT_SHA256
            and request.get('functions') == value['allowedFunctions']
            and all(request.get(k) == value[k] for k in ('baselineRun', 'baselineCandidate', 'baselineHosting', 'approval')),
            'Manifeste Dijon hors contrat TEST')
    candidate = request.get('candidate', '')
    require(re.fullmatch('[a-f0-9]{40}', candidate), 'Candidat TEST exact requis')
    git('merge-base', '--is-ancestor', value['applicationCommit'], candidate)
    paths = git('diff', '--name-only', '--no-renames', value['applicationCommit'], candidate).splitlines()
    require(set(paths) <= set(value['toolingPaths']), 'Application modifiée depuis le contrat Dijon')
    return value


def fingerprints(request, calculate):
    value = manifest(request)
    desired = calculate(request['candidate'])
    baseline = calculate(value['baselineCandidate'])
    require(desired == calculate(value['applicationCommit']) and set(desired) == set(baseline)
            and {n: h for n, h in desired.items() if h != baseline[n]} == value['fingerprints']
            and desired.get(value['retained']['name']) == value['retained']['candidateFingerprint'],
            'Dépendances de Dijon différentes du contrat TEST')
