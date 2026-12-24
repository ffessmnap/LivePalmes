"""Opt-in standard TEST sources using the existing guarded source transport."""
import importlib.util
import json
import os
from pathlib import Path
import re
import sys
import urllib.error

ROOT = Path(__file__).resolve().parents[1]


def load(name):
    spec = importlib.util.spec_from_file_location('standard_test_'+name.replace('-', '_'), ROOT/'tools'/name)
    value = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(value)
    return value


policy = load('standard-source-policy.py')
require = policy.require
WORKFLOW = '.github/workflows/livepalmes-test-mail-sources.yml'
REPOSITORY = 'ffessmnap/LivePalmes'
PREFIX = 'projects/livepalmes-test/locations/europe-west1/functions/'


def validate(value):
    keys = {'schema','candidate','baselineRun','baselineCandidate','baselineHosting','functions','approval'}
    options = {
        1: {'a1PublicPrivacy', 'a5Retirement'},
        2: {'directPublicDisplay', 'directAttachments', 'directClubRankings', 'directSeriesWithdrawals', 'directTeamRosters', 'winpalmeTxtParity', 'winpalmeRoster', 'winpalmeMastersRelays',
            'importSbResults', 'importTiming', 'dijonResults', 'decisionRecap', 'foreignClubOfficials', 'topCompetitionCity',
            'swimmerCareer', 'historyArchive', 'historyPublic', 'homeCdnCache'}
    }
    require(isinstance(value, dict) and value.get('schema') in (1, 2) and keys <= value.keys()
            and (not (set(value) - keys) or any(set(value) == keys | {option} for option in options[value['schema']])),
            'Manifeste TEST standard incomplet ou option interdite')
    require(all(re.fullmatch('[0-9a-f]{40}', str(value[k])) for k in ['candidate','baselineCandidate'])
            and type(value['baselineRun']) is int and value['baselineRun'] > 0
            and re.fullmatch('sites/livepalmes-test/versions/[A-Za-z0-9_-]+', value['baselineHosting']),
            'Baseline TEST exacte requise')
    direct = load('direct-public-display-test-policy.py').manifest(value) if 'directPublicDisplay' in value else None
    closed = load('import-sb-test-policy.py').manifest(value) if 'importSbResults' in value else direct
    if 'dijonResults' in value:
        closed = load('dijon-results-test-policy.py').manifest(value)
    if 'importTiming' in value:
        closed = load('import-timing-test-policy.py').manifest(value)
    if 'decisionRecap' in value:
        closed = load('decision-recap-test-policy.py').manifest(value)
    if 'directAttachments' in value:
        closed = load('direct-attachments-test-policy.py').manifest(value)
    if 'directClubRankings' in value:
        closed = load('direct-club-rankings-test-policy.py').manifest(value)
    if 'directSeriesWithdrawals' in value:
        closed = load('direct-series-withdrawals-test-policy.py').manifest(value)
    if 'directTeamRosters' in value:
        closed = load('direct-team-rosters-test-policy.py').manifest(value)
    if 'winpalmeTxtParity' in value:
        closed = load('winpalme-txt-test-policy.py').manifest(value)
    if 'winpalmeRoster' in value:
        closed = load('winpalme-roster-test-policy.py').manifest(value)
    if 'winpalmeMastersRelays' in value:
        closed = load('winpalme-masters-relays-test-policy.py').manifest(value)
    if 'foreignClubOfficials' in value:
        closed = load('foreign-officials-test-policy.py').manifest(value)
    if 'topCompetitionCity' in value:
        load('top-city-test-policy.py').manifest(value)
    if 'swimmerCareer' in value:
        load('swimmer-career-test-policy.py').manifest(value)
    if 'historyArchive' in value:
        closed = load('history-test-policy.py').manifest(value)
    if 'historyPublic' in value:
        closed = load('history-publication-policy.py').test_manifest(value)
    if 'homeCdnCache' in value:
        closed = load('home-cdn-cache-test-policy.py').manifest(value)
    names = value['functions']
    require(isinstance(names, list) and names and all(isinstance(n, str) for n in names)
            and names == sorted(set(names)) and (names == closed['allowedFunctions'] if closed else set(names) <= policy.eligible() if 'a5Retirement' not in value else names == load('a5-legacy-direct-policy.py').scope()['functions']),
            'Autorisation TEST existante absente, dupliquee ou exclue')
    policy.approval(value['approval'])
    if 'a1PublicPrivacy' in value:
        load('a1-public-privacy-test-policy.py').manifest(value)
    if 'a5Retirement' in value:
        load('a5-legacy-direct-test-policy.py').manifest(value)
    return value


