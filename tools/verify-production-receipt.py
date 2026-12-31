"""Generate a closure receipt from official standard PROD artifacts. GitHub reads only."""
import argparse
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime
import hashlib
import os
from pathlib import Path
import re
import subprocess

ROOT = Path(__file__).resolve().parents[1]
REPO = 'ffessmnap/LivePalmes'
WORKFLOW = '.github/workflows/livepalmes-production-release.yml'
ARTIFACTS = {
    'release-plan': 'plan',
    'production-after': 'after',
    'production-hosting-after': 'hosting',
    'production-code-backup': 'backup',
}
IDENTITY = ('name', 'revision', 'updateTime', 'state')
PREFIX = 'projects/livepalmes/locations/europe-west1/functions/'


def sha256(data):
    return hashlib.sha256(data).hexdigest()


def read_git(candidate, path):
    return subprocess.check_output(['git', 'show', f'{candidate}:{path}'], cwd=ROOT)


def verify_deployment(cycle, directory, run, job):
    def read(path):
        return cycle.read(directory/path)

    require = cycle.require
    request = read('plan/request.json')
    candidate = request['candidate']
    source = request.get('standardSources', {})
    require(cycle.SHA.fullmatch(candidate) and source.get('schema') == 2,
            'Bilan reserve aux sources PROD standard de schema 2')
    policy = cycle.source_policy(request)
    manifest = policy.manifest(directory/'plan', request)
    selected = manifest['selected']
    require(selected == source['functions'] == sorted(read('plan/selection.json')),
            'Selection finale differente du plan')
    after, hosting = read('after/production-after.json'), read('hosting/production-hosting-after.json')
    before = {f['name']: {k: f[k] for k in IDENTITY} for f in manifest['origins']}
    actual = {f['name']: {k: f[k] for k in IDENTITY} for f in after['functions']}
    require(after['candidate'] == candidate and after['errors'] == []
            and before.keys() == actual.keys() and len(actual) == len(after['functions']) == manifest['inventoryCount']
            and all(f['state'] == 'ACTIVE' for f in actual.values()), 'Inventaire ou candidat PROD non conforme')
    if 'decisionRecapRelease' in source:
        require(all(after.get(key) == value for key, value in policy.binding_receipt().items()),
                'Preuve finale des liaisons du résolveur absente ou différente')
    changed = {PREFIX+name for name in selected}
    require(changed <= before.keys() and all(
        before[name]['revision'] != row['revision'] and before[name]['updateTime'] != row['updateTime']
        if name in changed else before[name] == row for name, row in actual.items()),
        'Revisions PROD differentes du perimetre')
    forbach_function_only = candidate == cycle.forbach.CANDIDATE
    if forbach_function_only:
        cycle.forbach.assert_hosting_preserved(read('plan/prod-before.json')['hosting'], hosting)
    else:
        require(re.fullmatch(r'sites/livepalmes/releases/[A-Za-z0-9_-]+', hosting['name'])
                and re.fullmatch(r'sites/livepalmes/versions/[A-Za-z0-9_-]+', hosting['version'])
                and hosting['version'] != request['productionHosting'], 'Version Hosting finale non confirmee')

    backup_path = directory/'backup/code-backup-context.json'
    backup = read('backup/code-backup-context.json')
    cipher_sha = sha256((directory/'backup/prod-backup.enc').read_bytes())
    link = read(f'plan/code-backup-link-{run["id"]}.json')
    require(backup['schema'] == 2 and backup['format'] == 'code-v2' and backup['ciphertextSha256'] == cipher_sha
            and backup['context'] == {'project': 'livepalmes', 'repository': REPO, 'kind': 'production-code',
                                      'candidate': candidate, 'runId': run['id']}
            and link == {'schema': 1, 'type': 'original', 'producerRun': run['id'], 'producerHead': run['head_sha'],
                         'originRun': run['id'], 'candidate': candidate, 'parentRun': None, 'parentLinkSha256': None,
                         'ciphertextSha256': cipher_sha, 'contextSha256': sha256(backup_path.read_bytes())},
            'Sauvegarde initiale chiffree hors candidat ou hors run')
    steps = {step['name']: step for step in job['steps']}
    backup_step = steps['Chiffrer puis tester la sauvegarde']
    sources_step = steps['Publier les Functions par petits lots']
    hosting_step = steps['Publier Hosting apres les controles']
    if forbach_function_only:
        require(hosting_step['conclusion'] == 'skipped'
                and steps['Confirmer la conservation de la version Hosting pour Forbach']['conclusion'] == 'success',
                'Conservation Hosting Forbach non vérifiée')
    else:
        require(hosting_step['conclusion'] == 'success', 'Publication Hosting non vérifiée')
    require(job['run_id'] == run['id'] and backup_step['conclusion'] == 'success'
            and (sources_step['conclusion'] == 'success' if selected else sources_step['conclusion'] == 'skipped')
            and backup_step['completed_at'] <= (sources_step if selected else hosting_step)['started_at'],
            'Controle de sauvegarde avant publication non prouve')
    release_finished = datetime.fromisoformat(job['completed_at'])
    elapsed_to_release_end = release_finished - datetime.fromisoformat(run['created_at'])
    release_duration = release_finished - datetime.fromisoformat(job['started_at'])
    return {'productionRun': run['id'], 'candidate': candidate, 'toolingCommit': run['head_sha'],
            'hosting': hosting, 'selectedSources': selected, 'activeFunctions': len(actual),
            'retainedFunctions': len(actual)-len(selected), 'backupCiphertextSha256': cipher_sha,
            'backupVerifiedBeforePublication': True,
            'runCreatedToReleaseEndSeconds': int(elapsed_to_release_end.total_seconds()),
            'releaseJobSeconds': int(release_duration.total_seconds())}



