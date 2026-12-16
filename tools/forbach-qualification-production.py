"""Bind the Forbach correction to its verified single-function plan and preserve Hosting."""
import json
import os
from pathlib import Path
import shutil
import sys

CANDIDATE = 'a8da1f00c819f33b38f318a04288d01cfcb013d0'
FUNCTION = 'processEngagementQualificationJob'
PREPARATION = '49878127038'
READINESS = '49878633355'
MANIFEST_SHA256 = 'faf7125d261f5810b0b805d38a03f8a900da379531fc83515ec1edbffb194eb8'
READINESS_WORKFLOW = '.github/workflows/livepalmes-production-readiness.yml'
ORIGIN = 49883629440
ORIGIN_JOB = 153726275705
ORIGIN_HEAD = '0992be1c5ccc3af7852f3a455bfe29c2da4c6b52'
OBSERVATION = 49884611351
RELEASE_WORKFLOW = '.github/workflows/livepalmes-production-release.yml'
ORIGINAL_ARTIFACTS = {
    'release-plan': (17038754797, '0a06d2bfeedca0025cd15d7b3b4b5c77c2978a7cab680e5697769b77238e5355'),
    'production-after': (17038433337, '65332f3281e50aa68501fafb823a9633721a801aae171dc1c83816807b870a8b'),
    'production-hosting-after': (17039237145, 'a61807d02969d45080621b2459cc4fdb62307b701ffb3953c731beeb28b695ff'),
    'production-code-backup': (17041075269, '0c6b11b45b8340ce91fd3c884e6e253a1f4b6cb895922b815661d2bd83b3e62c'),
}


def validate_plan(root, request, preparation, resume, readiness, cycle):
    cycle.require((preparation, resume, readiness) == (PREPARATION, '0', READINESS),
                  'Forbach : plan et prérequis officiels exacts, reprise interdite')
    policy = cycle.source_policy(request)
    manifest = policy.manifest(root, request)
    cycle.require(policy.digest(manifest) == MANIFEST_SHA256
                  and cycle.read(root / 'selection.json') == [FUNCTION],
                  'Forbach : manifeste ou sélection hors périmètre')
    for kind in ('backend', 'hosting'):
        destination = root / ('forbach-readiness-' + kind)
        cycle.artifact(int(readiness), 'production-prerequisites-' + kind, destination, READINESS_WORKFLOW)
        report = cycle.read(destination / f'prerequisites-{kind}.json')
        cycle.require(report.get('schema') == 1 and report.get('kind') == kind
                      and report.get('planRun') == int(preparation) and report.get('candidate') == CANDIDATE
                      and report.get('ready') is report.get('readOnly') is True
                      and report.get('missingPermissions') == [], 'Forbach : prérequis incompatibles ' + kind)
        if kind == 'backend':
            scope = report['standardSources']
            cycle.require(scope['manifestSha256'] == MANIFEST_SHA256 and scope['existingSources'] == [FUNCTION]
                          and scope['retainedFunctions'] == 119
                          and scope['configurationChanges'] is scope['bindingChanges'] is False,
                          'Forbach : reçu backend hors périmètre')


def assert_hosting_preserved(before, observed):
    identity = {field: before[field] for field in ('name', 'version')}
    if observed != identity:
        raise ValueError('Forbach : la release Hosting active diffère de la référence sauvegardée')


def original_run(run):
    return (run.get('id') == ORIGIN and run.get('head_sha') == ORIGIN_HEAD
            and run.get('head_branch') == 'main' and run.get('path') == RELEASE_WORKFLOW
            and run.get('run_attempt') == 1 and run.get('status') == 'completed'
            and run.get('conclusion') == 'failure')


def verify_failed_conclusion(run, job, require):
    require(original_run(run) and job.get('id') == ORIGIN_JOB and job.get('conclusion') == 'failure'
            and [step['name'] for step in job['steps'] if step['conclusion'] == 'failure'] == ['Conclure'],
            'Forbach : échec différent de la conclusion Hosting connue')