def selection(before, candidate, names, fingerprints, retained=None, dedicated=None):
    require(len(before) == len({f['name'] for f in before}) and 0 < len(before) <= 500,
            'Inventaire TEST incomplet')
    desired = fingerprints(candidate)
    calculated = []
    retained_checked = False
    dedicated_checked = set()
    for function in before:
        name = function['name'].split('/')[-1]
        commit = function.get('labels', {}).get('livepalmes-commit', '')
        require(function['name'] == PREFIX+name and function.get('state') == 'ACTIVE'
                and re.fullmatch('[0-9a-f]{40}', commit), 'Origine TEST non prouvee')
        old = fingerprints(commit)
        if dedicated and name in dedicated.DEDICATED_NAMES:
            require(name not in names and name not in old and name not in desired
                    and dedicated.dedicated_fingerprints(commit)[name] == dedicated.dedicated_fingerprints(candidate)[name],
                    'Sources autonomes des identites TEST differentes')
            dedicated_checked.add(name)
            continue
        require(name in old and name in desired and set(old) == set(desired),
                'Declaration ou dependance TEST inconnue/modifiee')
        if retained and name == retained['name']:
            require(name not in names and commit == retained['commit']
                    and function.get('serviceConfig', {}).get('revision') == retained['revision']
                    and function.get('updateTime') == retained['updateTime']
                    and old[name] == retained['deployedFingerprint']
                    and desired[name] == retained['candidateFingerprint']
                    and old[name] != desired[name], 'Ecart Historique TEST different de la revision autorisee')
            retained_checked = True
            print(f'Revision Historique TEST conservee : {name} ({retained["revision"]})', flush=True)
            continue
        if old[name] != desired[name]:
            calculated.append(name)
    require(not retained or retained_checked, 'Revision Historique TEST a conserver absente')
    require(not dedicated or dedicated_checked == dedicated.DEDICATED_NAMES, 'Inventaire des identites TEST incomplet')
    require(sorted(calculated) == names, 'Selection TEST complete differente de l autorisation')
    return sorted(calculated)