def verify_pages(cycle, manifest, checks, run_id, read_blob=read_git):
    require = cycle.require
    candidate = manifest['candidate']
    static, home = {}, {}
    for row in checks:
        (home if row.get('mode') == 'server-home' else static)[row['path']] = row
    expected_paths = set(manifest['staticPaths'])
    has_home = 'index.html' in expected_paths
    if has_home:
        expected_paths.remove('index.html')
    require(static.keys() == expected_paths and home.keys() == ({'/', '/index.html'} if has_home else set()),
            'Recu Hosting incomplet ou hors manifeste')
    source = cycle.standard_sources.load('standard-source-publish.py')
    redirects = source.declared_redirects(candidate, read_blob)
    redirect_count = 0
    for path, row in static.items():
        rule = source.redirect_rule(redirects, path)
        if rule:
            require(row.get('mode') == 'redirect' and str(row.get('run')) == str(run_id)
                    and source.redirect_matches(row, rule), 'Redirection Hosting differente : '+path)
            redirect_count += 1
        else:
            require(row['status'] == 200 and row['actualSha256'] == row['expectedSha256'] == sha256(read_blob(candidate, path)),
                    'Octets Hosting differents : '+path)
    if has_home:
        presentation = source.home_sources(ROOT, manifest)
        require(len({row.get('managedArchiveSha256') for row in home.values()}) == 1, 'Archives accueil differentes')
        for path, row in home.items():
            require(row['status'] == 200 and row['candidate'] == candidate
                    and row['allSourcePathsAndBytesAttested'] is True and row['publicHeadersValid'] is True
                    and re.fullmatch('[a-f0-9]{64}', row.get('managedArchiveSha256', ''))
                    and all(row[k] == presentation[k] for k in ('sourceHtmlSha256', 'packagedTemplateSha256')),
                    'Recu accueil non conforme : '+path)
            if presentation['sharedCache']:
                require(source.home_cache_valid(row.get('cacheControl', ''), row.get('setCookieAbsent'), True),
                        'Recu cache public accueil non conforme : '+path)

    return {'staticFilesVerified': len(static)-redirect_count, 'redirectsVerified': redirect_count,
            'serverHomeHeadVerified': len(home)}


