"""Read-only closure of the exact Historique deployment with the known redirect check failure."""
import hashlib
import os
import re
from pathlib import Path
import sys

ORIGIN = 46302263618
ORIGIN_JOB = 141469903001
ORIGIN_HEAD = '7f62328c8bdd666d80f39e25cc7c546e9ea4c612'
CANDIDATE = '0fa7913b47b70642ba9cb6b77af2bc2fffb14898'
HOSTING = {'name': 'sites/livepalmes/releases/1795981503909000',
           'version': 'sites/livepalmes/versions/538f5e65de1f92e4'}
READER = 'projects/livepalmes/locations/europe-west1/functions/readNapPublicSwimmer'
RELEASE = '.github/workflows/livepalmes-production-release.yml'
WORKFLOW = '.github/workflows/livepalmes-production-readiness.yml'
TITLE = 'Attester la PROD Historique sans ecriture'
ARTIFACT = 'production-history-closure'
ARTIFACTS = {
    'release-plan': (15326925143, '271384a7db33b8c7421fd9f8ac96d0f95730a92c4365278db6db169fb76a79bf'),
    'production-after': (15326139144, '978af9bb11e33c60ceb2112420c20a898a87dabdfb651c352edf540dfeb3dd32'),
    'production-hosting-after': (15326970315, 'c171bda2b4bd7974df700407e2010964ed1ad3418906721f448ad546de7d1e12'),
    'production-code-backup': (15325744699, '9117c79717cb9ee92d5451a1c82f80ced81dd4fc1b3bebabfe986a8510550db2'),
}
SUFFIXES = {'release-plan': 'plan', 'production-after': 'after',
            'production-hosting-after': 'hosting', 'production-code-backup': 'backup'}


def endpoint(path):
    return 'repos/'+os.environ['GITHUB_REPOSITORY']+'/actions/'+path


def origin_matches(info):
    return (info.get('id') == ORIGIN and info.get('head_sha') == ORIGIN_HEAD and info.get('head_branch') == 'main'
            and info.get('path') == RELEASE and info.get('status') == 'completed'
            and info.get('conclusion') == 'failure' and info.get('run_attempt') == 1)


def metadata(cycle):
    run = cycle.gh(endpoint(f'runs/{ORIGIN}'))
    cycle.require(origin_matches(run), 'Cloture Historique : run original different')
    items = cycle.gh(endpoint(f'runs/{ORIGIN}/artifacts?per_page=100'))['artifacts']
    for name, (number, digest) in ARTIFACTS.items():
        rows = [row for row in items if row['name'] == name and not row['expired']]
        cycle.require(len(rows) == 1 and rows[0]['id'] == number and rows[0]['digest'] == 'sha256:'+digest,
                      'Cloture Historique : artefact original incompatible : '+name)
    return run


def prepare(cycle, root):
    cycle.require(origin_matches(cycle.latest_run_info('livepalmes-production-release.yml')),
                  'Cloture Historique : nouvelle tentative PROD')
    run = metadata(cycle)
    jobs = cycle.gh(endpoint(f'runs/{ORIGIN}/attempts/1/jobs?per_page=100'))['jobs']
    releases = [job for job in jobs if job['name'] == 'release']
    cycle.require(len(releases) == 1, 'Cloture Historique : job publication ambigu')
    job = releases[0]
    failures = [step['name'] for step in job['steps'] if step['conclusion'] == 'failure']
    cycle.require(job['id'] == ORIGIN_JOB and job['conclusion'] == 'failure' and failures == ['Controler les pages publiees'],
                  'Cloture Historique : echec different du controle Hosting connu')
    for name, suffix in SUFFIXES.items():
        cycle.require(cycle.artifact(ORIGIN, name, root/suffix) == run, 'Cloture Historique : artefact hors tentative')
    verifier = cycle.standard_sources.load('verify-production-receipt.py')
    original = verifier.verify_deployment(cycle, root, run, job)
    cycle.require(original['candidate'] == CANDIDATE and original['hosting'] == HOSTING
                  and original['selectedSources'] == ['readNapPublicSwimmer'] and original['activeFunctions'] == 119,
                  'Cloture Historique : perimetre de deploiement original different')
    rows = cycle.read(root/'hosting/production-standard-hosting-check.json')
    redirects = [row for row in rows if row['path'] == 'public.html']
    redirect_sha = verifier.sha256(verifier.read_git(CANDIDATE, 'public.html'))
    cycle.require(len(redirects) == 3 and rows[-3:] == redirects and all(
        row['status'] == 200 and row['expectedSha256'] == redirect_sha
        and row['actualSha256'] != redirect_sha for row in redirects),
        'Cloture Historique : symptome de redirection different')
    home = [row['managedArchiveSha256'] for row in rows if row.get('mode') == 'server-home']
    cycle.require(len(home) == 2 and len(set(home)) == 1 and re.fullmatch('[0-9a-f]{64}', home[0]),
                  'Cloture Historique : archive attestee de l accueil absente')
    original['managedArchiveSha256'] = home[0]
    cycle.write(root/'original.json', original)


def backend(cycle, root):
    state = cycle.standard_sources.load('production-release-state.py')
    source = cycle.standard_sources.load('standard-source-publish.py')
    original = cycle.read(root/'original.json')
    expected = cycle.read(root/'after/production-after.json')['functions']
    observed = state.inventory()
    rows = sorted(map(state.identity, observed), key=lambda row: row['name'])
    cycle.require(rows == sorted(expected, key=lambda row: row['name']), 'Cloture Historique : derive des fonctions')
    selected, = (row for row in observed if row['name'] == READER)
    cycle.require(selected.get('labels', {}).get('livepalmes-commit') == CANDIDATE, 'Cloture Historique : label source different')
    archive = source.attest_content(selected, state, lambda data: hashlib.sha256(data).hexdigest()
                                     == original['managedArchiveSha256'])
    cycle.write(root/'backend.json', {'functions': rows, 'archive': archive})