def configured(value):
    value = validate(value)
    winpalme = load('winpalme-txt-test-policy.py') if 'winpalmeTxtParity' in value else None
    if 'winpalmeRoster' in value:
        winpalme = load('winpalme-roster-test-policy.py')
    if 'winpalmeMastersRelays' in value:
        winpalme = load('winpalme-masters-relays-test-policy.py')
    timing = load('import-timing-test-policy.py') if 'importTiming' in value else None
    dijon = load('dijon-results-test-policy.py') if 'dijonResults' in value else None
    rankings = load('direct-club-rankings-test-policy.py') if 'directClubRankings' in value else None
    withdrawals = load('direct-series-withdrawals-test-policy.py') if 'directSeriesWithdrawals' in value else None
    rosters = load('direct-team-rosters-test-policy.py') if 'directTeamRosters' in value else None
    direct_teams = rosters or withdrawals or rankings
    mail = load('decision-recap-test-policy.py') if 'decisionRecap' in value else None
    home_cache = load('home-cdn-cache-test-policy.py') if 'homeCdnCache' in value else None
    dedicated = load('direct-attachments-test-policy.py') if dijon or timing or winpalme or direct_teams or mail or home_cache or 'directAttachments' in value else None
    contract_policy = dijon or direct_teams or timing or winpalme or mail or home_cache or dedicated
    closed = contract_policy.contract() if contract_policy else {}
    retained = closed.get('retained')
    publisher = load('publish-test-direct-sources.py')
    publisher.RELEASE = 'standard'
    publisher.CHECK_OPERATIONAL_CONTROLS = value['schema'] == 1
    publisher.ALLOWED = frozenset(value['functions'])
    publisher.CONTRACT_SHA256 = policy.digest(value)
    desired = publisher.cycle.test_backend_fingerprints(value['candidate'])
    entry = {'applicationCommit': value['candidate'], 'baseCommit': value['baselineCandidate'],
             'fingerprints': {n: desired[n] for n in value['functions']},
             'baselineRuns': [{'id': value['baselineRun']}], 'toolingPaths': []}
    publisher.contract = lambda: entry

    def guard(candidate, unused, env=os.environ):
        sha = publisher.cycle.run(['git','rev-parse','HEAD'], candidate)
        require(env.get('GITHUB_REF') == 'refs/heads/main' and env.get('GITHUB_RUN_ATTEMPT') == '1'
                and env.get('GITHUB_REPOSITORY') == REPOSITORY
                and env.get('GITHUB_WORKFLOW_REF') == REPOSITORY+'/'+WORKFLOW+'@refs/heads/main'
                and env.get('TARGET_FIREBASE_PROJECT') == env.get('CONFIRMATION') == 'livepalmes-test'
                and env.get('RELEASE') == 'standard'
                and sha == value['candidate'] == env.get('GITHUB_SHA') == env.get('EXPECTED_COMMIT')
                == publisher.cycle.git('rev-parse','HEAD')
                and not publisher.cycle.run(['git','status','--porcelain'], candidate),
                'Sources TEST standard hors workflow/candidat exact')
        publisher.cycle.run(['git','merge-base','--is-ancestor',value['baselineCandidate'],sha], candidate)
        paths = publisher.cycle.git('diff','--name-only','--no-renames',value['baselineCandidate'],sha).splitlines()
        if 'a1PublicPrivacy' in value:
            paths = load('a1-public-privacy-test-policy.py').source_paths(value, paths, policy.PROTECTED, publisher.cycle.git)
        elif 'a5Retirement' in value:
            paths = load('a5-legacy-direct-test-policy.py').source_paths(value, paths, policy.PROTECTED, publisher.cycle.git)
        elif 'topCompetitionCity' in value:
            load('top-city-test-policy.py').check_sources(value, paths, policy, publisher.cycle.git, publisher.cycle.test_backend_fingerprints)
        elif 'swimmerCareer' in value:
            load('swimmer-career-test-policy.py').check_sources(value, paths, policy, publisher.cycle.git, publisher.cycle.test_backend_fingerprints)
        elif 'historyArchive' in value:
            load('history-test-policy.py').check_sources(value, paths, policy, publisher.cycle.git, publisher.cycle.test_backend_fingerprints)
        elif 'historyPublic' in value:
            load('history-publication-policy.py').check_test_sources(value, publisher.cycle.git,
                                                                   publisher.cycle.test_backend_fingerprints)
        elif home_cache:
            home_cache.check_sources(value, paths, policy, publisher.cycle.git, publisher.cycle.test_backend_fingerprints)
        elif mail:
            mail.check_sources(value, paths, policy, publisher.cycle)
        else:
            policy.source_paths(value['baselineCandidate'], sha, paths, publisher.cycle.git)
        if 'directPublicDisplay' in value:
            load('direct-public-display-test-policy.py').fingerprints(value, publisher.cycle.test_backend_fingerprints)
        if 'directAttachments' in value:
            load('direct-attachments-test-policy.py').fingerprints(value, publisher.cycle.test_backend_fingerprints)
        if direct_teams:
            direct_teams.fingerprints(value, publisher.cycle.test_backend_fingerprints)
        if winpalme:
            winpalme.fingerprints(value, publisher.cycle.test_backend_fingerprints)
        if dijon:
            dijon.fingerprints(value, publisher.cycle.test_backend_fingerprints)
        if timing:
            timing.fingerprints(value, publisher.cycle.test_backend_fingerprints)
        if 'importSbResults' in value:
            load('import-sb-test-policy.py').fingerprints(value, publisher.cycle.test_backend_fingerprints)
        if 'foreignClubOfficials' in value:
            load('foreign-officials-test-policy.py').fingerprints(value, publisher.cycle.test_backend_fingerprints)
        publisher.cycle.classify(paths)
        return sha

    def baseline(unused, directory):
        info = publisher.cycle.artifact(value['baselineRun'], 'test-proof', Path(directory)/'baseline',
                                        '.github/workflows/livepalmes-test-common.yml')
        proof = publisher.cycle.read(Path(directory)/'baseline/test-proof.json')
        require(info['head_sha'] == proof.get('candidate') == value['baselineCandidate']
                and publisher.cycle.reusable_verification(proof, value['baselineCandidate']),
                'Baseline TEST standard non authentifiee')
        expected = proof['state']
        require(expected['hosting']['version'] == value['baselineHosting'], 'Hosting TEST de reference different')
        if 'historyArchive' in value:
            return load('history-test-policy.py').after_previous_sources(value, expected, directory, publisher.cycle)
        return expected

    publisher.guard = guard
    publisher.baseline = baseline
    def select_sources(before, sha, unused):
        current = value['functions']
        ordinary = closed.get('ordinaryFunctions', [])
        calculated = selection(before, sha, sorted(current + ordinary),
                               publisher.cycle.test_backend_fingerprints, retained, dedicated)
        if ordinary:
            print('Sources ordinaires TEST calculees pour la phase commune : ' + ', '.join(ordinary), flush=True)
        return [name for name in calculated if name in current]

    publisher.select = select_sources
    return publisher