def verify(cycle, directory, run, job, read_blob=read_git):
    if run['conclusion'] != 'success' or job['conclusion'] != 'success':
        cycle.forbach.verify_failed_conclusion(run, job, cycle.require)
    result = verify_deployment(cycle, directory, run, job)
    request = cycle.read(directory/'plan/request.json')
    manifest = cycle.source_policy(request).manifest(directory/'plan', request)
    if request['candidate'] == cycle.forbach.CANDIDATE:
        archives = cycle.read(directory/'after/standard-source-receipts.json')
        name = PREFIX + cycle.forbach.FUNCTION
        after = cycle.read(directory/'after/production-after.json')
        entry = archives['functions'].get(name, {})
        cycle.require(manifest['selected'] == [cycle.forbach.FUNCTION]
                      and archives['candidate'] == manifest['candidate']
                      and archives['manifestSha256'] == cycle.forbach.MANIFEST_SHA256
                      and list(archives['functions']) == [name]
                      and entry.get('identity') == next(row for row in after['functions'] if row['name'] == name)
                      and entry.get('allPathsAndFileBytesIdentical') is True
                      and entry.get('generationReadAndReferencesRechecked') is True
                      and re.fullmatch('[a-f0-9]{64}', entry.get('archiveSha256', '')),
                      'Archive installée Forbach non attestée')
        return {**result, 'hostingPublished': False, 'sourceArchivesVerified': 1}
    if any(marker in request.get('standardSources', {}) for marker in ('napFusionNativeRelease', 'napFusionHistoryRelease')):
        archives = cycle.read(directory/'after/standard-source-receipts.json')
        after = cycle.read(directory/'after/production-after.json')
        expected = {PREFIX+name for name in manifest['selected']}
        identities = {row['name']:row for row in after['functions']}
        cycle.require(archives['candidate'] == manifest['candidate'] and archives['manifestSha256'] == cycle.source_policy(request).digest(manifest)
                      and set(archives['functions']) == expected and all(row.get('identity') == identities[name]
                          and row.get('allPathsAndFileBytesIdentical') is True and row.get('generationReadAndReferencesRechecked') is True
                          and re.fullmatch('[a-f0-9]{64}', row.get('archiveSha256','')) for name,row in archives['functions'].items()),
                      'Archives installees protection palmares non attestees')
        if 'napFusionHistoryRelease' in request['standardSources']:
            cycle.require(re.fullmatch('[a-f0-9]{64}', archives['functions'][PREFIX+'manageNapHistoryIdentity'].get('invocationSha256','')),
                          'Droit invocation du service historique non atteste')
        result['sourceArchivesVerified'] = len(expected)
    cycle.require(run['conclusion'] == job['conclusion'] == 'success', 'Publication officielle non reussie')
    checks = cycle.read(directory/'hosting/production-standard-hosting-check.json')
    return {**result, **verify_pages(cycle, manifest, checks, run['id'], read_blob)}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('run', type=int, help='Run PROD standard termine avec succes')
    parser.add_argument('directory', type=Path, help='Dossier neuf pour les preuves authentifiees et le bilan')
    args = parser.parse_args()
    args.directory.mkdir(parents=True, exist_ok=False)
    os.environ['GITHUB_REPOSITORY'] = REPO
    from importlib.util import module_from_spec, spec_from_file_location
    spec = spec_from_file_location('release_cycle', ROOT/'tools/release-cycle.py')
    cycle = module_from_spec(spec)
    spec.loader.exec_module(cycle)

    def get(entry):
        name, subdirectory = entry
        return cycle.artifact(args.run, name, args.directory/subdirectory, WORKFLOW)

    with ThreadPoolExecutor(max_workers=4) as pool:
        runs = list(pool.map(get, ARTIFACTS.items()))
    run = runs[0]
    cycle.require(run['id'] == args.run and all(other == run for other in runs), 'Metadonnees du run incompatibles')
    jobs = cycle.gh(f'repos/{REPO}/actions/runs/{args.run}/attempts/1/jobs?per_page=100')['jobs']
    release = [job for job in jobs if job['name'] == 'release']
    cycle.require(len(release) == 1, 'Job PROD courant absent ou ambigu')
    result = verify(cycle, args.directory, run, release[0])
    cycle.write(args.directory/'production-receipt.json', result)
    print(f'PROD {args.run} verifiee : Hosting {result["hosting"]["version"]}, '
          f'{len(result["selectedSources"])} sources, {result["retainedFunctions"]} fonctions conservees. '
          f'Recu : {args.directory / "production-receipt.json"}')


if __name__ == '__main__':
    main()