def hosting(cycle, root):
    state = cycle.standard_sources.load('production-release-state.py')
    source = cycle.standard_sources.load('standard-source-publish.py')
    verifier = cycle.standard_sources.load('verify-production-receipt.py')
    archive = cycle.read(root/'backend.json')
    original = cycle.read(root/'original.json')
    url = 'https://firebasehosting.googleapis.com/v1beta1/sites/livepalmes/releases?pageSize=1'

    def check_hosting():
        row = state.request(url)['releases'][0]
        cycle.require({'name': row['name'], 'version': row['version']['name']} == HOSTING
                      and row.get('message') == f'LivePalmes {CANDIDATE} run {ORIGIN}',
                      'Cloture Historique : derive Hosting')

    check_hosting()
    source.hosting(cycle.ROOT, root/'plan', root/'pages.json', archive_sha=archive['archive']['archiveSha256'])
    check_hosting()
    cycle.require(origin_matches(cycle.latest_run_info('livepalmes-production-release.yml')),
                  'Cloture Historique : nouvelle tentative PROD')
    request = cycle.read(root/'plan/request.json')
    manifest = cycle.source_policy(request).manifest(root/'plan', request)
    run_id = int(os.environ['GITHUB_RUN_ID'])
    page_counts = verifier.verify_pages(cycle, manifest, cycle.read(root/'pages.json'), run_id)
    cycle.write(root/'closure.json', {
        'schema': 1, 'closureRun': run_id, 'original': original, 'backend': archive,
        'pages': page_counts,
    })


def accept(cycle, root, current):
    if not origin_matches(current):
        return False
    runs = cycle.gh(endpoint('workflows/livepalmes-production-readiness.yml/runs?branch=main&event=workflow_dispatch&per_page=30'))
    attempts = [item for item in runs['workflow_runs'] if item.get('display_title') == TITLE]
    cycle.require(attempts, 'Cloture Historique officielle absente')
    item = attempts[0]
    number = item['id']
    proof = root/'history-closure'
    producer = cycle.artifact(number, ARTIFACT, proof, WORKFLOW)
    cycle.require(producer['display_title'] == TITLE, 'Cloture Historique : workflow inattendu')
    cycle.git('merge-base','--is-ancestor',producer['head_sha'],'HEAD')
    jobs = cycle.gh(endpoint(f'runs/{number}/attempts/1/jobs?per_page=100'))['jobs']
    cycle.require(all(len([job for job in jobs if job['name'] == name and job['conclusion'] == 'success']) == 1
                      for name in ('verify_controller','history_closure')), 'Cloture Historique : controles absents')
    run = metadata(cycle)
    receipt = cycle.read(proof/'closure.json')
    original = receipt['original']
    cycle.require(receipt['schema'] == 1 and receipt['closureRun'] == number and original['productionRun'] == ORIGIN
                  and original['toolingCommit'] == ORIGIN_HEAD and original['candidate'] == CANDIDATE
                  and original['hosting'] == HOSTING and original['activeFunctions'] == 119
                  and original['selectedSources'] == ['readNapPublicSwimmer']
                  and original['backupVerifiedBeforePublication'] is True
                  and receipt['pages'] == {'staticFilesVerified': 38, 'redirectsVerified': 1, 'serverHomeHeadVerified': 2},
                  'Cloture Historique : recu incompatible')
    for name, suffix in [('release-plan','production-plan'), ('production-after','production-state'),
                         ('production-hosting-after','production-hosting')]:
        cycle.require(cycle.artifact(ORIGIN, name, root/suffix) == run, 'Cloture Historique : artefact hors tentative')
    request = cycle.read(root/'production-plan/request.json')
    manifest = cycle.source_policy(request).manifest(root/'production-plan', request)
    verifier = cycle.standard_sources.load('verify-production-receipt.py')
    pages = cycle.read(proof/'pages.json')
    old_pages = cycle.read(root/'production-hosting/production-standard-hosting-check.json')
    cycle.require(verifier.verify_pages(cycle, manifest, pages, number) == receipt['pages']
                  and cycle.read(root/'production-hosting/production-hosting-after.json') == HOSTING
                  and {row['managedArchiveSha256'] for row in pages+old_pages if row.get('mode') == 'server-home'}
                  == {original['managedArchiveSha256']}, 'Cloture Historique : recu Hosting incompatible')
    after = cycle.read(root/'production-state/production-after.json')['functions']
    backend_proof = receipt['backend']
    archive = backend_proof['archive']
    cycle.require(backend_proof['functions'] == sorted(after, key=lambda row: row['name'])
                  and any(row['name'] == READER and row == archive['identity'] for row in after)
                  and archive['archiveSha256'] == original['managedArchiveSha256']
                  and archive['allPathsAndFileBytesIdentical'] is True
                  and archive['generationReadAndReferencesRechecked'] is True,
                  'Cloture Historique : recu backend incompatible')
    return True


if __name__ == '__main__':
    import importlib.util
    spec = importlib.util.spec_from_file_location('release_cycle', Path(__file__).with_name('release-cycle.py'))
    cycle = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(cycle)
    phase, directory = sys.argv[1:]
    {'prepare': prepare, 'backend': backend, 'hosting': hosting}[phase](cycle, Path(directory))
