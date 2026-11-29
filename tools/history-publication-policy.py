"""Bound TEST and PROD history publication to the frozen public reader and its approved archive."""
import gzip
import hashlib
import io
import json
from pathlib import Path
import re
from urllib.request import Request, urlopen

from importlib.util import module_from_spec, spec_from_file_location

ROOT = Path(__file__).resolve().parents[1]
spec = spec_from_file_location('history_publication_v2', ROOT/'tools/standard-source-policy-v2.py')
v2 = module_from_spec(spec)
spec.loader.exec_module(v2)

CONTRACT_PATH = '.github/releases/evidence/20261129-history-publication-contract.json'
CONTRACT_SHA256 = '1c50a836ab1e07805dab05d078b5c23fbd748b05a5eacf45cadc58eb11066dfa'
KIND = 'history-public-reader-v1'
OPTION = 'standardSources'
MARKER = 'historyPublicRelease'
TEST_MARKER = 'historyPublic'
NAMES = ['readNapPublicSwimmer']
INDEX = 'functions/index.js'
ROUTE_BEFORE = 'if (action === "palmares" && ENVIRONMENT.projectId === "livepalmes-test") {'
ROUTE_AFTER = 'if (action === "palmares") {'
ORIGIN_FIELDS = ('name', 'state', 'revision', 'updateTime', 'commit')
MAX_ARCHIVE = 7_500_000

require, digest = v2.require, v2.digest
initial, configuration = v2.initial, v2.configuration
assert_selected, assert_retained = v2.assert_selected, v2.assert_retained


def contract():
    raw = (ROOT/CONTRACT_PATH).read_bytes().replace(b'\r\n', b'\n')
    require(hashlib.sha256(raw).hexdigest() == CONTRACT_SHA256, 'Contrat Historique public modifie')
    fixed = json.loads(raw)
    require(fixed['schema'] == 1 and fixed['id'] == KIND and fixed['allowedFunctions'] == NAMES
            and fixed['updateMask'] == ['build_config.source', 'labels']
            and fixed['resumeAllowed'] is False, 'Perimetre Historique public invalide')
    v2.approval(fixed['approval'])
    return fixed


def exact_application(fixed, candidate, git):
    require(re.fullmatch('[0-9a-f]{40}', str(candidate)), 'Commit exact Historique requis')
    anchor = fixed['applicationCommit']
    git('merge-base', '--is-ancestor', anchor, candidate)
    delta = git('diff', '--name-only', '--no-renames', anchor, candidate).splitlines()
    require(set(delta) <= set(fixed['toolingPaths']), 'Application modifiee apres le gel Historique')
    require(git('rev-parse', candidate+':'+INDEX) == fixed['indexAfter'], 'Routage Historique different')
    return anchor


def check_route(fixed, git):
    baseline = fixed['test']['baselineCandidate']
    require(git('rev-parse', baseline+':'+INDEX) == fixed['test']['index'], 'Routage TEST initial different')
    delta = git('diff', '--unified=0', baseline, fixed['applicationCommit'], '--', INDEX).splitlines()
    deleted = [line[1:].strip() for line in delta if line.startswith('-') and not line.startswith('--- ')]
    added = [line[1:].strip() for line in delta if line.startswith('+') and not line.startswith('+++ ')]
    require(deleted == [ROUTE_BEFORE] and added == [ROUTE_AFTER], 'Action publique Historique hors contrat')


def test_manifest(value):
    fixed = contract()
    test = fixed['test']
    require(value.get('schema') == 2 and value.get(TEST_MARKER) == CONTRACT_SHA256
            and value.get('functions') == fixed['allowedFunctions'] and value.get('approval') == fixed['approval']
            and all(value.get(key) == test[key] for key in ('baselineRun', 'baselineCandidate', 'baselineHosting')),
            'Manifeste TEST Historique public hors contrat')
    return fixed


def check_test_sources(value, run_git, calculate):
    fixed = test_manifest(value)
    candidate = value['candidate']
    anchor = exact_application(fixed, candidate, run_git)
    check_route(fixed, run_git)
    base = fixed['test']['baselineCandidate']
    v2.source_paths(anchor, candidate, [], run_git)
    for name in v2.legacy.PROTECTED:
        if name != INDEX:
            require(run_git('rev-parse', base+':'+name) == run_git('rev-parse', anchor+':'+name),
                    'Configuration TEST hors contrat Historique : '+name)
    desired = calculate(candidate)
    require(desired == calculate(anchor) and desired.get(NAMES[0]) == fixed['test']['readerFingerprint'],
            'Empreintes TEST modifiees apres le gel Historique')


def enabled(value):
    return value.get(OPTION, {}).get('schema') == 2 and MARKER in value.get(OPTION, {})