def trusted_revisions(directory, current, api):
    """Authenticate a per-run manifest and its exact managed source receipts."""
    foreign_names = set(load('foreign-officials-test-policy.py').contract()['allowedFunctions'])
    history_names = set(load('history-test-policy.py').FUNCTIONS)
    relevant = [f for f in current.get('functions', []) if f['name'].split('/')[-1] in policy.eligible() | load('direct-public-display-test-policy.py').NAMES | load('import-sb-test-policy.py').NAMES | set(load('a5-legacy-direct-policy.py').scope()['functions']) | foreign_names | history_names | load('winpalme-txt-test-policy.py').NAMES]
    trusted = set()
    if not relevant:
        return trusted
    runs = api.gh(f'repos/{REPOSITORY}/actions/workflows/livepalmes-test-mail-sources.yml/runs?branch=main&per_page=20')['workflow_runs']
    for info in runs:
        if (info.get('status') != 'completed' or info.get('conclusion') != 'success'
                or info.get('run_attempt', 1) != 1
                or not any(f.get('commit') == info.get('head_sha') and f['name'] not in trusted for f in relevant)):
            continue
        try:
            target = Path(directory)/('standard-sources-'+str(info['id']))
            source = api.artifact(info['id'], 'test-backend-proof', target, WORKFLOW)
            proof = api.read(target/'test-backend-proof.json')
            require(source.get('event') == 'workflow_dispatch' and source.get('head_branch') == 'main'
                    and source.get('path') == WORKFLOW and source.get('run_attempt') == 1
                    and source.get('conclusion') == 'success'
                    and all(source.get(k, {}).get('full_name') == REPOSITORY for k in ['repository','head_repository']),
                    'Provenance TEST standard invalide')
            manifest = validate(proof.get('standardManifest'))
            require(proof.get('schema') == 1 and proof.get('release') == 'standard'
                    and manifest['candidate'] == proof.get('candidate') == source.get('head_sha') == info.get('head_sha')
                    and proof.get('contractSha256') == policy.digest(manifest)
                    and proof.get('baselineRun') == manifest['baselineRun']
                    and proof.get('selected') == manifest['functions'], 'Recu standard hors manifeste')
            rows = proof.get('state', {}).get('functions', [])
            names = manifest['functions']
            require(len(rows) == len(names) and {r['name'] for r in rows} == {PREFIX+n for n in names}
                    and all(r.get('commit') == manifest['candidate'] and r.get('state') == 'ACTIVE'
                            and r.get('revision') and r.get('updateTime') for r in rows), 'Revisions TEST incompletes')
            if 'decisionRecap' in manifest:
                evidence = load('decision-recap-test-policy.py').receipt()
                require('configurationsUnchanged' not in proof and all(proof.get(k) == v for k,v in evidence.items()),
                        'Preuve de liaison SMTP TEST différente')
            else:
                require(proof.get('configurationsUnchanged') is True, 'Configuration standard TEST modifiée')
            require(all(proof.get(k) is True for k in ['otherFunctionsUnchanged',
                    'hostingUnchanged']) and (proof.get('controlsUnchanged') is True if manifest['schema'] == 1
                        else proof.get('operationalControls') == 'not-requested'
                        and 'controlsUnchanged' not in proof and 'controls' not in proof)
                    and proof.get('taskContentsRead') is False,
                    'Garde TEST standard absente')
            managed = proof.get('managedSources', {})
            require(set(managed) == set(names) and all(m.get('allPathsAndFileBytesIdentical') is True
                    and m.get('generationReadAndReferencesRechecked') is True
                    and re.fullmatch('[0-9a-f]{64}', str(m.get('archiveSha256', '')))
                    and re.fullmatch('[0-9a-f]{64}', str(m.get('archiveIdentity', '')))
                    and m.get('storageSource', {}).get('bucket') == 'gcf-v2-sources-206080168534-europe-west1'
                    and m['storageSource'].get('object') == n+'/function-source.zip'
                    and re.fullmatch('[1-9][0-9]*', str(m['storageSource'].get('generation', '')))
                    for n, m in managed.items()), 'Archive standard non authentifiee')
            # Whole generated selection was checked by the successful source workflow.
            api.test_backend_fingerprints(manifest['candidate'])
            trusted.update(api.matching_functions({'state': {'functions': rows}}, current))
        except (ValueError, KeyError, TypeError, urllib.error.HTTPError) as error:
            print(f"Preuve standard {info['id']} non reutilisable : {error}")
    return trusted


