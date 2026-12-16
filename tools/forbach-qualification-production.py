"""Bind the Forbach correction to its verified single-function plan and preserve Hosting."""
import json
from pathlib import Path
import sys

CANDIDATE = 'a8da1f00c819f33b38f318a04288d01cfcb013d0'
FUNCTION = 'processEngagementQualificationJob'
PREPARATION = '49878127038'
READINESS = '49878633355'
MANIFEST_SHA256 = 'faf7125d261f5810b0b805d38a03f8a900da379531fc83515ec1edbffb194eb8'
READINESS_WORKFLOW = '.github/workflows/livepalmes-production-readiness.yml'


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


if __name__ == '__main__':
    before, after = (json.loads(Path(arg).read_bytes()) for arg in sys.argv[1:])
    assert_hosting_preserved(before['hosting'], after)
    print('Release et version Hosting conservées.')