def approved(value):
    fixed = contract()
    prod = fixed['production']
    require(type(value.get('schema')) is int and value['schema'] == 1 and value.get('freezeTestCandidate') is True
            and set(value) <= {'schema', 'candidate', 'changes', 'testRun', 'productionCommit', 'productionHosting',
                              'excludedBackendReview', 'excludedBackendEvidence', 'freezeTestCandidate', OPTION}
            and re.fullmatch('[0-9a-f]{40}', str(value.get('candidate')))
            and type(value.get('testRun')) is int and value['testRun'] > 0
            and all(value.get(k) == prod[k] for k in ('productionCommit','productionHosting')),
            'Requete PROD Historique hors candidat ou reference')
    require(value.get(OPTION) == {'schema': 2, 'productionRun': prod['productionRun'],
                                  'functions': NAMES, 'approval': fixed['approval'], MARKER: CONTRACT_SHA256},
            'Selection ou accord technique Historique hors contrat')
    return NAMES


def paths(value, changed_paths, git):
    approved(value)
    fixed = contract()
    candidate = value['candidate']
    anchor = exact_application(fixed, candidate, git)
    check_route(fixed, git)
    base = fixed['production']['productionCommit']
    actual = git('diff', '--name-only', '--no-renames', base, candidate).splitlines()
    frozen = git('diff', '--name-only', '--no-renames', base, anchor).splitlines()
    require(sorted(changed_paths) == sorted(actual)
            and set(actual).symmetric_difference(frozen) <= set(fixed['toolingPaths']),
            'Diff PROD Historique hors contrat')
    v2.source_paths(anchor, candidate, actual, git)
    for name in v2.legacy.PROTECTED:
        if name != INDEX:
            require(git('rev-parse', base+':'+name) == git('rev-parse', anchor+':'+name),
                    'Configuration PROD hors contrat Historique : '+name)


def validate_manifest(value):
    prod = contract()['production']
    rows = sorted(value['origins'], key=lambda row: row['name'])
    require(len(rows) == prod['inventoryCount'] and value['inventoryCount'] == prod['inventoryCount']
            and digest([{key: row[key] for key in ORIGIN_FIELDS} for row in rows]) == prod['originsSha256'],
            'Inventaire ou origines PROD Historique differents')
    return value


def freeze(value, baseline, functions, selected, fingerprint, legacy, git, changed_paths):
    paths(value, changed_paths, git)
    prod = contract()['production']
    require(fingerprint(value['candidate']).get(NAMES[0]) == prod['readerFingerprint']
            and legacy(value['candidate']).get(NAMES[0]) == prod['readerConservativeFingerprint'],
            'Empreinte du lecteur PROD differente')
    return validate_manifest(v2.freeze_selected(value, baseline, functions, selected, fingerprint,
                                                legacy, git, changed_paths, approved(value), KIND))


def manifest(directory, request=None):
    directory = Path(directory)
    request = request or json.loads((directory/'request.json').read_text(encoding='utf8'))
    return validate_manifest(v2.read_manifest(directory, request, approved(request), KIND))


def guard(directory, after=False):
    require(not (Path(directory)/'previous').exists(), 'Reprise Historique PROD interdite')
    manifest(directory)


def archive_receipt(part, expected, opener=urlopen):
    url = 'https://europe-west1-livepalmes.cloudfunctions.net/readNapPublicSwimmer?action=palmares&archive='+part
    with opener(Request(url, headers={'Accept-Encoding': 'identity', 'Cache-Control': 'no-cache'}), timeout=20) as response:
        require(response.geturl() == url and response.status == 200
                and response.headers.get_content_type() == 'application/json', 'Archive PROD Historique indisponible')
        raw = response.read(MAX_ARCHIVE + 1)
    require(0 < len(raw) <= MAX_ARCHIVE, 'Archive PROD Historique hors taille')
    if raw.startswith(b'\x1f\x8b'):
        with gzip.GzipFile(fileobj=io.BytesIO(raw)) as stream:
            raw = stream.read(MAX_ARCHIVE + 1)
    require(len(raw) <= MAX_ARCHIVE and hashlib.sha256(raw).hexdigest() == expected['archiveSha256'][part],
            'Archive PROD Historique differente du lot valide sur TEST')
    require(json.loads(raw).get('version') == expected['archiveVersion'], 'Version PROD Historique differente')
    return {'part': part, 'sha256': expected['archiveSha256'][part], 'bytes': len(raw)}


def verify_reader(directory):
    """Verify the two reviewed public payloads after the source update and before Hosting."""
    guard(directory)
    expected = contract()
    receipts = [archive_receipt(part, expected) for part in ('core', 'frise')]
    print(json.dumps({'historyVersion': expected['archiveVersion'], 'archives': receipts}))