def read_request(raw):
    require(len(raw.encode()) <= 65536, 'Manifeste TEST trop volumineux')
    def unique(items):
        result = {}
        for key, value in items:
            require(key not in result, 'Cle de manifeste TEST dupliquee')
            result[key] = value
        return result
    return validate(json.loads(raw, object_pairs_hook=unique))


def main(mode, release, directory, candidate):
    require(release == 'standard', 'Mode standard uniquement')
    raw = os.environ.get('STANDARD_SOURCE_REQUEST', '')
    value = read_request(raw)
    publisher = configured(value)
    if 'decisionRecap' in value:
        mail = load('decision-recap-test-policy.py')
        return mail.publish(mode, value, directory, candidate, publisher, mail)
    if mode == 'deploy':
        # Keep the transport, adding a fresh identity/configuration gate to each PATCH.
        before = {f['name']: f for f in publisher.cycle.read(Path(directory)/'before.json')}
        original = publisher.state
        def request(url, method='GET', body=None):
            if method == 'PATCH':
                require(url.endswith('?updateMask=build_config.source,labels')
                        and body and set(body) == {'name','buildConfig','labels'}
                        and set(body['buildConfig']) == {'source'} and body['name'] in before,
                        'PATCH TEST standard hors source/label')
                actual = original.request(original.API+body['name'])
                expected = before[body['name']]
                require(original.identity(actual) == original.identity(expected)
                        and policy.configuration(actual) == policy.configuration(expected)
                        and actual.get('labels') == expected.get('labels')
                        and actual.get('buildConfig', {}).get('source') == expected.get('buildConfig', {}).get('source'),
                        'Derive fraiche avant source TEST')
            return original.request(url,method,body)
        from types import SimpleNamespace
        publisher.state = SimpleNamespace(API=original.API, request=request, wait_operation=original.wait_operation)
    publisher.main(mode, release, directory, candidate)
    if mode == 'verify':
        path = Path(directory)/'test-backend-proof.json'
        proof = json.loads(path.read_text())
        proof['standardManifest'] = value
        path.write_text(json.dumps(proof, indent=2))


if __name__ == '__main__':
    main(*sys.argv[1:])