def verify_observation(reports, result, after, require):
    require(result['productionRun'] == ORIGIN and result['candidate'] == CANDIDATE
            and result['selectedSources'] == [FUNCTION] and result['activeFunctions'] == 120
            and result['hostingPublished'] is False and result['sourceArchivesVerified'] == 1,
            'Forbach : publication originale différente')
    for kind, report in reports.items():
        require(report['schema'] == 1 and report['kind'] == kind and report['candidate'] == CANDIDATE
                and report['run'] == OBSERVATION and report['toolingCommit'] == ORIGIN_HEAD
                and report['readOnly'] is report['discoveryComplete'] is True
                and report['publicationAllowed'] is False
                and report['iamWrites'] == report['rulesWrites'] == report['businessInvocations'] == 0,
                'Forbach : observation incompatible ' + kind)
    hosting = reports['hosting']['hosting']
    require(result['hosting'] == {'name': hosting['name'], 'version': hosting['version']['name']},
            'Forbach : dérive Hosting après publication')
    backend = reports['backend']['functions']
    identities = [{key: row[key] for key in ('name', 'state', 'updateTime', 'revision')} for row in backend]
    installed = [row for row in backend if row['name'].endswith('/' + FUNCTION)]
    require(sorted(identities, key=lambda row: row['name']) == sorted(after['functions'], key=lambda row: row['name'])
            and len(installed) == 1 and installed[0]['commit'] == CANDIDATE,
            'Forbach : dérive des révisions après publication')


def accept(cycle, root, current):
    if not original_run(current):
        return False
    endpoint = 'repos/' + os.environ['GITHUB_REPOSITORY'] + '/actions/'
    verifier = cycle.standard_sources.load('verify-production-receipt.py')
    original = root / 'forbach-original'
    items = cycle.gh(endpoint + f'runs/{ORIGIN}/artifacts?per_page=100')['artifacts']
    for name, folder in verifier.ARTIFACTS.items():
        artifact_id, digest = ORIGINAL_ARTIFACTS[name]
        matches = [row for row in items if row['name'] == name and not row['expired']]
        cycle.require(len(matches) == 1 and matches[0]['id'] == artifact_id
                      and matches[0]['digest'] == 'sha256:' + digest, 'Forbach : artefact original différent')
        cycle.require(original_run(cycle.artifact(ORIGIN, name, original / folder)), 'Forbach : origine inattendue')
    jobs = cycle.gh(endpoint + f'runs/{ORIGIN}/attempts/1/jobs?per_page=100')['jobs']
    releases = [job for job in jobs if job['name'] == 'release']
    cycle.require(len(releases) == 1 and all(job['conclusion'] in ('success', 'skipped')
                  for job in jobs if job['name'] != 'release'), 'Forbach : contrôles du run original incomplets')
    result = verifier.verify(cycle, original, current, releases[0])
    reports = {}
    for kind in ('backend', 'hosting'):
        destination = root / ('forbach-observation-' + kind)
        run = cycle.artifact(OBSERVATION, 'production-discovery-' + kind, destination, READINESS_WORKFLOW)
        cycle.require(run['head_sha'] == ORIGIN_HEAD, 'Forbach : contrôleur d’observation différent')
        reports[kind] = cycle.read(destination / f'production-discovery-{kind}.json')
    verify_observation(reports, result, cycle.read(original / 'after/production-after.json'), cycle.require)
    for folder, target in [('plan', 'production-plan'), ('after', 'production-state'), ('hosting', 'production-hosting')]:
        shutil.copytree(original / folder, root / target, dirs_exist_ok=True)
    return True


if __name__ == '__main__':
    before, after = (json.loads(Path(arg).read_bytes()) for arg in sys.argv[1:])
    assert_hosting_preserved(before['hosting'], after)
    print('Release et version Hosting conservées.')
