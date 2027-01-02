"""Reusable code releases. No Firestore, business Function or data migration calls."""
import hashlib
from functools import lru_cache
from types import SimpleNamespace
import importlib.util
import io
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import time
import urllib.request
import zipfile

ROOT = Path(__file__).resolve().parents[1]
_history_spec = importlib.util.spec_from_file_location('history_source_provenance', ROOT/'tools/history-source-provenance.py')
history_provenance = importlib.util.module_from_spec(_history_spec)
_history_spec.loader.exec_module(history_provenance)
SHA = re.compile(r"[0-9a-f]{40}\Z")
PROJECTS = {'livepalmes', 'livepalmes-test'}
PDF_FUNCTIONS = {'prepareEngagementClubRecapEmails', 'closeDueEngagementCompetitions'}
_group_spec = importlib.util.spec_from_file_location('grouped_policy', ROOT / 'tools/grouped-publication-policy.py')
grouped = importlib.util.module_from_spec(_group_spec)
_group_spec.loader.exec_module(grouped)
_bcc_spec = importlib.util.spec_from_file_location('bcc_policy', ROOT / 'tools/bcc-publication-policy.py')
bcc = importlib.util.module_from_spec(_bcc_spec)
_bcc_spec.loader.exec_module(bcc)
_license_spec = importlib.util.spec_from_file_location('license_release_policy', ROOT / 'tools/license-report-release-policy.py')
license_release = importlib.util.module_from_spec(_license_spec)
_license_spec.loader.exec_module(license_release)
_nap_spec = importlib.util.spec_from_file_location('nap_retained_policy', ROOT / 'tools/nap-retained-source-policy.py')
nap_retained = importlib.util.module_from_spec(_nap_spec)
_nap_spec.loader.exec_module(nap_retained)
_account_spec = importlib.util.spec_from_file_location('nap_account_policy', ROOT / 'tools/nap-account-release-policy.py')
nap_account = importlib.util.module_from_spec(_account_spec)
_account_spec.loader.exec_module(nap_account)
_portal_spec = importlib.util.spec_from_file_location('portal_access_ns_policy', ROOT / 'tools/portal-access-ns-release-policy.py')
portal_access_ns = importlib.util.module_from_spec(_portal_spec)
_portal_spec.loader.exec_module(portal_access_ns)
_validated_spec = importlib.util.spec_from_file_location('validated_portal_policy', ROOT / 'tools/validated-portal-release-policy.py')
validated_portal = importlib.util.module_from_spec(_validated_spec)
_validated_spec.loader.exec_module(validated_portal)
_team_spec = importlib.util.spec_from_file_location('team_trophy_policy', ROOT / 'tools/team-trophy-release-policy.py')
team_trophy = importlib.util.module_from_spec(_team_spec)
_team_spec.loader.exec_module(team_trophy)
_direct_spec = importlib.util.spec_from_file_location('direct_policy', ROOT / 'tools/direct-production-policy.py')
direct_release = importlib.util.module_from_spec(_direct_spec)
_direct_spec.loader.exec_module(direct_release)
_november_spec = importlib.util.spec_from_file_location('november_policy', ROOT / 'tools/november-validated-release-policy.py')
november_release = importlib.util.module_from_spec(_november_spec)
_november_spec.loader.exec_module(november_release)
_november10_spec = importlib.util.spec_from_file_location('november10_policy', ROOT / 'tools/november10-validated-release-policy.py')
november10_release = importlib.util.module_from_spec(_november10_spec)
_november10_spec.loader.exec_module(november10_release)
_reference_cleanup_spec = importlib.util.spec_from_file_location('reference_cleanup_policy', ROOT / 'tools/reference-cleanup-production-policy.py')
reference_cleanup = importlib.util.module_from_spec(_reference_cleanup_spec)
_reference_cleanup_spec.loader.exec_module(reference_cleanup)
_public_navigation_direct_spec = importlib.util.spec_from_file_location('public_navigation_direct_policy', ROOT / 'tools/public-navigation-direct-production-policy.py')
public_navigation_direct = importlib.util.module_from_spec(_public_navigation_direct_spec)
_public_navigation_direct_spec.loader.exec_module(public_navigation_direct)
_direct_reliability_spec = importlib.util.spec_from_file_location('direct_reliability_policy', ROOT / 'tools/direct-reliability-production-policy.py')
direct_reliability = importlib.util.module_from_spec(_direct_reliability_spec)
_direct_reliability_spec.loader.exec_module(direct_reliability)
_direct_realtime_spec = importlib.util.spec_from_file_location('direct_realtime_policy', ROOT / 'tools/direct-realtime-production-policy.py')
direct_realtime = importlib.util.module_from_spec(_direct_realtime_spec)
_direct_realtime_spec.loader.exec_module(direct_realtime)
_public_navigation_touch_spec = importlib.util.spec_from_file_location('public_navigation_touch_policy', ROOT / 'tools/public-navigation-touch-production-policy.py')
public_navigation_touch = importlib.util.module_from_spec(_public_navigation_touch_spec)
_public_navigation_touch_spec.loader.exec_module(public_navigation_touch)

_standard_spec = importlib.util.spec_from_file_location('standard_source_policy', ROOT/'tools/standard-source-policy.py')
standard_sources = importlib.util.module_from_spec(_standard_spec)
_standard_spec.loader.exec_module(standard_sources)
_source_router = standard_sources.load('production-source-policy.py')
http_headers = standard_sources.load('http-headers-production-policy.py')
direct_csp = standard_sources.load('direct-csp-production-policy.py')
forbach = standard_sources.load('forbach-qualification-production.py')


def source_policy(value):
    return _source_router.for_request(value) if value.get('standardSources', {}).get('schema') == 2 or any(k in value for k in ['a6ReliabilityRelease', 'a4DependenciesRelease', 'a5RetirementRelease', 'clubPaymentPdfRelease', 'organizerFeesRelease', 'officialReviewRelease', 'publicPrivacyRelease', 'publicAccessRelease', 'accessRevocationRelease', 'portalSessionPrepareRelease', 'portalSessionEnforcementRelease', 'optionalAccessObservationRelease']) else standard_sources


def approved_license_report_functions(value):
    return license_release.approved(value)


def approved_bcc_functions(value):
    return bcc.for_request(value).approved(value)



def approved_grouped_functions(value):
    return grouped.approved(value)



def approved_pdf_functions(value):
    names = value.get('additionalPdfFunctions', [])
    require(isinstance(names, list) and len(names) == len(set(names)) and set(names).issubset(PDF_FUNCTIONS), 'Extension PDF interdite')
    require(not names or (set(names) == PDF_FUNCTIONS and value.get('additionalPdfApproval')), 'Accord specifique des deux traitements PDF requis')
    return names


DTN_FUNCTIONS = {'resumePerformancePublicationJobs', 'resolveEngagementSwimmerChangeRequest'}


def approved_dtn_functions(value):
    names = value.get('additionalDtnFunctions', [])
    require(isinstance(names, list) and all(isinstance(n, str) for n in names) and len(names) == len(set(names)) and set(names).issubset(DTN_FUNCTIONS), 'Extension DTN interdite')
    require(not names or (set(names) == DTN_FUNCTIONS and value.get('additionalDtnApproval')), 'Accord specifique des deux traitements DTN requis')
    return names


def approved_native_identity_secret(value):
    approval = value.get('nativeIdentityNapSecretApproval')
    if approval is None:
        return False
    require(isinstance(approval, str) and bool(approval.strip())
            and 'resolveEngagementSwimmerChangeRequest' in approved_dtn_functions(value),
            'Accord specifique de liaison NAP pour les corrections requis')
    return True


def approved_extra_functions(value):
    approved_native_identity_secret(value)
    names = approved_pdf_functions(value) + approved_dtn_functions(value) + approved_notification_functions(value) + approved_public_nap_functions(value) + approved_access_request_functions(value) + approved_club_directory_functions(value) + approved_grouped_functions(value) + approved_bcc_functions(value) + approved_license_report_functions(value) + nap_retained.approved(value) + nap_account.approved(value) + portal_access_ns.approved(value)
    names += validated_portal.approved(value)
    names += team_trophy.approved(value)
    names += direct_release.approved(value)
    names += november_release.approved(value)
    names += november10_release.approved(value)
    names += reference_cleanup.approved(value)
    names += public_navigation_direct.approved(value)
    names += direct_reliability.approved(value)
    names += direct_realtime.approved(value)
    names += public_navigation_touch.approved(value) + source_policy(value).approved(value)
    require(len(names) == len(set(names)), 'Extensions de publication superposees')
    return names


PUBLIC_READER_IDF_PAIR = ('21d0fb8541d70c16cda397f2238820ec64cfc636', '63652ce4b8588fb1906245fbd5f6ac4c0d8c4389')
PUBLIC_READER_IDF_HASHES = ('9d936ce26b0f14b55cb2b2818e752cfd23b66da3fb6e41c53b3da8566ac01552', '161ad9f1b8cf4faa7df14427e3ee47f88edbe7b62263d34ee8b336742ba53e59')


def public_reader_idf_preservation(value):
    preservation = value.get('publicReaderIdfPreservation')
    if preservation is None:
        return None
    require((value.get('productionCommit'), value.get('candidate')) == PUBLIC_READER_IDF_PAIR
            and value.get('additionalPublicNapFunctions') == ['readNapPublicSwimmer']
            and value.get('initialAutomaticMailEnabled') is True
            and isinstance(preservation, dict) and set(preservation) == {'scope', 'revision', 'approval'}
            and preservation.get('scope') == 'idf' and type(preservation.get('revision')) is int
            and preservation['revision'] == 4
            and isinstance(preservation.get('approval'), str) and bool(preservation['approval'].strip())
            and not any(value.get(key) for key in ['additionalPdfFunctions', 'additionalDtnFunctions',
                'additionalNotificationFunctions', 'additionalAccessRequestFunctions', 'notificationMaintenancePlan',
                'notificationPilotIdfApproval', 'nativeIdentityNapSecretApproval', 'productionHomeRouting',
                'productionStaticCleanup', 'testEquivalentCandidate', 'clubDirectoryIdfPreservation',
                'additionalClubDirectoryFunctions']),
            'Conservation IDF reservee a la paire et au seul lecteur public approuves')
    return preservation


CLUB_DIRECTORY_PAIR = ('63652ce4b8588fb1906245fbd5f6ac4c0d8c4389', 'a15be36778cf62f1936f1e0b35bf873733997d5a')
CLUB_DIRECTORY_HASHES = {
    'requestEngagementClubSwimmerChange': ('0612e97ddf6e18d3f8096a9704691aaf823a4502440281f10074d56d17d82469', '92cecdba73d393139932abb17693d2e7829149211f52b40dd7d1c92b067ebc03'),
    'listEngagementSwimmerChangeRequests': ('d4a41566804def3749db04d5871a3cff2463feea35f7608ab243c75c6e43b4a0', 'd42c6ecbd319a5924b7281aa80c03e84e2ff02415561f404b13aea114cf4dac8'),
    'resolveEngagementSwimmerChangeRequest': ('b7679a41a2b1a9151acd48ef5c91bd85b902cbc8b65dbf3e7898505eca95209e', 'ed8ef83ba164424f40977286604c3c52ca421b19e62df5b92dbf88bfc732fc8f'),
}


def club_directory_idf_preservation(value):
    preservation = value.get('clubDirectoryIdfPreservation')
    names = value.get('additionalClubDirectoryFunctions', [])
    if preservation is None and not names:
        return None
    require((value.get('productionCommit'), value.get('candidate')) == CLUB_DIRECTORY_PAIR
            and isinstance(names, list) and len(names) == 3 and set(names) == set(CLUB_DIRECTORY_HASHES)
            and value.get('initialAutomaticMailEnabled') is True
            and isinstance(preservation, dict) and set(preservation) == {'scope', 'revision', 'approval'}
            and preservation.get('scope') == 'idf' and type(preservation.get('revision')) is int
            and preservation['revision'] == 4
            and isinstance(preservation.get('approval'), str) and bool(preservation['approval'].strip())
            and not any(value.get(key) for key in ['additionalPdfFunctions', 'additionalDtnFunctions',
                'additionalNotificationFunctions', 'additionalAccessRequestFunctions', 'additionalPublicNapFunctions',
                'publicReaderIdfPreservation', 'notificationMaintenancePlan', 'notificationPilotIdfApproval',
                'nativeIdentityNapSecretApproval', 'productionHomeRouting', 'productionStaticCleanup', 'testEquivalentCandidate']),
            'Repertoires club reserves a la paire, aux trois fonctions et a IDF actif approuves')
    return preservation


def approved_club_directory_functions(value):
    return list(CLUB_DIRECTORY_HASHES) if club_directory_idf_preservation(value) is not None else []


def idf_preservation(value):
    if value.get('standardSources', {}).get('schema') == 2:
        source_policy(value).approved(value)
        return None
    if http_headers.approved(value):
        return {'scope': 'all', 'httpHeadersControlsUnchanged': True}
    if direct_csp.approved(value):
        return {'scope':'all','directCspControlsUnchanged':True}
    if source_policy(value).enabled(value):
        source_policy(value).approved(value)
        return {'scope': 'all', 'standardControlsUnchanged': True}
    if public_navigation_touch.approved(value):
        return {'scope': 'all', 'publicNavigationTouchControlsUnchanged': True}
    if public_navigation_direct.approved(value):
        return {'scope': 'all', 'publicNavigationDirectControlsUnchanged': True}
    if direct_reliability.approved(value):
        return {'scope': 'all', 'directReliabilityControlsUnchanged': True}
    if direct_realtime.approved(value):
        return {'scope': 'all', 'directRealtimeControlsUnchanged': True}
    if reference_cleanup.approved(value):
        return {'scope': 'all', 'referenceCleanupControlsUnchanged': True}
    if november10_release.approved(value):
        return {'scope': 'all', 'november10ControlsUnchanged': True}
    if november_release.approved(value):
        return {'scope': 'all', 'novemberControlsUnchanged': True}
    if direct_release.approved(value):
        return {'directControlsUnchanged': True}
    if team_trophy.approved(value):
        return {'scope':'all'}
    if validated_portal.approved(value):
        return validated_portal.contract()['mailPreservation']
    # Existing reader authorization stays closed; this is a second, separately approved pair.
    if portal_access_ns.approved(value):
        return portal_access_ns.contract()['mailPreservation']
    return (nap_account.contract()['mailPreservation'] if nap_account.approved(value) else None) or (nap_retained.contract()['mailPreservation'] if nap_retained.approved(value) else None) or license_release.preservation(value) or grouped.preservation(value) or club_directory_idf_preservation(value) or public_reader_idf_preservation(value)


def approved_public_nap_functions(value):
    names = value.get('additionalPublicNapFunctions', [])
    require(isinstance(names, list) and (names == [] or names == ['readNapPublicSwimmer']), 'Extension publique NAP interdite')
    require(not names or (isinstance(value.get('additionalPublicNapApproval'), str)
            and bool(value['additionalPublicNapApproval'].strip())
            and (value.get('initialAutomaticMailEnabled') is False or public_reader_idf_preservation(value) is not None)),
            'Accord lecteur public NAP avec mails desactives requis')
    public_reader_idf_preservation(value)
    return names


NOTIFICATION_FUNCTIONS = {'updateCurrentEmailNotificationPreferences', 'disableCompetitionEmailNotifications',
    'notifyEngagementCompetitionDocuments', 'listEngagementCompetitionMailJobs',
    'prepareEngagementOpeningNotificationEmails', 'prepareEngagementClubRecapEmails',
    'sendEngagementPreparedEmails', 'processNapCompetitionNotifications', 'closeDueEngagementCompetitions'}
IDF_NOTIFICATION_FUNCTIONS = NOTIFICATION_FUNCTIONS - {'updateCurrentEmailNotificationPreferences', 'disableCompetitionEmailNotifications'}
IDF_NOTIFICATION_PAIR = ('f5e9d2067d1a73de9fad8ca29cfbfa13db97da16', '1b30062b9a68a23ac0f257a1fdc7da415d9614af')
IDF_MAILS_PAIR = ('1b30062b9a68a23ac0f257a1fdc7da415d9614af', '32d70fc20cc60ca971e9229d706aa8269556f1af')


def notification_maintenance(value):
    maintenance = value.get('notificationMaintenancePlan')
    if maintenance is None:
        return None
    require((value.get('productionCommit'), value.get('candidate')) == IDF_MAILS_PAIR
            and isinstance(maintenance, dict)
            and set(maintenance) == {'scope', 'observedRevision', 'pauseRevision', 'resumeRevision', 'noReplay', 'approval'}
            and maintenance.get('scope') == 'idf' and maintenance.get('noReplay') is True
            and all(type(maintenance.get(key)) is int for key in ['observedRevision', 'pauseRevision', 'resumeRevision'])
            and maintenance['observedRevision'] >= 0
            and maintenance.get('pauseRevision') == maintenance['observedRevision'] + 1
            and maintenance.get('resumeRevision') == maintenance['observedRevision'] + 2
            and isinstance(maintenance.get('approval'), str) and bool(maintenance['approval'].strip()),
            'Maintenance IDF hors paire ou transitions approuvees')
    return maintenance


def approved_notification_functions(value):
    names = value.get('additionalNotificationFunctions', [])
    require(isinstance(names, list) and all(isinstance(n, str) for n in names) and len(names) == len(set(names))
            and set(names).issubset(NOTIFICATION_FUNCTIONS), 'Extension notifications interdite')
    pilot = value.get('notificationPilotIdfApproval')
    if pilot is not None:
        require(isinstance(pilot, str) and bool(pilot.strip())
                and (value.get('productionCommit'), value.get('candidate')) in {IDF_NOTIFICATION_PAIR, IDF_MAILS_PAIR}
                and set(names) == IDF_NOTIFICATION_FUNCTIONS,
                'Pilote IDF hors paire ou perimetre approuve')
        if (value.get('productionCommit'), value.get('candidate')) == IDF_MAILS_PAIR:
            require(notification_maintenance(value) is not None, 'Plan de coupure/remise IDF requis')
    if value.get('notificationMaintenancePlan') is not None:
        require(pilot is not None, 'Maintenance reservee au pilote IDF explicite')
        notification_maintenance(value)
    expected = IDF_NOTIFICATION_FUNCTIONS if pilot is not None else NOTIFICATION_FUNCTIONS
    require(not names or (set(names) == expected and isinstance(value.get('additionalNotificationApproval'), str)
            and bool(value['additionalNotificationApproval'].strip()) and value.get('initialAutomaticMailEnabled') is False),
            'Accord specifique notifications avec mails desactives requis')
    return names


ACCESS_REQUEST_FUNCTIONS = {'submitEngagementAccessRequest', 'resolveEngagementAccessRequest'}
ACCESS_REQUEST_SECRETS = ['LIVEPALMES_NAP_PASSWORD', 'LIVEPALMES_SMTP_HOST', 'LIVEPALMES_SMTP_PORT',
    'LIVEPALMES_SMTP_USER', 'LIVEPALMES_SMTP_PASS', 'LIVEPALMES_SMTP_SECURE', 'LIVEPALMES_MAIL_FROM']


def approved_access_request_functions(value):
    names = value.get('additionalAccessRequestFunctions', [])
    require(isinstance(names, list) and all(isinstance(n, str) for n in names)
            and len(names) == len(set(names)) and set(names).issubset(ACCESS_REQUEST_FUNCTIONS), 'Extension demandes interdite')
    require(not names or (set(names) == ACCESS_REQUEST_FUNCTIONS
            and isinstance(value.get('additionalAccessRequestApproval'), str)
            and bool(value['additionalAccessRequestApproval'].strip())
            and value.get('initialAutomaticMailEnabled') is False
            and not any(value.get(key) for key in ['additionalPdfFunctions', 'additionalDtnFunctions',
                        'additionalNotificationFunctions', 'additionalPublicNapFunctions'])),
            'Accord exclusif des deux demandes avec mails desactives requis')
    return names


def require_access_request_selection(request, selected):
    reference_cleanup.selection(request, selected)
    public_navigation_direct.selection(request, selected)
    direct_reliability.selection(request, selected)
    direct_realtime.selection(request, selected)
    public_navigation_touch.selection(request, selected)
    november10_release.selection(request, selected)
    november_release.selection(request, selected)
    if direct_release.approved(request):
        require(sorted(selected) == direct_release.SELECTED, 'Selection Direct differente du contrat')
    team_trophy.selection(request, selected)
    validated_portal.selection(request, selected)
    portal_access_ns.selection(request, selected)
    nap_account.selection(request, selected)
    license_release.selection(request, selected)
    bcc.for_request(request).selection(request, selected)
    grouped.selection(request, selected)
    club = approved_club_directory_functions(request)
    require(not club or (len(selected) == 3 and set(selected) == set(club)),
            'Repertoires club : seules les trois fonctions sont autorisees')
    names = approved_access_request_functions(request)
    require(not names or set(selected) == set(names), 'Publication demandes : seules les deux fonctions sont autorisees')
    if public_reader_idf_preservation(request) is not None:
        require(selected == ['readNapPublicSwimmer'], 'Conservation IDF : seul le lecteur public existant est autorise')


def require(value, message):
    if not value:
        raise ValueError(message)


def run(args, cwd=None):
    return subprocess.check_output(args, cwd=cwd, text=True).strip()


def git(*args):
    return run(['git', *history_provenance.resolve_git_arguments(ROOT, args)], ROOT)


def read(path):
    return json.loads(Path(path).read_text(encoding='utf8'))


def write(path, value):
    Path(path).parent.mkdir(parents=True, exist_ok=True)
    Path(path).write_text(json.dumps(value, indent=2, ensure_ascii=False) + '\n', encoding='utf8')


def output(**values):
    with open(os.environ['GITHUB_OUTPUT'], 'a') as file:
        for key, value in values.items():
            require('\n' not in str(value), 'Sortie invalide')
            file.write(f'{key}={value}\n')


def safe_functions(root, project='livepalmes'):
    require(project in PROJECTS, 'Projet interdit')
    isolated = os.environ.get('PRODUCTION_ISOLATED_INPUTS')
    if isolated and project == 'livepalmes':
        value = read(isolated)
        require(value['candidate'] == os.environ['CANDIDATE_SHA'], 'Liste isolee hors candidat')
        return value['safe']
    return json.loads(run(['node', '-e', 'const {ALL_SAFE_LOTS,activeLotFunctions,TEST_NON_MAIL_FUNCTIONS=[]}=require(process.argv[1]);console.log(JSON.stringify(ALL_SAFE_LOTS.flatMap(activeLotFunctions).concat(process.argv[2]==="livepalmes-test"?TEST_NON_MAIL_FUNCTIONS:[])))', str(Path(root).resolve() / 'tools/firebase-test-backend-lots.js'), project]))


@lru_cache(maxsize=64)
def history_identity_fingerprint(sha):
    entry = 'functions/nap-history-identity-production.js'
    if not history_provenance.exists(ROOT, sha):
        return {}
    # The origin was resolved as a real Git commit above. This lookup neither
    # applies historical aliases nor invokes either legacy comparator.
    found = subprocess.check_output(['git', 'ls-tree', '--name-only', sha, '--', entry],
                                   cwd=ROOT, text=True).strip()
    if not found:
        return {}
    require(found == entry, 'Entree Git des identites invalide')
    result = json.loads(run(['node', str(ROOT / 'tools/history-identity-source-fingerprint.js'), str(ROOT), sha]))
    require(set(result) == {'manageNapHistoryIdentity'}
            and re.fullmatch('[0-9a-f]{64}', result['manageNapHistoryIdentity']), 'Empreinte autonome invalide')
    return result


@lru_cache(maxsize=64)
def backend_fingerprints(sha):
    require(isinstance(sha, str) and SHA.fullmatch(sha), 'Commit backend absent')
    common = history_provenance.fingerprints(ROOT, sha, 'legacy', lambda ref:
        json.loads(run(['node', str(ROOT / 'tools/release-function-fingerprints.js'), str(ROOT), ref]))['functions'])
    return common | history_identity_fingerprint(sha)


@lru_cache(maxsize=64)
def production_conservative_fingerprints(sha):
    raw = backend_fingerprints(sha)
    if not history_provenance.exists(ROOT, sha):
        return raw
    registry = 'tools/firebase-test-backend-lots.js'
    if git('ls-tree', sha, '--', registry).split()[:3] != ['100644', 'blob', '499cc562e1a18f6309e00091a8fa0966f7dfbb6d']:
        return raw
    builder = 'tools/prepare-production-functions.js'
    if git('ls-tree', sha, '--', builder).split()[:3] != ['100644', 'blob', '1f06e059d7b9379915d12f9a84f8f3d418232a35']:
        return raw
    projection = json.loads(run(['node', str(ROOT/'tools/production-registry-comparison.js'), str(ROOT), sha]))
    standalone = history_identity_fingerprint(sha)
    require((projection['raw'] | standalone) == raw and set(projection['qualified']) == set(projection['raw']),
            'Reconstruction du contrôle historique PROD inexacte')
    return projection['qualified'] | standalone


@lru_cache(maxsize=64)
def test_backend_fingerprints(sha):
    require(isinstance(sha, str) and SHA.fullmatch(sha), 'Commit backend TEST absent')
    return history_provenance.fingerprints(ROOT, sha, 'test-selection', lambda ref:
        json.loads(run(['node', str(ROOT / 'tools/release-test-function-fingerprints.js'), str(ROOT), ref]))['functions'])


@lru_cache(maxsize=64)
def production_selection_fingerprints(sha):
    require(isinstance(sha, str) and SHA.fullmatch(sha), 'Commit backend PROD absent')
    common = history_provenance.fingerprints(ROOT, sha, 'production-selection', lambda ref:
        json.loads(run(['node', str(ROOT / 'tools/release-production-function-fingerprints.js'), str(ROOT), ref]))['functions'])
    return common | history_identity_fingerprint(sha)


def needs_function(function, name, candidate, *, project='livepalmes'):
    require(project in PROJECTS, 'Projet de comparaison interdit')
    fingerprints = test_backend_fingerprints if project == 'livepalmes-test' else production_selection_fingerprints
    if not function or function.get('state') != 'ACTIVE':
        return True
    old = function.get('commit')
    if not old or not SHA.fullmatch(old):
        return True
    try:
        previous = fingerprints(old)
    except (ValueError, subprocess.CalledProcessError):
        return True  # Unknown provenance: republish; never guess equivalence.
    if name not in previous and not history_provenance.exists(ROOT, old):
        raise history_provenance.ProvenanceError('Fonction absente des preuves historiques : '+name)
    desired = fingerprints(candidate)
    require(name in desired, 'Export candidat absent: ' + name)
    return previous.get(name) != desired[name]


def latest_run_info(workflow, skip=0, reuse_revisions=False):
    require(not reuse_revisions or workflow == 'livepalmes-test-common.yml', 'Reutilisation par revision reservee aux preuves TEST')
    runs = gh(f'repos/{os.environ["GITHUB_REPOSITORY"]}/actions/workflows/{workflow}/runs?branch=main&event=workflow_dispatch&per_page=20')['workflow_runs']
    runs = [r for r in runs if r['id'] != int(skip)]
    if workflow == 'livepalmes-test-common.yml':
        runs = [r for r in runs if r.get('display_title') != 'Verification TEST sans deploiement']
        cancelled = [r['id'] for r in runs if r.get('status') == 'completed' and r.get('conclusion') == 'cancelled']
        if cancelled:
            print(f'Lancements TEST annules exclus des preuves : {cancelled}; comparaison exacte des revisions conservee')
        runs = [r for r in runs if r['id'] not in cancelled]
    if reuse_revisions:
        # An unsuccessful run is never evidence. Its unchanged functions may
        # still match an earlier successful proof exactly; changed revisions
        # remain untrusted in matching_functions and block Hosting-only mode.
        runs = [r for r in runs if r.get('status') == 'completed' and r.get('conclusion') == 'success']
        # A queued obsolete run may only coordinate a successor, without publishing.
        # Skip only an explicitly skipped deployment job; never treat it as proof.
        while runs:
            jobs = gh(f'repos/{os.environ["GITHUB_REPOSITORY"]}/actions/runs/{runs[0]["id"]}/jobs?per_page=100').get('jobs', [])
            if not any(j.get('name') == 'test' and j.get('conclusion') == 'skipped' for j in jobs):
                break
            print(f'Lancement TEST {runs[0]["id"]} de coordination sans publication exclu des preuves')
            runs.pop(0)
    require(runs, 'Aucune publication de reference')
    return runs[0]


def latest_run(workflow, skip=0, reuse_revisions=False, verify_failed_reference=None):
    current = latest_run_info(workflow, skip, reuse_revisions)
    if (workflow == 'livepalmes-production-release.yml' and not skip and verify_failed_reference
            and current['status'] == 'completed' and current['conclusion'] == 'failure'
            and verify_failed_reference(current)):
        return current['id']
    require(current['status'] == 'completed' and current['conclusion'] == 'success', 'Derniere publication non terminee ou en echec : examen requis')
    return current['id']


def matching_functions(proof, current):
    """Trust revisions individually; a Hosting or another Function change is unrelated."""
    recorded = {f['name']: f for f in proof.get('state', {}).get('functions', [])}
    return {f['name'] for f in current['functions']
            if f.get('revision') and f.get('updateTime') and f.get('commit')
            and f.get('state') == 'ACTIVE' and recorded.get(f['name']) == f}


A5_SOURCE_ANCHOR = 'a64e3a1f96209227f97fb35f9723e05889783717'


def a5_receipt_functions(current):
    if not any(f.get('commit') == A5_SOURCE_ANCHOR for f in current.get('functions', [])):
        return []
    closed = standard_sources.load('a5-legacy-direct-policy.py').scope()
    return [f for f in current['functions'] if f.get('commit') == A5_SOURCE_ANCHOR
            and f['name'].split('/')[-1] in closed['functions']]


def a5_retirement_test_evidence(directory, current):
    # Independently authenticate the five installed A5 receipts. A historical
    # reader failure must not discard an already valid, unrelated receipt.
    rows = a5_receipt_functions(current)
    if not rows:
        return set()
    standard = standard_sources.load('publish-test-standard-sources.py')
    return standard.trusted_revisions(directory, {'functions': rows}, SimpleNamespace(
        gh=gh, artifact=artifact, read=read, matching_functions=matching_functions,
        test_backend_fingerprints=test_backend_fingerprints))


def targeted_test_evidence(directory, current):
    trusted = set()
    repo = os.environ['GITHUB_REPOSITORY']
    runs = gh(f'repos/{repo}/actions/workflows/livepalmes-test-backend.yml/runs?branch=main&per_page=20')['workflow_runs']
    for info in runs:
        if info['status'] != 'completed' or info['conclusion'] != 'success' or info.get('run_attempt', 1) != 1:
            continue
        if not any(f.get('commit') == info['head_sha'] and f['name'] not in trusted for f in current['functions']):
            continue
        destination = Path(directory) / ('backend-' + str(info['id']))
        try:
            source = artifact(info['id'], 'test-backend-proof', destination, '.github/workflows/livepalmes-test-backend.yml')
            proof = read(destination / 'test-backend-proof.json')
            require(proof.get('schema') == 1 and proof.get('candidate') == source['head_sha'], 'Preuve backend invalide')
            require(all(f.get('commit') == proof['candidate'] for f in proof['state']['functions']), 'Commit backend non atteste')
            trusted.update(matching_functions(proof, current))
        except (ValueError, KeyError, subprocess.CalledProcessError, urllib.error.HTTPError) as error:
            print(f"Preuve backend {info['id']} non reutilisable : {error}")
    # Closed import source complement only. Its receipt never authorizes another
    # mail-workflow lot or removes a dependency/revision selection requirement.
    spec = importlib.util.spec_from_file_location('import_source_evidence', ROOT / 'tools/publish-test-import-sources.py')
    import_sources = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(import_sources)
    trusted.update(import_sources.trusted_revisions(directory, current, SimpleNamespace(
        gh=gh, artifact=artifact, read=read, matching_functions=matching_functions,
        test_backend_fingerprints=test_backend_fingerprints)))
    spec = importlib.util.spec_from_file_location('standard_test_evidence', ROOT/'tools/publish-test-standard-sources.py')
    standard_test = importlib.util.module_from_spec(spec); spec.loader.exec_module(standard_test)
    a5_names = {f['name'] for f in a5_receipt_functions(current)}
    other_current = {**current, 'functions': [f for f in current['functions'] if f['name'] not in a5_names]}
    trusted.update(standard_test.trusted_revisions(directory, other_current, SimpleNamespace(
        gh=gh, artifact=artifact, read=read, matching_functions=matching_functions,
        test_backend_fingerprints=test_backend_fingerprints)))
    # Direct is independently closed to its two calculated consumers and contract.
    spec = importlib.util.spec_from_file_location('public_navigation_touch_source_evidence', ROOT / 'tools/publish-test-public-navigation-touch-sources.py')
    touch_sources = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(touch_sources)
    trusted.update(touch_sources.publisher.trusted_revisions(directory, current, SimpleNamespace(
        gh=gh, artifact=artifact, read=read, matching_functions=matching_functions,
        test_backend_fingerprints=test_backend_fingerprints)))
    spec = importlib.util.spec_from_file_location('public_navigation_source_evidence', ROOT / 'tools/publish-test-public-navigation-sources.py')
    navigation_sources = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(navigation_sources)
    trusted.update(navigation_sources.publisher.trusted_revisions(directory, current, SimpleNamespace(
        gh=gh, artifact=artifact, read=read, matching_functions=matching_functions,
        test_backend_fingerprints=test_backend_fingerprints)))
    spec = importlib.util.spec_from_file_location('direct_realtime_source_evidence', ROOT / 'tools/publish-test-direct-realtime-sources.py')
    realtime_sources = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(realtime_sources)
    trusted.update(realtime_sources.publisher.trusted_revisions(directory, current, SimpleNamespace(
        gh=gh, artifact=artifact, read=read, matching_functions=matching_functions,
        test_backend_fingerprints=test_backend_fingerprints)))
    spec = importlib.util.spec_from_file_location('direct_reliability_source_evidence', ROOT / 'tools/publish-test-direct-reliability-sources.py')
    reliability_sources = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(reliability_sources)
    trusted.update(reliability_sources.publisher.trusted_revisions(directory, current, SimpleNamespace(
        gh=gh, artifact=artifact, read=read, matching_functions=matching_functions,
        test_backend_fingerprints=test_backend_fingerprints)))
    spec = importlib.util.spec_from_file_location('direct_archive_source_evidence', ROOT / 'tools/publish-test-direct-archive-sources.py')
    archive_sources = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(archive_sources)
    trusted.update(archive_sources.publisher.trusted_revisions(directory, current, SimpleNamespace(
        gh=gh, artifact=artifact, read=read, matching_functions=matching_functions,
        test_backend_fingerprints=test_backend_fingerprints)))
    spec = importlib.util.spec_from_file_location('direct_source_evidence', ROOT / 'tools/publish-test-direct-sources.py')
    direct_sources = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(direct_sources)
    trusted.update(direct_sources.trusted_revisions(directory, current, SimpleNamespace(
        gh=gh, artifact=artifact, read=read, matching_functions=matching_functions,
        test_backend_fingerprints=test_backend_fingerprints)))
    spec = importlib.util.spec_from_file_location('direct_layout_evidence', ROOT / 'tools/publish-test-direct-layout-sources.py')
    layout_sources = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(layout_sources)
    trusted.update(layout_sources.publisher.trusted_revisions(directory, current, SimpleNamespace(
        gh=gh, artifact=artifact, read=read, matching_functions=matching_functions,
        test_backend_fingerprints=test_backend_fingerprints)))
    spec = importlib.util.spec_from_file_location('direct_access_evidence', ROOT / 'tools/publish-test-direct-access-sources.py')
    access_sources = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(access_sources)
    trusted.update(access_sources.publisher.trusted_revisions(directory, current, SimpleNamespace(
        gh=gh, artifact=artifact, read=read, matching_functions=matching_functions,
        test_backend_fingerprints=test_backend_fingerprints)))
    spec = importlib.util.spec_from_file_location('direct_public_evidence', ROOT / 'tools/publish-test-direct-public-sources.py')
    public_sources = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(public_sources)
    trusted.update(public_sources.publisher.trusted_revisions(directory, current, SimpleNamespace(
        gh=gh, artifact=artifact, read=read, matching_functions=matching_functions,
        test_backend_fingerprints=test_backend_fingerprints)))
    spec = importlib.util.spec_from_file_location('direct_participation_evidence', ROOT / 'tools/publish-test-direct-participation-sources.py')
    participation_sources = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(participation_sources)
    trusted.update(participation_sources.publisher.trusted_revisions(directory, current, SimpleNamespace(
        gh=gh, artifact=artifact, read=read, matching_functions=matching_functions,
        test_backend_fingerprints=test_backend_fingerprints)))
    spec = importlib.util.spec_from_file_location('direct_import_evidence', ROOT / 'tools/publish-test-direct-import-sources.py')
    import_direct_sources = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(import_direct_sources)
    trusted.update(import_direct_sources.publisher.trusted_revisions(directory, current, SimpleNamespace(
        gh=gh, artifact=artifact, read=read, matching_functions=matching_functions,
        test_backend_fingerprints=test_backend_fingerprints)))
    spec = importlib.util.spec_from_file_location('reference_cleanup_evidence', ROOT / 'tools/publish-test-reference-cleanup-sources.py')
    reference_sources = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(reference_sources)
    trusted.update(reference_sources.trusted_revisions(directory, current, SimpleNamespace(
        gh=gh, artifact=artifact, read=read, matching_functions=matching_functions,
        test_backend_fingerprints=test_backend_fingerprints)))
    spec = importlib.util.spec_from_file_location('club_recovery_evidence', ROOT / 'tools/publish-test-reference-recovery-sources.py')
    recovery_sources = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(recovery_sources)
    trusted.update(recovery_sources.trusted_revisions(directory, current, SimpleNamespace(
        gh=gh, artifact=artifact, read=read, matching_functions=matching_functions,
        test_backend_fingerprints=test_backend_fingerprints)))
    spec = importlib.util.spec_from_file_location('swimmer_cleanup_evidence', ROOT / 'tools/publish-test-swimmer-reference-cleanup-sources.py')
    swimmer_sources = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(swimmer_sources)
    trusted.update(swimmer_sources.publisher.trusted_revisions(directory, current, SimpleNamespace(
        gh=gh, artifact=artifact, read=read, matching_functions=matching_functions,
        test_backend_fingerprints=test_backend_fingerprints)))
    spec = importlib.util.spec_from_file_location('reference_migration_cleanup_evidence', ROOT / 'tools/publish-test-reference-migration-cleanup-sources.py')
    migration_sources = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(migration_sources)
    trusted.update(migration_sources.publisher.trusted_revisions(directory, current, SimpleNamespace(
        gh=gh, artifact=artifact, read=read, matching_functions=matching_functions,
        test_backend_fingerprints=test_backend_fingerprints)))
    # The explicitly authorized recipe switch updates the SQL secret alias as
    # well as the connection module, so it has its own authenticated receipts.
    try:
        runs = gh(f'repos/{repo}/actions/workflows/livepalmes-test-nap-recipe.yml/runs?branch=main&per_page=10')['workflow_runs']
        for info in runs:
            if (info.get('status') != 'completed' or info.get('conclusion') != 'success' or info.get('run_attempt', 1) != 1
                    or not any(f.get('commit') == info.get('head_sha') for f in current['functions'])):
                continue
            destination = Path(directory) / ('nap-recipe-' + str(info['id']))
            source = artifact(info['id'], 'nap-recipe-test-proof', destination, '.github/workflows/livepalmes-test-nap-recipe.yml')
            file = destination / 'recipe-switch-proof.json'
            if not file.exists():  # preparation-only run, no deployed source
                continue
            proof = read(file)
            require(proof.get('schema') == 1 and proof.get('candidate') == source['head_sha']
                    and proof.get('project') == 'livepalmes-test' and proof.get('productionTouched') is False
                    and proof.get('allNapAliasesOnRecipe') is True and proof.get('otherFunctionsUnchanged') is True
                    and re.fullmatch('[1-9][0-9]*', str(proof.get('secretVersion', ''))), 'Preuve de raccord recette invalide')
            rows = proof['functions'] + proof['alreadyReady']
            names = [row['identity']['name'].split('/')[-1] for row in rows]
            selected = sorted(row['identity']['name'].split('/')[-1] for row in proof['functions'])
            require(selected == proof['selected'] and len(names) == len(set(names))
                    and all(row['identity']['state'] == 'ACTIVE'
                            and (row['identity']['commit'] == proof['candidate'] if row['candidateEquivalent'] is True else
                                 row['identity']['name'].endswith('/exportNapPublicPage') and
                                 row['identity']['commit'] == 'c952834f2500f292cae3ee0772c54b217c6f9396')
                            and row['identity']['name'].startswith('projects/livepalmes-test/locations/europe-west1/functions/')
                            and re.fullmatch('[0-9a-f]{64}', row['archiveIdentity'])
                            and re.fullmatch('[0-9a-f]{64}', row['configHash'])
                            and (row['newSecret'] == 'LIVEPALMES_NAP_RECIPE_CONFIG' and row['version'] == proof['secretVersion']
                                 if row['alias'] else row['newSecret'] is None and row['version'] is None) for row in rows),
                    'Recu des sources recette incomplet ou hors cible')
            trusted.update(matching_functions({'state': {'functions': [row['identity'] for row in rows if row['candidateEquivalent'] is True]}}, current))
    except (ValueError, KeyError, TypeError, subprocess.CalledProcessError, urllib.error.HTTPError) as error:
        print(f'Preuve du raccord recette TEST non disponible : {error}')
    return trusted


def public_access_recovery_evidence(directory, current):
    # Independent of older receipt readers: an unavailable historical Git origin
    # cannot discard the separately authenticated, closed A3.2 proof.
    spec = importlib.util.spec_from_file_location('a3_public_access_recovery', ROOT/'tools/a3-test-public-access-recovery.py')
    recovery = importlib.util.module_from_spec(spec); spec.loader.exec_module(recovery)
    return recovery.trusted_revisions(directory, current, SimpleNamespace(
        gh=gh, artifact=artifact, read=read, matching_functions=matching_functions,
        test_backend_fingerprints=test_backend_fingerprints))


def organizer_fees_evidence(directory, current):
    spec = importlib.util.spec_from_file_location('organizer_fee_report_evidence', ROOT/'tools/publish-test-organizer-fees.py')
    source = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(source)
    api = SimpleNamespace(gh=gh, artifact=artifact, read=read, matching_functions=matching_functions,
                          test_backend_fingerprints=test_backend_fingerprints)
    trusted = source.trusted_revisions(directory, current, api)
    layout = standard_sources.load('publish-test-organizer-fees-layout.py')
    club_payment = standard_sources.load('publish-test-club-helloasso-pdf.py')
    a6 = standard_sources.load('publish-test-a6-reliability.py')
    return (trusted | layout.trusted_revisions(directory, current, api) | club_payment.trusted_revisions(directory, current, api)
            | a6.trusted_revisions(directory, current, api))


def access_revocation_evidence(directory, current):
    # A3.3 has its own closed receipt and remains independent of old readers.
    spec = importlib.util.spec_from_file_location('a3_access_revocation_evidence', ROOT/'tools/publish-test-access-revocation-sources.py')
    source = importlib.util.module_from_spec(spec); spec.loader.exec_module(source)
    return source.trusted_revisions(directory, current, SimpleNamespace(
        gh=gh, artifact=artifact, read=read, matching_functions=matching_functions,
        test_backend_fingerprints=test_backend_fingerprints))


def portal_session_prepare_evidence(directory, current):
    spec = importlib.util.spec_from_file_location('a34_prepare_evidence', ROOT/'tools/publish-test-portal-session-prepare.py')
    source = importlib.util.module_from_spec(spec); spec.loader.exec_module(source)
    return source.trusted_revisions(directory, current, SimpleNamespace(
        gh=gh, artifact=artifact, read=read, matching_functions=matching_functions,
        test_backend_fingerprints=test_backend_fingerprints))


def portal_session_enforcement_evidence(directory, current):
    spec = importlib.util.spec_from_file_location('a34_enforcement_evidence', ROOT/'tools/publish-test-portal-session-enforcement.py')
    source = importlib.util.module_from_spec(spec); spec.loader.exec_module(source)
    return source.trusted_revisions(directory, current, SimpleNamespace(
        gh=gh, artifact=artifact, read=read, matching_functions=matching_functions,
        test_backend_fingerprints=test_backend_fingerprints))


def admin_mfa_evidence(directory, current):
    spec = importlib.util.spec_from_file_location('admin_mfa_source_evidence', ROOT/'tools/publish-test-admin-mfa-sources.py')
    source = importlib.util.module_from_spec(spec); spec.loader.exec_module(source)
    return source.trusted_revisions(directory, current, SimpleNamespace(
        gh=gh, artifact=artifact, read=read, matching_functions=matching_functions,
        test_backend_fingerprints=test_backend_fingerprints))


def admin_mfa_optional_evidence(directory, current):
    spec = importlib.util.spec_from_file_location('admin_mfa_optional_evidence', ROOT/'tools/publish-test-admin-mfa-optional.py')
    source = importlib.util.module_from_spec(spec); spec.loader.exec_module(source)
    return source.trusted_revisions(directory, current, SimpleNamespace(
        gh=gh, artifact=artifact, read=read, matching_functions=matching_functions,
        test_backend_fingerprints=test_backend_fingerprints))


def test_selection(directory, candidate):
    root = Path(directory)
    sha = os.environ['CANDIDATE_SHA']
    before = snapshot('livepalmes-test')
    trusted = set()
    try:
        previous = latest_run('livepalmes-test-common.yml', os.environ['GITHUB_RUN_ID'], reuse_revisions=True)
        artifact(previous, 'test-proof', root / 'previous-test', '.github/workflows/livepalmes-test-common.yml')
        trusted.update(matching_functions(read(root / 'previous-test/test-proof.json'), before))
    except (ValueError, subprocess.CalledProcessError, urllib.error.HTTPError) as error:
        print(f'Preuve commune non reutilisable : {error}')
    try:
        trusted.update(targeted_test_evidence(root, before))
    except (ValueError, subprocess.CalledProcessError, urllib.error.HTTPError) as error:
        print(f'Preuves ciblees non disponibles : {error}')
    try:
        trusted.update(public_access_recovery_evidence(root, before))
    except (ValueError, subprocess.CalledProcessError, urllib.error.HTTPError) as error:
        print(f'Preuve A3.2 non disponible : {error}')
    try:
        dependency_receipts = standard_sources.load('publish-test-a4-dependencies.py')
        api = SimpleNamespace(gh=gh, artifact=artifact, read=read, matching_functions=matching_functions)
        trusted.update(dependency_receipts.trusted_revisions(root, before, api))
    except (ValueError, KeyError, subprocess.CalledProcessError, urllib.error.HTTPError) as error:
        print(f'Preuve TEST A4 indisponible : {error}')
    try:
        trusted.update(organizer_fees_evidence(root, before))
    except (ValueError, subprocess.CalledProcessError, urllib.error.HTTPError) as error:
        print(f'Preuve des frais organisateur non disponible : {error}')
    try:
        trusted.update(access_revocation_evidence(root, before))
    except (ValueError, subprocess.CalledProcessError, urllib.error.HTTPError) as error:
        print(f'Preuve A3.3 non disponible : {error}')
    try:
        trusted.update(portal_session_prepare_evidence(root, before))
    except (ValueError, subprocess.CalledProcessError, urllib.error.HTTPError) as error:
        print(f'Preuve A3.4a preparation non disponible : {error}')
    try:
        trusted.update(portal_session_enforcement_evidence(root, before))
    except (ValueError, subprocess.CalledProcessError, urllib.error.HTTPError) as error:
        print(f'Preuve A3.4a activation non disponible : {error}')
    try:
        trusted.update(admin_mfa_evidence(root, before))
    except (ValueError, subprocess.CalledProcessError, urllib.error.HTTPError) as error:
        print(f'Preuve MFA admin.full non disponible : {error}')
    try:
        trusted.update(admin_mfa_optional_evidence(root, before))
    except (ValueError, subprocess.CalledProcessError, urllib.error.HTTPError) as error:
        print(f'Preuve retour MFA facultative non disponible : {error}')
    try:
        trusted.update(a5_retirement_test_evidence(root, before))
    except (ValueError, subprocess.CalledProcessError, urllib.error.HTTPError) as error:
        print(f'Preuve de retrait A5 non disponible : {error}')
    safe = safe_functions(candidate, 'livepalmes-test')
    names = {f['name'].split('/')[-1]: f for f in before['functions']}
    selected, reasons = [], {}
    for name in safe:
        function = names.get(name)
        if not function or function['name'] not in trusted:
            reasons[name] = 'revision sans preuve concordante'
        elif needs_function(function, name, sha, project='livepalmes-test'):
            reasons[name] = 'code ou dependances differents'
        else:
            reasons[name] = 'revision prouvee, code et dependances equivalents'
        if reasons[name] != 'revision prouvee, code et dependances equivalents':
            selected.append(name)
        print(f'{name} : {reasons[name]}')
    write(root / 'test-before.json', before)
    write(root / 'test-selection.json', selected)
    write(root / 'test-selection-reasons.json', reasons)
    print(f'Functions TEST a publier : {len(selected)} / {len(safe)} ; revisions prouvees : {len(trusted)}.')
    print('Selection : ' + (', '.join(selected) or 'aucune'))
    require(os.environ.get('HOSTING_ONLY') != 'true' or not selected,
            'Hosting seul refuse : backend different ou sans preuve ; aucun deploiement autorise')
    output(backend=str(bool(selected)).lower())


def backend_proof(directory, selector):
    require(os.environ['TARGET_FIREBASE_PROJECT'] == 'livepalmes-test', 'Cible TEST requise')
    sha = os.environ['CANDIDATE_SHA']
    require(SHA.fullmatch(sha), 'Commit backend absent')
    selected = Path(selector).read_text().strip().split(',')
    require(selected and len(selected) == len(set(selected)), 'Selection backend invalide')
    state = snapshot('livepalmes-test')
    names = {f['name'].split('/')[-1]: f for f in state['functions']}
    require(all(name in names and names[name]['state'] == 'ACTIVE' and names[name]['commit'] == sha
                and names[name].get('revision') and names[name].get('updateTime') for name in selected),
            'Revision backend non confirmee')
    write(Path(directory) / 'test-backend-proof.json', {'schema': 1, 'candidate': sha,
          'state': {'functions': sorted([names[name] for name in selected], key=lambda f: f['name'])}})

def check_test(directory, candidate):
    root = Path(directory)
    before_state = read(root / 'test-before.json')
    after_state = snapshot('livepalmes-test')
    before = {f['name']: f for f in before_state['functions']}
    after = {f['name']: f for f in after_state['functions']}
    selected = set(read(root / 'test-selection.json'))
    full_selected = {'projects/livepalmes-test/locations/europe-west1/functions/' + n for n in selected}
    require(set(after) == set(before) | full_selected, 'Inventaire TEST inattendu')
    require(all(after.get(n) == f for n, f in before.items() if n not in full_selected), 'Function TEST non selectionnee modifiee')
    names = {n.split('/')[-1]: f for n, f in after.items()}
    require(all(not needs_function(names.get(n), n, os.environ['CANDIDATE_SHA'], project='livepalmes-test') for n in safe_functions(candidate, 'livepalmes-test')), 'Backend TEST incomplet')
    if os.environ.get('TEST_VERIFICATION_ONLY') == 'true':
        require(after_state['hosting'] == before_state['hosting'], 'Hosting TEST modifie pendant la verification seule')
        require(after == before, 'Functions TEST modifiees pendant la verification seule')
        print(f"Verification seule TEST : {len(after)} Functions et Hosting inchanges ({after_state['hosting']['version']}).")


TEST_TOP_FILES = {
    'performances/public/data/performance-public/tops/200BI/M-S.json': '200020e546ec3a58310073c559c7977b82460a8f',
    'performances/public/data/performance-public/tops-preview/200BI/M-S.json': '1cc085edcfc90a6e83e814be05cf300aa8217cdd',
}


TOP_PREFIXES = tuple('performances/public/data/' + directory + '/' + kind + '/'
                     for directory in ('performance-public', 'performance-public-firestore')
                     for kind in ('tops', 'tops-preview'))


def ignored_top_paths(paths, candidate):
    """Exclude only TOP files demonstrably absent from every Hosting payload."""
    tops = [p for p in paths if p.startswith(TOP_PREFIXES)]
    if not tops:
        return []
    config = json.loads(git('show', candidate + ':firebase.json'))
    hosting = config.get('hosting', [])
    targets = hosting if isinstance(hosting, list) else [hosting]
    return [p for p in tops if targets and all(isinstance(t, dict) and t.get('public') == '.'
            and any(p.startswith(prefix) and prefix + '**' in t.get('ignore', [])
                    for prefix in TOP_PREFIXES) for t in targets)]


RECORDS_CLEANUP_BASE = '0de982df25eb51f4957497f905d7b05dbf6c173e'
RECORDS_STATIC_PATH = 'performances/public/data/records-data.js'


def approved_records_cleanup_paths(paths, candidate):
    """Antoine, 12 October: TEST-only removal of one obsolete snapshot/header."""
    relevant = set(paths) & {'firebase.json', RECORDS_STATIC_PATH}
    if not relevant:
        return set()
    require(not git('ls-tree', candidate, '--', RECORDS_STATIC_PATH).strip(),
            'La copie RF/MPF doit etre absente, jamais remplacee')
    expected = json.loads(git('show', RECORDS_CLEANUP_BASE + ':firebase.json'))
    header = {'source': '/' + RECORDS_STATIC_PATH, 'headers': [
        {'key': 'Cache-Control', 'value': 'public, max-age=300, stale-while-revalidate=86400'}]}
    targets = expected['hosting'] if isinstance(expected['hosting'], list) else [expected['hosting']]
    removed = sum(t.get('headers', []).count(header) for t in targets)
    require(removed == 1, 'En-tete historique RF/MPF inattendu')
    for target in targets:
        target['headers'] = [h for h in target.get('headers', []) if h != header]
    require(json.loads(git('show', candidate + ':firebase.json')) == expected,
            'Configuration differente du seul retrait cache RF/MPF autorise')
    for page in ('performances/records.html', 'performances/mpf.html', 'performances/nageur.html',
                 'pilotage-livepalmes.html', 'speaker.html', 'bureau-perf.html', 'series-public.html'):
        require('data/records-data.js' not in git('show', candidate + ':' + page),
                'Page encore dependante de la copie retiree: ' + page)
    return relevant


PUBLIC_EXPORT_CLEANUP_BASE = '8155fb1d83cbfcb17b9b462245165e2f1a0791de'
PUBLIC_EXPORT_PREFIXES = tuple('performances/public/data/performance-public/' + name + '/'
                               for name in ('tops', 'tops-preview', 'swimmers', 'search', 'ids'))
PUBLIC_EXPORT_METADATA = {'performances/public/data/intranap-summary.js',
                          'performances/public/data/intranap-swimmers-index.js',
                          'performances/public/data/performance-public/manifest.json',
                          'performances/public/data/performance-public/version.js'}


def approved_public_export_cleanup_paths(paths, candidate):
    """Antoine, 12 October: deletion only of the audited historical public exports."""
    relevant = {p for p in paths if p in PUBLIC_EXPORT_METADATA or p.startswith(PUBLIC_EXPORT_PREFIXES)}
    if not relevant:
        return set()
    roots = list(PUBLIC_EXPORT_PREFIXES) + sorted(PUBLIC_EXPORT_METADATA)
    original = set(git('ls-tree', '-r', '--name-only', PUBLIC_EXPORT_CLEANUP_BASE, '--', *roots).splitlines())
    require(relevant <= original, 'Export hors inventaire autorise')
    require(not git('ls-tree', '-r', '--name-only', candidate, '--', *roots).strip(),
            'Les exports doivent etre retires, jamais remplaces')
    require(json.loads(git('show', candidate + ':firebase.json')) ==
            json.loads(git('show', PUBLIC_EXPORT_CLEANUP_BASE + ':firebase.json')),
            'Configuration Hosting changee pendant le retrait des exports')
    for page in ('performances/tops.html', 'performances/nageur.html'):
        source = git('show', candidate + ':' + page)
        require('intranap-summary.js' not in source and 'performance-public/version.js' not in source
                and 'public/reference.js' in source, 'Page non decouplee des anciens exports')
    return relevant


def server_home_routing_only(before, after):
    expected = json.loads(json.dumps(before))
    hosting = expected['hosting']
    require(isinstance(hosting, dict), 'Cible Hosting unique requise pour accueil serveur')
    routes = [{'source': source, 'function': {'functionId': 'readNapPublicSwimmer', 'region': 'europe-west1'}}
              for source in ('/', '/index.html')]
    hosting['rewrites'] = routes + hosting.get('rewrites', [])
    hosting['ignore'] = ['index.html'] + hosting.get('ignore', [])
    require(after == expected, 'Seul le routage exact accueil serveur est autorise')


def approved_production_home_routing(value, paths):
    """Preparation approved 19 October; no general configuration exception."""
    approval = value.get('productionHomeRouting')
    if approval is None:
        return set()
    require(isinstance(approval, dict) and set(approval) == {'approval'}
            and isinstance(approval['approval'], str) and bool(approval['approval'].strip()),
            'Accord borne accueil PROD requis')
    require(value['productionCommit'] == 'ac78b50759ca209cddaa15d374eb5e01dd926268'
            and value['candidate'] == '25ac21b69c8fd09c44399f1f65b3bd4e6a0e58bd',
            'Paire accueil PROD non revue')
    require('firebase.json' in paths and 'readNapPublicSwimmer' in approved_public_nap_functions(value),
            'Accueil PROD : configuration et lecteur public requis')
    server_home_routing_only(json.loads(git('show', value['productionCommit'] + ':firebase.json')),
                             json.loads(git('show', value['candidate'] + ':firebase.json')))
    return {'firebase.json'}


CLUB_REFERENCE_CLEANUP_BASE = '7c5c54820c377546493614645b0f9a9735fcb606'
CLUB_REFERENCE_CLEANUP_FILES = {
    'functions/assets/club-reference.json': '165db79bffcdc98fe8e58149133c522f12555e10',
    'performances/public/data/club-reference.js': 'e6306f53805915fc1fe8ac1f4ebc3b3dc277a13a',
}


def approved_club_reference_cleanup_paths(paths, candidate):
    """TEST-only deletion of the two exact static club copies approved on 10 November."""
    require(os.environ.get('TARGET_FIREBASE_PROJECT') == 'livepalmes-test', 'Retrait clubs reserve a TEST')
    git('merge-base', '--is-ancestor', CLUB_REFERENCE_CLEANUP_BASE, candidate)
    for name, blob in CLUB_REFERENCE_CLEANUP_FILES.items():
        require(git('rev-parse', CLUB_REFERENCE_CLEANUP_BASE + ':' + name) == blob,
                'Ancien referentiel clubs hors empreinte autorisee: ' + name)
        require(not git('ls-tree', '-r', '--name-only', candidate, '--', name),
                'Le referentiel clubs doit etre retire, jamais remplace: ' + name)
    for name, forbidden in [('functions/index.js', 'club-reference.json'),
                            ('assets/portal/modules-and-clubs.js', 'data/club-reference.js'),
                            ('performances/public/admin-records.js', 'LIVEPALMES_CLUB_REFERENCE')]:
        require(forbidden not in git('show', candidate + ':' + name),
                'Dependance clubs statique encore active: ' + name)
    return set(paths).intersection(CLUB_REFERENCE_CLEANUP_FILES)


def classify_test(paths, approved_top_files=False, approved_records_cleanup=False, approved_public_export_cleanup=False, approved_home_routing=False, approved_portal_session_rules=False, approved_static_asset_cache=False, approved_club_reference_cleanup=False, approved_direct_realtime_rules=False, approved_a1_public_privacy=False, approved_a3_http_headers=False, approved_a34_session_rules=False, approved_direct_csp=False, approved_admin_mfa_rules=False, approved_app_check_csp=False, approved_a5_retirement=False, a6_index_run=None):
    # Exact files authorized by Antoine on TEST, 5 October 2026.
    # Ordinary and production classification remain unchanged.
    allowed = set(ignored_top_paths(paths, 'HEAD'))
    if a6_index_run:
        require(not any([approved_top_files, approved_records_cleanup, approved_public_export_cleanup,
                         approved_home_routing, approved_portal_session_rules, approved_static_asset_cache,
                         approved_club_reference_cleanup, approved_direct_realtime_rules, approved_a1_public_privacy,
                         approved_a3_http_headers, approved_a34_session_rules, approved_direct_csp,
                         approved_admin_mfa_rules, approved_app_check_csp, approved_a5_retirement]),
                'A6 incompatible avec un autre accord sensible')
        reader = standard_sources.load('publish-test-a6-reliability.py')
        reader.verify_hosting_receipt(a6_index_run, paths, os.environ)
        allowed.add('firestore.indexes.json')
    if approved_a5_retirement:
        require(not any([approved_top_files, approved_records_cleanup, approved_public_export_cleanup, approved_home_routing, approved_portal_session_rules, approved_static_asset_cache, approved_club_reference_cleanup, approved_direct_realtime_rules, approved_a1_public_privacy, approved_a3_http_headers, approved_a34_session_rules, approved_direct_csp, approved_admin_mfa_rules, approved_app_check_csp]), 'A5 sans autre accord sensible')
        policy = standard_sources.load('a5-legacy-direct-test-policy.py')
        policy.hosting_context()
        policy.closed.validate_candidate(git('rev-parse','HEAD'), git)
        allowed |= {'firebase.json','firestore.rules'}
    if approved_app_check_csp:
        require(not any([approved_top_files, approved_records_cleanup, approved_public_export_cleanup,
                         approved_home_routing, approved_portal_session_rules, approved_static_asset_cache,
                         approved_club_reference_cleanup, approved_direct_realtime_rules, approved_a1_public_privacy,
                         approved_a3_http_headers, approved_a34_session_rules, approved_direct_csp, approved_admin_mfa_rules]),
                'App Check TEST ne se combine pas avec un autre accord sensible')
        base = os.environ.get('BASE_SHA', '')
        require(SHA.fullmatch(base), 'Base exacte requise pour App Check TEST')
        policy = standard_sources.load('test-app-check-csp-policy.py')
        policy.validate_sources(json.loads(git('show', base + ':firebase.json')),
                                json.loads(git('show', 'HEAD:firebase.json')),
                                os.environ.get('TARGET_FIREBASE_PROJECT'),
                                os.environ.get('APP_CHECK_CSP_HOSTING_MODE') == 'true',
                                os.environ.get('APP_CHECK_CSP_AUTOMATIC_CANDIDATE', ''))
        policy.validate_candidate(ROOT)
        allowed.add('firebase.json')
    if approved_admin_mfa_rules:
        require(not any([approved_top_files, approved_records_cleanup, approved_public_export_cleanup,
                         approved_home_routing, approved_portal_session_rules, approved_static_asset_cache,
                         approved_club_reference_cleanup, approved_direct_realtime_rules, approved_a1_public_privacy,
                         approved_a3_http_headers, approved_a34_session_rules, approved_direct_csp]),
                'Ne pas melanger MFA admin.full avec un autre accord sensible')
        require(os.environ.get('ADMIN_MFA_HOSTING_MODE') == 'true' and not os.environ.get('ADMIN_MFA_AUTOMATIC_CANDIDATE'),
                'MFA TEST exige Hosting seul et lancement manuel apres sources')
        base = os.environ.get('BASE_SHA', '')
        require(SHA.fullmatch(base), 'Base exacte requise pour les Rules MFA TEST')
        policy = standard_sources.load('test-admin-mfa-rules.py')
        sources = [subprocess.check_output(['git','show',sha+':firestore.rules'],cwd=ROOT).decode('utf-8') for sha in (base,'HEAD')]
        policy.validate_sources(*sources, os.environ.get('TARGET_FIREBASE_PROJECT'))
        policy.validate_candidate(ROOT)
        allowed.add('firestore.rules')
    if approved_direct_csp:
        require(not any([approved_top_files,approved_records_cleanup,approved_public_export_cleanup,
                         approved_home_routing,approved_portal_session_rules,approved_static_asset_cache,
                         approved_club_reference_cleanup,approved_direct_realtime_rules,approved_a1_public_privacy,
                         approved_a3_http_headers,approved_a34_session_rules]),'Ne pas melanger CSP Direct avec un autre accord sensible')
        base=os.environ.get('BASE_SHA','')
        require(SHA.fullmatch(base),'Base exacte requise pour la CSP Direct TEST')
        policy=standard_sources.load('test-direct-csp-policy.py')
        policy.validate_sources(json.loads(git('show',base+':firebase.json')),json.loads(git('show','HEAD:firebase.json')),
            os.environ.get('TARGET_FIREBASE_PROJECT'),os.environ.get('DIRECT_CSP_HOSTING_MODE')=='true',
            os.environ.get('DIRECT_CSP_AUTOMATIC_CANDIDATE',''),os.environ.get('DIRECT_CSP_VERIFICATION_ONLY')=='true')
        unexpected,_=classify([p for p in paths if p!='firebase.json'])
        require(not unexpected,'La CSP Direct ne modifie aucune autre source applicative')
        allowed.add('firebase.json')
    if approved_a34_session_rules:
        require(not any([approved_top_files, approved_records_cleanup, approved_public_export_cleanup,
                         approved_home_routing, approved_portal_session_rules, approved_static_asset_cache,
                         approved_club_reference_cleanup, approved_direct_realtime_rules, approved_a1_public_privacy,
                         approved_a3_http_headers]), 'Ne pas melanger A3.4a avec un autre accord sensible')
        require(os.environ.get('A34_HOSTING_MODE') == 'true' and not os.environ.get('A34_AUTOMATIC_CANDIDATE'),
                'A3.4a exige Hosting seul apres sources et lancement manuel')
        base = os.environ.get('BASE_SHA', '')
        require(SHA.fullmatch(base), 'Base exacte requise pour A3.4a TEST')
        spec = importlib.util.spec_from_file_location('a34_session_rules', ROOT/'tools/test-a34-session-rules.py')
        policy = importlib.util.module_from_spec(spec); spec.loader.exec_module(policy)
        sources = [subprocess.check_output(['git','show',sha+':firestore.rules'],cwd=ROOT,text=True) for sha in (base,'HEAD')]
        policy.validate_sources(*sources, os.environ.get('TARGET_FIREBASE_PROJECT'))
        allowed.add('firestore.rules')
    if approved_a3_http_headers:
        require(not any([approved_top_files, approved_records_cleanup, approved_public_export_cleanup,
                         approved_home_routing, approved_portal_session_rules, approved_static_asset_cache,
                         approved_club_reference_cleanup, approved_direct_realtime_rules, approved_a1_public_privacy]),
                'Ne pas melanger A3.6a avec un autre accord sensible')
        base = os.environ.get('BASE_SHA', '')
        require(SHA.fullmatch(base), 'Base exacte requise pour les en-tetes A3.6a TEST')
        policy = standard_sources.load('test-http-headers-policy.py')
        policy.validate_sources(json.loads(git('show', base + ':firebase.json')),
                                json.loads(git('show', 'HEAD:firebase.json')),
                                os.environ.get('TARGET_FIREBASE_PROJECT'),
                                os.environ.get('A3_HTTP_HOSTING_MODE') == 'true',
                                os.environ.get('A3_HTTP_AUTOMATIC_CANDIDATE', ''))
        unexpected, _ = classify([p for p in paths if p != 'firebase.json'])
        require(not unexpected, 'A3.6a ne modifie aucune autre source applicative')
        allowed.add('firebase.json')
    if approved_a1_public_privacy:
        require(os.environ.get('A1_PRIVACY_HOSTING_MODE') == 'true'
                and not os.environ.get('A1_PRIVACY_AUTOMATIC_CANDIDATE'), 'A1 exige Hosting seul et lancement manuel')
        a1 = standard_sources.load('a1-public-privacy-test-policy.py')
        allowed |= a1.retired_paths(paths, git('rev-parse', 'HEAD'), git, os.environ.get('TARGET_FIREBASE_PROJECT'))
    if approved_club_reference_cleanup:
        allowed |= approved_club_reference_cleanup_paths(paths, 'HEAD')
    if approved_static_asset_cache:
        base = os.environ.get('BASE_SHA', '')
        require(SHA.fullmatch(base), 'Base exacte requise pour le cache statique TEST')
        spec = importlib.util.spec_from_file_location('test_static_cache_policy', ROOT / 'tools/test-static-cache-policy.py')
        policy = importlib.util.module_from_spec(spec); spec.loader.exec_module(policy)
        policy.validate_sources(json.loads(git('show', base + ':firebase.json')),
                                json.loads(git('show', 'HEAD:firebase.json')),
                                os.environ.get('TARGET_FIREBASE_PROJECT'),
                                os.environ.get('STATIC_CACHE_HOSTING_MODE') == 'true',
                                os.environ.get('STATIC_CACHE_AUTOMATIC_CANDIDATE', ''))
        allowed.add('firebase.json')
    if approved_a5_retirement or approved_admin_mfa_rules or approved_a34_session_rules:
        pass  # Exact new closure already qualified; historical policies stay unchanged.
    elif approved_direct_realtime_rules or ('firestore.rules' in paths and os.environ.get('DIRECT_REALTIME_RULES_REUSE') == 'true'):
        require(not approved_portal_session_rules, 'Ne pas melanger les deux accords de regles TEST')
        base = os.environ.get('BASE_SHA', '')
        require(SHA.fullmatch(base), 'Base exacte requise pour le signal prive TEST')
        spec = importlib.util.spec_from_file_location('direct_realtime_rules', ROOT / 'tools/test-direct-realtime-rules.py')
        policy = importlib.util.module_from_spec(spec); spec.loader.exec_module(policy)
        sources = [subprocess.check_output(['git','show',sha+':firestore.rules'],cwd=ROOT,text=True) for sha in (base,'HEAD')]
        policy.validate_sources(*sources, os.environ.get('TARGET_FIREBASE_PROJECT'))
        allowed.add('firestore.rules')
    elif approved_portal_session_rules or ('firestore.rules' in paths and os.environ.get('PORTAL_SESSION_RULES_REUSE') == 'true'):
        require(os.environ.get('TARGET_FIREBASE_PROJECT') == 'livepalmes-test', 'Session reservee a TEST')
        base = os.environ.get('BASE_SHA', '')
        require(SHA.fullmatch(base), 'Base exacte requise pour les regles de session')
        spec = importlib.util.spec_from_file_location('portal_session_rules', ROOT / 'tools/test-portal-session-rules.py')
        policy = importlib.util.module_from_spec(spec); spec.loader.exec_module(policy)
        # Hash complete sources: the general git helper strips whitespace and
        # would remove the final newline from both pinned rules files.
        before = subprocess.check_output(['git', 'show', base + ':firestore.rules'], cwd=ROOT, text=True)
        after = subprocess.check_output(['git', 'show', 'HEAD:firestore.rules'], cwd=ROOT, text=True)
        policy.validate_sources(before, after, 'livepalmes-test')
        allowed.add('firestore.rules')
    if approved_home_routing and 'firebase.json' in paths:
        require(os.environ.get('TARGET_FIREBASE_PROJECT') == 'livepalmes-test', 'Routage accueil reserve a TEST')
        base = os.environ.get('BASE_SHA', '')
        require(SHA.fullmatch(base), 'Base exacte requise pour routage accueil')
        server_home_routing_only(json.loads(git('show', base + ':firebase.json')),
                                 json.loads(git('show', 'HEAD:firebase.json')))
        allowed.add('firebase.json')
    if approved_public_export_cleanup:
        allowed |= approved_public_export_cleanup_paths(paths, 'HEAD')
    if approved_records_cleanup:
        allowed |= approved_records_cleanup_paths(paths, 'HEAD')
    explicitly_approved = set(TEST_TOP_FILES).intersection(paths) - allowed if approved_top_files else set()
    for path in sorted(explicitly_approved):
        require(git('rev-parse', 'HEAD:' + path) == TEST_TOP_FILES[path], 'Fichier TOP different de la version autorisee: ' + path)
    return classify([path for path in paths if path not in allowed | explicitly_approved])


def classify(paths):
    # Versioned snapshots under this fixed metadata directory are evidence, never
    # deployable rules. Keep them in the complete diff; actual configuration and
    # all other .rules files retain the sensitive-operation gate.
    evidence = re.compile(r'^\.github/releases/evidence/[0-9]{8}-[a-z0-9-]+\.rules$')
    blocked = [p for p in paths if p in {'firebase.json', '.firebaserc', 'firestore.rules', 'firestore.indexes.json', 'storage.rules'} or p.startswith(('performances/public/data/', 'archives/', 'sources/', 'sauvegardes/')) or p.endswith('.rules') and not evidence.fullmatch(p)]
    require(not blocked, 'Perimetre specifique requis (configuration/regles/index/donnees): ' + ', '.join(blocked))
    application = [p for p in paths if not p.startswith(('.github/', 'docs/', 'tools/', 'tests/')) and p not in {'AGENTS.MD', 'AGENTS.md', 'README.md', 'CHANGELOG.md'}]
    return application, any(p.startswith('functions/') for p in application)


def isolated_test_rules(paths, production, candidate):
    """Recognize only the approved TEST restriction outside the PROD payload."""
    if 'firestore.rules' not in paths:
        return set()
    for sha in (production, candidate):
        require(SHA.fullmatch(sha), 'Commit exact requis pour isoler les regles TEST')
    spec = importlib.util.spec_from_file_location('isolated_session_rules', ROOT / 'tools/test-portal-session-rules.py')
    policy = importlib.util.module_from_spec(spec); spec.loader.exec_module(policy)
    sources = [subprocess.check_output(['git', 'show', sha + ':firestore.rules'],
               cwd=ROOT).decode('utf-8') for sha in (production, candidate)]
    policy.validate_sources(*sources, policy.PROJECT)
    config = json.loads(git('show', candidate + ':firebase.json'))
    hosting = config.get('hosting', [])
    targets = hosting if isinstance(hosting, list) else [hosting]
    require(targets and all(isinstance(t, dict) and t.get('public') == '.'
                and 'firestore.rules' in t.get('ignore', []) for t in targets),
            'Les regles TEST doivent etre exclues de chaque cible Hosting')
    return {'firestore.rules'}


def validate_request(value, paths):
    require(value.get('schema') == 1, 'Schema inconnu')
    source_policy(value).paths(value, paths, git)
    for key in ['candidate', 'productionCommit']:
        require(isinstance(value.get(key), str) and SHA.fullmatch(value[key]), 'SHA complet requis: ' + key)
    require(re.fullmatch(r'sites/livepalmes/versions/[A-Za-z0-9_-]+', value.get('productionHosting', '')), 'Version Hosting PROD requise')
    require(isinstance(value.get('testRun'), int) and value['testRun'] > 0, 'Preuve TEST requise')
    if 'freezeTestCandidate' in value:
        require(type(value['freezeTestCandidate']) is bool, 'Gel TEST invalide')
        if value['freezeTestCandidate']:
            ordinary = {'schema', 'candidate', 'productionCommit', 'productionHosting', 'testRun',
                        'changes', 'excludedBackendReview', 'excludedBackendEvidence', 'freezeTestCandidate'}
            if approved_license_report_functions(value):
                ordinary.add('licenseReportRelease')
            if portal_access_ns.approved(value):
                ordinary.add('portalAccessNsRelease')
            if validated_portal.approved(value):
                ordinary.add('validatedPortalRelease')
            if standard_sources.enabled(value):
                ordinary.add(standard_sources.OPTION)
            require(set(value).issubset(ordinary), 'Gel reserve au parcours ordinaire, sans contrat exceptionnel')
    path_set = set(paths)
    enforcement_rule_paths = source_policy(value).approved_rule_paths(value, paths, git) if 'portalSessionEnforcementRelease' in value else set()
    direct_realtime_paths = direct_realtime.approved_paths(value, paths, git)
    http_header_paths = http_headers.approved_paths(value, paths, git)
    direct_csp_paths = direct_csp.approved_paths(value, paths, git)
    optional_config_paths = source_policy(value).approved_config_paths(value, paths, git) if 'optionalAccessObservationRelease' in value else set()
    a5_config_paths = source_policy(value).approved_config_paths(value, paths, git) if 'a5RetirementRelease' in value else set()
    ignored = set(ignored_top_paths(paths, value['candidate']))
    ignored |= isolated_test_rules([p for p in paths if p not in direct_realtime_paths | enforcement_rule_paths | a5_config_paths], value['productionCommit'], value['candidate'])
    cleanup = value.get('productionStaticCleanup')
    if cleanup is not None:
        require(isinstance(cleanup, dict) and set(cleanup) == {'records', 'publicExports', 'approval'}
                and cleanup['records'] is True and cleanup['publicExports'] is True
                and isinstance(cleanup['approval'], str) and bool(cleanup['approval'].strip()),
                'Accord borne de nettoyage statique requis')
        # These checks deliberately remain separate from classify(): no ordinary
        # release acquires a general configuration/generated-data exception.
        ignored |= approved_records_cleanup_paths(paths, value['candidate'])
        ignored |= approved_public_export_cleanup_paths(paths, value['candidate'])
    home_routing = approved_production_home_routing(value, paths)
    reference_cleanup.approved_paths(value, paths, git)
    public_navigation_direct.approved_paths(value, paths, git)
    direct_reliability.approved_paths(value, paths, git)
    public_navigation_touch.approved_paths(value, paths, git)
    november10_paths = november10_release.approved_paths(value, paths, git)
    privacy_paths = source_policy(value).retired_paths(value, paths, git) if 'publicPrivacyRelease' in value else set()
    a6_index = set()
    if 'a6ReliabilityRelease' in value:
        # paths() above pins both complete index blobs and the full diff. The index is published separately.
        a6_index = {'firestore.indexes.json'}
    application, backend = classify([p for p in paths if p not in a6_index | ignored | home_routing | november10_paths | direct_realtime_paths | privacy_paths | http_header_paths | direct_csp_paths | enforcement_rule_paths | optional_config_paths | a5_config_paths])
    application += sorted(a6_index)
    application += sorted(enforcement_rule_paths)
    application += sorted(privacy_paths)
    application += sorted(http_header_paths)
    application += sorted(direct_csp_paths)
    application += sorted(optional_config_paths)
    application += sorted(a5_config_paths)
    # The exact configuration still needs an explicitly validated change row.
    application += sorted(home_routing)
    application += sorted(november10_paths)
    application += sorted(direct_realtime_paths)
    extra = approved_extra_functions(value)
    backend = backend or bool(approved_public_nap_functions(value)) or bool(nap_retained.approved(value))
    require(not extra or backend, 'Extension PDF sans changement backend')
    covered = set()
    require(isinstance(value.get('changes'), list) and value['changes'], 'Bilan des evolutions requis')
    for change in value['changes']:
        require(change.get('status') == 'validated' and change.get('validation') and change.get('title'), 'Evolution non validee ou preuve utilisateur absente')
        require(isinstance(change.get('paths'), list) and all(p in path_set for p in change['paths']), 'Chemins du bilan inexacts')
        covered.update(change['paths'])
    require(set(application).issubset(covered), 'Fichiers applicatifs sans validation: ' + ', '.join(sorted(set(application) - covered)))
    if backend:
        require(value.get('excludedBackendReview'), 'Revue des impacts email/schedulers requis pour le backend partage')
        review = value.get('excludedBackendEvidence')
        require(isinstance(review, dict) and set(review) == {'schema', 'candidate', 'productionRun', 'suite', 'functions'}
                and review['schema'] == 1 and review['candidate'] == value['candidate']
                and isinstance(review['productionRun'], int) and review['productionRun'] > 0
                and review['suite'] == ('retained-backend-fingerprints-v2' if value.get('standardSources', {}).get('schema') == 2
                                       else 'retained-calendar-consumers-v1')
                and isinstance(review['functions'], list), 'Preuve structuree des exclusions backend requise')
        names = set()
        for row in review['functions']:
            require(isinstance(row, dict) and set(row) == {'name', 'commit', 'revision', 'before', 'after', 'reason'}
                    and isinstance(row['name'], str) and re.fullmatch(r'[A-Za-z][A-Za-z0-9]*', row['name'])
                    and row['name'] not in names and SHA.fullmatch(str(row['commit']))
                    and isinstance(row['revision'], str) and bool(row['revision'])
                    and all(re.fullmatch(r'[0-9a-f]{64}', str(row[k])) for k in ['before', 'after'])
                    and isinstance(row['reason'], str) and bool(row['reason'].strip()),
                    'Ligne de revue backend invalide')
            names.add(row['name'])
    return backend


def prepare_request(request_path, directory):
    value = read(request_path)
    for key in ['candidate', 'productionCommit']:
        require(SHA.fullmatch(str(value.get(key, ''))), 'SHA complet requis')
        if key == 'productionCommit' and not history_provenance.exists(ROOT,value[key]):
            # Only a sealed production baseline may be read under its original identity.
            git('rev-parse',value[key]+'^{tree}')
        else:
            require(git('rev-parse', value[key] + '^{commit}') == value[key], 'Commit absent')
    git('merge-base','--is-ancestor',value['productionCommit'],value['candidate'])
    subprocess.run(['git', 'merge-base', '--is-ancestor', value['candidate'], 'HEAD'], cwd=ROOT, check=True)
    paths = git('diff', '--name-only', '--no-renames', value['productionCommit'], value['candidate']).splitlines()
    backend = validate_request(value, paths)
    if approved_bcc_functions(value) and value.get('resolveBccProof') is True and value.get('testBackendRuns') == []:
        run_id = latest_run('livepalmes-test-notifications-reconcile.yml')
        proof_dir = Path(directory) / 'resolved-bcc-proof'
        info = artifact(run_id, 'test-backend-proof', proof_dir, '.github/workflows/livepalmes-test-notifications-reconcile.yml')
        bcc.for_request(value).reconciled_proof(value, read(proof_dir / 'test-backend-proof.json'), info)
        value['testBackendRuns'] = [run_id]
    write(Path(directory) / 'request.json', value)
    write(Path(directory) / 'paths.json', paths)
    output(candidate=value['candidate'], backend=str(backend).lower())


def gh(endpoint):
    return json.loads(run(['gh', 'api', endpoint]))


def artifact(run_id, name, destination, workflow=None):
    require(str(run_id).isdigit(), 'Run invalide')
    if str(run_id) == '44120289139' and name == 'production-hosting-after':
        reader = standard_sources.load('portal-session-enforcement-artifact-layout.py')
        return reader.artifact(run_id, name, destination, workflow, gh=gh)
    repo = os.environ['GITHUB_REPOSITORY']
    run_info = gh(f'repos/{repo}/actions/runs/{run_id}')
    require(run_info['status'] == 'completed' and run_info['head_branch'] == 'main', 'Run source non termine ou hors main')
    if workflow:
        require(run_info['path'] == workflow and run_info['conclusion'] == 'success', 'Preuve de workflow incorrecte')
    # New reusable runs cannot be rerun: one immutable artifact of each kind per run.
    require(run_info.get('run_attempt', 1) == 1, 'Utiliser un nouveau run, pas une tentative ambigue')
    items = []
    for page in range(1, 21):
        batch = gh(f'repos/{repo}/actions/runs/{run_id}/artifacts?per_page=100&page={page}')['artifacts']
        items.extend(batch)
        if len(batch) < 100:
            break
    candidates = [a for a in items if a['name'] == name and not a['expired']]
    require(len(candidates) == 1, 'Artefact absent, expire ou ambigu: ' + name)
    selected = candidates[0]
    metadata = gh(f'repos/{repo}/actions/artifacts/{selected["id"]}')
    require(metadata['workflow_run']['id'] == int(run_id) and metadata['name'] == name, 'Artefact hors run')
    digest = metadata.get('digest', '')
    require(re.fullmatch(r'sha256:[0-9a-f]{64}', digest), 'Empreinte artefact absente')
    data = subprocess.check_output(['gh', 'api', f'repos/{repo}/actions/artifacts/{selected["id"]}/zip'])
    require('sha256:' + hashlib.sha256(data).hexdigest() == digest, 'Artefact altere')
    destination = Path(destination)
    destination.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        require(sum(i.file_size for i in archive.infolist()) < 1024**3, 'Artefact trop volumineux')
        for info in archive.infolist():
            require(not info.is_dir() and info.filename == Path(info.filename).name and info.filename not in {'.', '..'}, 'Chemin artefact invalide')
            (destination / info.filename).write_bytes(archive.read(info))
    return run_info


def api(project, path):
    require(project in PROJECTS, 'Projet interdit')
    credentials = read(os.environ['GOOGLE_APPLICATION_CREDENTIALS'])
    require(credentials['project_id'] == project, 'Compte du mauvais projet')
    if path == 'hosting':
        url = f'https://firebasehosting.googleapis.com/v1beta1/sites/{project}/releases?pageSize=1'
    else:
        require(path.startswith('functions'), 'Lecture non autorisee')
        url = f'https://cloudfunctions.googleapis.com/v2/projects/{project}/locations/-/functions?pageSize=100' + path[len('functions'):]
    token = run(['gcloud', 'auth', 'application-default', 'print-access-token'])
    with urllib.request.urlopen(urllib.request.Request(url, headers={'Authorization': 'Bearer ' + token}), timeout=60) as response:
        return json.load(response)


def snapshot(project):
    from urllib.parse import quote
    functions, page = [], ''
    for _ in range(50):
        response = api(project, 'functions' + ('&pageToken=' + quote(page, safe='') if page else ''))
        require(not response.get('unreachable'), 'Inventaire incomplet')
        functions.extend(response.get('functions', []))
        page = response.get('nextPageToken')
        if not page:
            break
    else:
        raise ValueError('Pagination incomplete')
    releases = api(project, 'hosting')['releases']
    require(releases, 'Release absente')
    release = releases[0]
    return {'hosting': {'name': release['name'], 'version': release['version']['name'], 'message': release.get('message', '')}, 'functions': sorted([{'name': f['name'], 'revision': f.get('serviceConfig', {}).get('revision'), 'updateTime': f.get('updateTime'), 'state': f.get('state'), 'commit': f.get('labels', {}).get('livepalmes-commit')} for f in functions], key=lambda f: f['name'])}


def proof(directory):
    root = Path(directory)
    candidate = os.environ['CANDIDATE_SHA']
    state = snapshot('livepalmes-test')
    require(state['hosting']['message'] == f'LivePalmes {candidate} run {os.environ["GITHUB_RUN_ID"]}', 'Release TEST non confirmee')
    evidence = {'candidate': candidate, 'state': state}
    if os.environ.get('APPLICATION_CHECKS') == 'success':
        evidence['verification'] = {'schema': 1, 'candidate': candidate, 'suite': 'verify-livepalmes', 'result': 'success'}
    if os.environ.get('DTN_EXTENSION_CHECKS') == 'success':
        evidence['dtnExtensionVerification'] = {'schema': 1, 'candidate': candidate, 'suite': 'dtn-shared-invalidation', 'mode': 'offline-no-invocation', 'result': 'success', 'functions': sorted(DTN_FUNCTIONS)}
    write(root / 'test-proof.json', evidence)


def reusable_verification(evidence, candidate):
    # Only use inside an integrity-checked successful TEST/plan artifact, never
    # from a user-supplied request flag. Older proofs simply rerun the fast suite.
    return evidence.get('candidate') == candidate and evidence.get('verification') == {
        'schema': 1, 'candidate': candidate, 'suite': 'verify-livepalmes', 'result': 'success'}


def verify_test_candidate(request, evidence, info):
    require(evidence['candidate'] == info['head_sha'], 'Preuve TEST hors commit du run')
    if evidence['candidate'] == request['candidate']:
        return
    # Repair-only: keep the already-published application SHA, never substitute newer application code.
    equivalent = request.get('testEquivalentCandidate')
    require(approved_public_nap_functions(request) == ['readNapPublicSwimmer']
            and request['candidate'] == request['productionCommit']
            and isinstance(equivalent, str) and SHA.fullmatch(equivalent)
            and evidence['candidate'] == equivalent, 'Version TEST differente du candidat')
    subprocess.run(['git', 'merge-base', '--is-ancestor', request['candidate'], equivalent], cwd=ROOT, check=True)
    paths = git('diff', '--name-only', '--no-renames', request['candidate'], equivalent).splitlines()
    require(all(path.startswith(('.github/', 'docs/', 'tools/', 'tests/')) for path in paths),
            'Difference applicative interdite pour la preuve du lecteur NAP')
    require(backend_fingerprints(request['candidate']) == backend_fingerprints(equivalent),
            'Empreintes backend differentes pour la preuve du lecteur NAP')


def verify_test(directory, live=True):
    root = Path(directory)
    request = read(root / 'request.json')
    info = artifact(request['testRun'], 'test-proof', root / 'test', '.github/workflows/livepalmes-test-common.yml')
    evidence = read(root / 'test/test-proof.json')
    verify_test_candidate(request, evidence, info)
    # Compose explicitly requested, authenticated backend artifacts. Never infer a
    # revision from a label alone or silently accept unrelated TEST drift.
    runs = request.get('testBackendRuns', [])
    require(isinstance(runs, list) and len(runs) <= 20 and all(type(r) is int and r > 0 for r in runs)
            and len(runs) == len(set(runs)), 'Runs backend TEST invalides')
    functions = {f['name']: f for f in evidence['state'].get('functions', [])}
    limited_oct27 = bcc.for_request(request).contract().get('limitedOct27')
    updated = set()
    for run_id in runs:
        destination = root / ('test-targeted-' + str(run_id))
        bcc_reconciled = bool(approved_bcc_functions(request)) and not limited_oct27
        nap_targeted = bool(nap_retained.approved(request)) and run_id != nap_retained.contract()['napTestRun']
        team_targeted = bool(team_trophy.approved(request))
        expected_workflow = team_trophy.TEST_WORKFLOW if team_targeted else nap_retained.TEST_WORKFLOW if nap_targeted else '.github/workflows/livepalmes-test-notifications-reconcile.yml' if bcc_reconciled else '.github/workflows/livepalmes-test-backend.yml'
        source = artifact(run_id, 'test-backend-proof', destination, expected_workflow)
        targeted = read(destination / 'test-backend-proof.json')
        if team_targeted:
            team_trophy.test_proof(request, targeted, source)
        elif nap_targeted:
            nap_retained.targeted(request, targeted, source, SimpleNamespace(**globals()))
        elif limited_oct27:
            bcc.for_request(request).verify_targeted(request, targeted, source, root, SimpleNamespace(**globals()))
        elif bcc_reconciled:
            bcc.for_request(request).reconciled_proof(request, targeted, source)
            require(len(runs) == 1, 'Une seule reconciliation TEST CCI attendue')
            evidence['currentTestState'] = targeted['currentTestState']
        else:
            require(targeted.get('schema') == 1 and targeted.get('candidate') == source['head_sha']
                    and targeted['candidate'] == request['candidate'], 'Commit preuve ciblee TEST incompatible')
        rows = targeted.get('state', {}).get('functions', [])
        require(rows and len({f['name'] for f in rows}) == len(rows), 'Preuve ciblee vide ou dupliquee')
        for f in rows:
            require(f['name'] in functions and f['name'] not in updated
                    and f.get('state') == 'ACTIVE' and f.get('revision') and f.get('updateTime')
                    and f.get('commit') == targeted['candidate'], 'Revision ciblee TEST invalide')
            functions[f['name']] = f
            updated.add(f['name'])
        write(root / ('test-backend-' + str(run_id) + '.json'), targeted)
    if runs:
        evidence['state']['functions'] = sorted(functions.values(), key=lambda f: f['name'])
    if team_trophy.approved(request):
        require(evidence['state'] == targeted['currentTestState'], 'Preuve composee TEST equipes differente')
    if live:
        common_bcc = bool(approved_bcc_functions(request)) and bcc.for_request(request).contract().get('testProofMode') in ['common-exact','common-plus-targeted-sources']
        require(not common_bcc or not runs or limited_oct27, 'Preuve commune exacte CCI sans ajout cible attendu')
        expected_live = evidence['state'] if common_bcc or not approved_bcc_functions(request) else evidence['currentTestState']
        observed = snapshot('livepalmes-test')
        multisport_observation = None
        multisport_targets = {'projects/livepalmes-test/locations/europe-west1/functions/multisportReadTest',
                              'projects/livepalmes-test/locations/europe-west1/functions/multisportAdminTest'}
        relevant = lambda state: {f['name']: f for f in state.get('functions', []) if f['name'] in multisport_targets}
        if observed != expected_live and relevant(observed) != relevant(expected_live):
            multisport = standard_sources.load('multisport-test-service.py')
            multisport_observation = multisport.reconcile_test_snapshot(expected_live, observed, root / 'multisport-test-receipt',
                                                                       SimpleNamespace(**globals()))
        if multisport_observation:
            evidence['multisportTestObservation'] = multisport_observation
        elif observed != expected_live and request.get('freezeTestCandidate') is True:
            verify_later_test(root, request, observed, evidence)
        else:
            require(observed == expected_live, 'TEST a change depuis sa publication : refaire le bilan')
    if os.environ.get('DTN_EXTENSION_CHECKS') == 'success':
        evidence['dtnExtensionVerification'] = {'schema': 1, 'candidate': candidate, 'suite': 'dtn-shared-invalidation', 'mode': 'offline-no-invocation', 'result': 'success', 'functions': sorted(DTN_FUNCTIONS)}
    write(root / 'test-proof.json', evidence)


def verify_later_test(root, request, observed, approved_test=None):
    # Never substitute the approved candidate or infer a revision from live labels.
    ordinary = {'schema', 'candidate', 'productionCommit', 'productionHosting', 'testRun',
                'changes', 'excludedBackendReview', 'excludedBackendEvidence', 'freezeTestCandidate'}
    if approved_license_report_functions(request):
        ordinary.add('licenseReportRelease')
    if portal_access_ns.approved(request):
        ordinary.add('portalAccessNsRelease')
    if validated_portal.approved(request):
        ordinary.add('validatedPortalRelease')
    selected = []
    if 'standardSources' in request:
        # Validate against the ordinary v2 policy directly. Named contracts and
        # historical schemas keep their exact-live-TEST requirements.
        policy = standard_sources.load('standard-source-policy-v2.py')
        selected = policy.approved(request)
        require(selected and request.get('freezeTestCandidate') is True
                and approved_test is not None
                and reusable_verification(approved_test, request['candidate']),
                'Preuve initiale exacte requise pour le gel des sources standard')
        ordinary.add('standardSources')
    require(set(request).issubset(ordinary), 'Contrat exceptionnel incompatible avec le gel ordinaire')
    run_id = latest_run('livepalmes-test-common.yml')
    require(run_id != request['testRun'], 'Derive du meme run TEST')
    destination = Path(root) / 'later-test'
    info = artifact(run_id, 'test-proof', destination, '.github/workflows/livepalmes-test-common.yml')
    later = read(destination / 'test-proof.json')
    candidate = later.get('candidate', '')
    require(SHA.fullmatch(str(candidate)) and candidate == info.get('head_sha')
            and candidate != request['candidate'] and reusable_verification(later, candidate),
            'Nouvelle preuve TEST incomplete ou incompatible')
    subprocess.run(['git', 'merge-base', '--is-ancestor', request['candidate'], candidate], cwd=ROOT, check=True)
    require(later.get('state') == observed, 'Derive TEST non expliquee par une publication reussie')
    observation = {'run': run_id, 'candidate': candidate, 'approvedCandidateUnchanged': request['candidate']}
    if selected:
        originals = approved_test['state']['functions']
        current = observed['functions']
        before = {row['name']: row for row in originals}
        after = {row['name']: row for row in current}
        require(len(before) == len(originals) and len(after) == len(current), 'Inventaire TEST duplique')
        for name in selected:
            full = 'projects/livepalmes-test/locations/europe-west1/functions/'+name
            row = before.get(full, {})
            require(row.get('state') == 'ACTIVE' and row.get('revision') and row.get('updateTime')
                    and row.get('commit') == request['candidate'] and row == after.get(full),
                    'Revision TEST des sources standard differente : '+name)
        observation['selectedSourceRevisionsUnchanged'] = selected
    write(Path(root) / 'later-test-observation.json', observation)


def verify_standard_test_sources(request, proof, selected):
    policy = source_policy(request)
    if hasattr(policy, 'verify_test_sources'):
        return policy.verify_test_sources(proof)
    names = {f['name'].split('/')[-1]: f for f in proof['state']['functions']}
    require(all(not needs_function(names.get(n), n, request['candidate'], project='livepalmes-test')
                for n in selected), 'Sources TEST standard absentes ou incompatibles')


def prepare_selection(directory, candidate):
    directory = Path(directory)
    request = read(directory / 'request.json')
    backend = validate_request(request, read(directory / 'paths.json'))
    selected = safe_functions(candidate) if backend else []
    if backend:
        proof = read(directory / 'test-proof.json')
        names = {f['name'].split('/')[-1]: f for f in proof['state']['functions']}
        require(all(not needs_function(names.get(n), n, request['candidate'], project='livepalmes-test') for n in selected), 'Backend TEST incomplet ou pas au code valide')
        extra = approved_extra_functions(request)
        if direct_release.approved(request):
            require(not needs_function(names.get(direct_release.READER), direct_release.READER,
                        request['candidate'], project='livepalmes-test'), 'Lecteur Direct TEST absent ou incompatible')
        require(all(not needs_function(names.get(n), n, request['candidate'], project='livepalmes-test') for n in team_trophy.approved(request)), 'Sources TEST equipes/trophee absentes ou incompatibles')
        require(all(not needs_function(names.get(n), n, request['candidate'], project='livepalmes-test') for n in validated_portal.approved(request)), 'Preuve TEST CMAS/CCI absente ou incompatible')
        require(all(not needs_function(names.get(n), n, request['candidate'], project='livepalmes-test') for n in november_release.approved(request)), 'Preuve TEST du 8 novembre absente ou incompatible')
        require(all(not needs_function(names.get(n), n, request['candidate'], project='livepalmes-test') for n in reference_cleanup.approved(request)), 'Preuve TEST nageurs/migrations absente ou incompatible')
        require(all(not needs_function(names.get(n), n, request['candidate'], project='livepalmes-test') for n in public_navigation_direct.approved(request)), 'Preuve TEST navigation publique/Direct absente ou incompatible')
        require(all(not needs_function(names.get(n), n, request['candidate'], project='livepalmes-test') for n in direct_reliability.approved(request)), 'Preuve TEST fiabilisation Direct absente ou incompatible')
        require(all(not needs_function(names.get(n), n, request['candidate'], project='livepalmes-test') for n in direct_realtime.approved(request)), 'Preuve TEST signal prive Direct absente ou incompatible')
        require(all(not needs_function(names.get(n), n, request['candidate'], project='livepalmes-test') for n in public_navigation_touch.approved(request)), 'Preuve TEST navigation tactile absente ou incompatible')
        require(all(not needs_function(names.get(n), n, request['candidate'], project='livepalmes-test') for n in november10_release.approved(request)), 'Preuve TEST du 10 novembre absente ou incompatible')
        notification = approved_notification_functions(request)
        require(all(not needs_function(names.get(n), n, request['candidate'], project='livepalmes-test') for n in notification + approved_public_nap_functions(request) + approved_access_request_functions(request) + approved_club_directory_functions(request) + approved_grouped_functions(request) + approved_bcc_functions(request) + approved_license_report_functions(request) + nap_retained.approved(request) + nap_account.approved(request) + portal_access_ns.approved(request)),
                'Notifications TEST absentes ou pas au code valide')
        if approved_dtn_functions(request):
            require(read(directory / 'test-proof.json').get('dtnExtensionVerification') == {'schema': 1, 'candidate': request['candidate'], 'suite': 'dtn-shared-invalidation', 'mode': 'offline-no-invocation', 'result': 'success', 'functions': sorted(DTN_FUNCTIONS)}, 'Preuve des dependances DTN absente ou incompatible')
        verify_standard_test_sources(request, proof, source_policy(request).approved(request))
        selected += [n for n in extra if n not in selected]
    write(directory / 'selection.json', selected)


def reviewed_blocked_production_run(root, verify_failed_reference=None):
    """Recognize only the reviewed 12 October stop before any deployment."""
    request = read(root / 'request.json') if (root / 'request.json').exists() else {}
    if grouped.all_mail_preservation(request) is not None:
        approved_grouped_functions(request)
        return grouped.review_blocked_attempt(root, git, gh, artifact, latest_run)
    if 'a5RetirementRelease' in request:
        return standard_sources.load('a5-legacy-direct-no-write-attempt.py').review(root, SimpleNamespace(**globals()))
    reference = request.get('productionBlockedAttemptEvidence')
    if reference is None:
        if verify_failed_reference is None:
            return latest_run('livepalmes-production-release.yml')
        return latest_run('livepalmes-production-release.yml', verify_failed_reference=verify_failed_reference)
    require(isinstance(reference, dict) and set(reference) == {'path', 'sha256'}, 'Reference tentative invalide')
    path = reference['path']
    require(isinstance(path, str) and re.fullmatch(r'\.github/releases/evidence/[A-Za-z0-9_-]+\.json', path),
            'Chemin tentative interdit')
    raw = git('show', 'HEAD:' + path).encode() + b'\n'
    require(hashlib.sha256(raw).hexdigest() == reference['sha256'], 'Empreinte tentative invalide')
    proof = json.loads(raw)
    reviewed_sources = {
        '.github/workflows/livepalmes-production-release.yml': 'bb1aa5722abe032770d11c03e7f85d135930ea738164d0aa8ef619f1c52cb8ba',
        'tools/release-cycle.py': 'c7359059b4a62e9b1666611b700633993dd11d4781814c8db7d1a121b0fe221c',
    }
    require(proof.get('schema') == 1 and proof.get('project') == 'livepalmes'
            and proof.get('productionRun') == 38228508477 and proof.get('blockedRun') == 38306975865
            and proof.get('preparationRun') == 38306261031
            and proof.get('headSha') == 'c9dc7a5047e8311458cc162a0d25521a99bbffc5'
            and proof.get('sourceSha256') == reviewed_sources and proof.get('approval'), 'Tentative non revue')
    for filename, digest in reviewed_sources.items():
        source = git('show', proof['headSha'] + ':' + filename).encode() + b'\n'
        require(hashlib.sha256(source).hexdigest() == digest, 'Source tentative differente')
    repo = os.environ['GITHUB_REPOSITORY']
    runs = gh(f'repos/{repo}/actions/workflows/livepalmes-production-release.yml/runs?branch=main&event=workflow_dispatch&per_page=20')['workflow_runs']
    require(runs and runs[0]['id'] == proof['blockedRun'], 'Nouvelle tentative PROD : examen requis')
    info = gh(f'repos/{repo}/actions/runs/{proof["blockedRun"]}')
    require(info['path'] == '.github/workflows/livepalmes-production-release.yml'
            and info['head_branch'] == 'main' and info['head_sha'] == proof['headSha']
            and info['status'] == 'completed' and info['conclusion'] == 'failure'
            and info.get('run_attempt') == 1, 'Origine tentative invalide')
    jobs = gh(f'repos/{repo}/actions/runs/{proof["blockedRun"]}/jobs?per_page=100')
    require(jobs['total_count'] == 1 and len(jobs['jobs']) == 1, 'Jobs tentative ambigus')
    steps = jobs['jobs'][0]['steps']
    guards = [i for i, step in enumerate(steps) if step['name'] == 'Verifier que PROD correspond encore au bilan']
    require(len(guards) == 1, 'Controle de derive absent ou ambigu')
    guard = guards[0]
    require(steps[guard]['conclusion'] == 'failure' and all(s['conclusion'] == 'success' for s in steps[:guard])
            and any(s['name'] == 'Relire TEST avant toute ecriture PROD' for s in steps[:guard]),
            'Echec different du controle de derive')
    required_skipped = {
        'Verifier les mails desactives avant la bascule NAP', 'Sauvegarder le code PROD avant publication',
        'Chiffrer puis tester la sauvegarde', 'Ouvrir la sauvegarde initiale pour une reprise',
        'Associer les controles au commit', 'Preparer les Functions selectionnees',
        'Simuler les Functions par petits lots', 'Publier les Functions par petits lots',
        'Controler toutes les Functions et les exclusions', 'Confirmer les mails desactives avant Hosting',
        'Publier Hosting apres les controles', 'Controler les pages publiees', 'Relever Hosting apres la tentative',
    }
    tail = steps[guard + 1:]
    require(required_skipped.issubset({s['name'] for s in tail if s['conclusion'] == 'skipped'})
            and all(s['status'] == 'completed' for s in steps)
            and all(s['conclusion'] == 'skipped' or (s['name'] == 'Conclure' and s['conclusion'] == 'failure')
                    or ((s['name'].startswith('Post ') or s['name'] == 'Complete job') and s['conclusion'] == 'success')
                    for s in tail), 'Publication ou etape inconnue apres le controle')
    destination = root / 'blocked-attempt-plan'
    artifact(proof['preparationRun'], 'release-plan', destination, '.github/workflows/livepalmes-production-preflight.yml')
    original = read(destination / 'request.json')
    current = read(root / 'request.json')
    require({k: v for k, v in current.items() if k not in {'productionCleanupEvidence', 'productionBlockedAttemptEvidence'}} == original
            and read(destination / 'baseline.json')['productionRun'] == proof['productionRun'],
            'Perimetre different du bilan examine')
    baseline = latest_run('livepalmes-production-release.yml', skip=proof['blockedRun'])
    require(baseline == proof['productionRun'], 'Reference PROD differente')
    write(root / 'production-blocked-attempt-proof.json', {**proof, 'verifiedNoDeployment': True,
          'steps': [{'name': s['name'], 'conclusion': s['conclusion']} for s in steps]})
    return baseline


def production_evidence(directory):
    root = Path(directory)
    recovered_source = None

    def try_read_only_closure(current):
        nonlocal recovered_source
        context = SimpleNamespace(**globals())
        if forbach.accept(context, root, current):
            recovered_source = 'verified-publication-artifacts'
        elif standard_sources.load('history-production-closure.py').accept(context, root, current):
            recovered_source = 'verified-history-closure'
        return recovered_source is not None

    run_id = reviewed_blocked_production_run(root, try_read_only_closure)
    if not recovered_source:
        path = '.github/workflows/livepalmes-production-release.yml'
        artifact(run_id, 'release-plan', root / 'production-plan', path)
        artifact(run_id, 'production-after', root / 'production-state', path)
        artifact(run_id, 'production-hosting-after', root / 'production-hosting', path)
    plan = read(root / 'production-plan/request.json')
    if 'historyIdentityInstall' in plan:
        return standard_sources.load('history-identity-production-install.py').preserved_reference(
            SimpleNamespace(**globals()), root, run_id)
    if 'historyIdentityActivation' in plan:
        return standard_sources.load('history-identity-production-activation.py').preserved_reference(
            SimpleNamespace(**globals()), root, run_id)
    if 'napFederalCutoverFinal' in plan:
        return standard_sources.load('nap-federal-cutover-controller.py').preserved_reference(
            SimpleNamespace(**globals()), root, run_id)
    old = read(root / 'production-plan/prod-before.json')
    selected = set(read(root / 'production-plan/selection.json'))
    after = read(root / 'production-state/production-after.json')
    hosting = read(root / 'production-hosting/production-hosting-after.json')
    require(after['candidate'] == plan['candidate'] and not after['errors'], 'Publication de reference incoherente')
    previous = {f['name']: f for f in old['functions']}
    functions = []
    for f in after['functions']:
        name = f['name'].split('/')[-1]
        commit = plan['candidate'] if name in selected else previous.get(f['name'], {}).get('commit')
        functions.append({**f, 'commit': commit})
    message = f'LivePalmes {plan["candidate"]} run {run_id}'
    if plan['candidate'] == forbach.CANDIDATE:
        forbach.assert_hosting_preserved(old['hosting'], hosting)
        message = old['hosting']['message']
    state = {'hosting': {**hosting, 'message': message},
             'functions': sorted(functions, key=lambda f: f['name'])}
    state = apply_cleanup_evidence(root, state, run_id)
    write(root / 'baseline.json', {'productionRun': run_id, 'productionCommit': plan['candidate'], 'source': recovered_source or 'verified-publication-artifacts'})
    return state


def apply_cleanup_evidence(root, state, production_run):
    """Replay a reviewed, hash-pinned historical removal, never a live baseline reset."""
    request = read(root / 'request.json') if (root / 'request.json').exists() else {}
    reference = request.get('productionCleanupEvidence')
    if reference is None:
        return state
    require(isinstance(reference, dict) and set(reference) == {'path', 'sha256'}, 'Reference nettoyage invalide')
    path = reference['path']
    require(isinstance(path, str) and re.fullmatch(r'\.github/releases/evidence/[A-Za-z0-9_-]+\.json', path),
            'Chemin preuve nettoyage interdit')
    raw = git('show', 'HEAD:' + path).encode() + b'\n'
    require(hashlib.sha256(raw).hexdigest() == reference['sha256'], 'Empreinte nettoyage invalide')
    proof = json.loads(raw)
    require(proof.get('schema') == 1 and proof.get('productionRun') == production_run
            and proof.get('project') == 'livepalmes' and proof.get('approval'), 'Origine nettoyage invalide')
    allowed = set(json.loads(run(['node', '-e', 'const m=require(process.argv[1]);console.log(JSON.stringify([...m.NAP_RETIRED_FUNCTIONS,...m.NAP_UNUSED_FUNCTIONS]))', str(ROOT / 'tools/firebase-test-backend-lots.js')])))
    steps = proof.get('steps', [])
    require(steps and len(steps) <= 20, 'Etapes nettoyage absentes')
    for step in steps:
        require(step.get('completedAt') and step.get('backupVerified') is True
                and re.fullmatch(r'[0-9a-f]{64}', step.get('backupSha256', ''))
                and step.get('napWrites') == 0 and step.get('mailSends') == 0, 'Nettoyage non verifie')
        require(step.get('hosting') == {k: state['hosting'][k] for k in ['version', 'message']}, 'Hosting modifie par nettoyage')
        before = step.get('before', [])
        after = step.get('after', [])
        require(len({f['name'] for f in before}) == len(before)
                and sorted(before, key=lambda f: f['name']) == state['functions'],
                'Etat avant nettoyage different de la preuve PROD')
        deleted = step.get('deleted', [])
        require(deleted and len(deleted) == len(set(deleted))
                and all(n.startswith('projects/livepalmes/locations/europe-west1/functions/')
                        and n.split('/')[-1] in allowed for n in deleted)
                and set(deleted).issubset({f['name'] for f in state['functions']}), 'Suppressions historiques interdites')
        remaining = [f for f in state['functions'] if f['name'] not in deleted]
        require(len({f['name'] for f in after}) == len(after)
                and sorted(after, key=lambda f: f['name']) == remaining, 'Autre modification pendant nettoyage')
        state = {**state, 'functions': remaining}
    write(root / 'production-cleanup-proof.json', proof)
    return state


def freeze_plan(directory, evidence=False):
    root = Path(directory)
    request = read(root / 'request.json')
    state = production_evidence(root) if evidence else snapshot('livepalmes')
    require(state['hosting']['version'] == request['productionHosting'], 'PROD differente du bilan')
    # Initial release recorded before reusable cycle. Subsequent Hosting releases carry the SHA.
    initial = request['productionCommit'] == '995ec7025e31cd147444e38a99afba69808a1406' and request['productionHosting'] == 'sites/livepalmes/versions/61bbdb3230029827'
    if evidence and request['productionCommit'] == forbach.CANDIDATE:
        require(read(root / 'baseline.json')['productionCommit'] == forbach.CANDIDATE,
                'Commit backend Forbach non prouve par les artefacts PROD')
    else:
        require(initial or state['hosting']['message'].startswith('LivePalmes ' + request['productionCommit'] + ' run '), 'Commit PROD non prouve par la release')
    write(root / 'prod-before.json', state)
    names = {f['name'].split('/')[-1]: f for f in state['functions']}
    selected = read(root / 'selection.json')
    selected = [n for n in selected if n in approved_extra_functions(request) or needs_function(names.get(n), n, request['candidate'])]
    if direct_release.approved(request):
        selected = direct_release.select(request, selected, read(root/'baseline.json'), names)
        write(root/'direct-scope-proof.json', direct_release.scope())
    require_access_request_selection(request, selected)
    if http_headers.approved(request):
        write(root/'http_headers-scope-proof.json', http_headers.freeze(request, read(root/'baseline.json'), names, selected, git, read(root/'paths.json')))
    if direct_csp.approved(request):
        write(root/'direct_csp-scope-proof.json', direct_csp.freeze(request, read(root/'baseline.json'), names, selected, git, read(root/'paths.json')))
    if any(k in request for k in ['a6ReliabilityRelease', 'a4DependenciesRelease', 'a5RetirementRelease', 'accessRevocationRelease', 'portalSessionPrepareRelease', 'portalSessionEnforcementRelease', 'optionalAccessObservationRelease']):
        source_policy(request).test_evidence(root, SimpleNamespace(**globals()))
    if source_policy(request).enabled(request):
        manifest = source_policy(request).freeze(request, read(root/'baseline.json'), names, selected,
              production_selection_fingerprints, production_conservative_fingerprints if request.get('standardSources', {}).get('schema') == 2
              else backend_fingerprints, git, read(root/'paths.json'))
        write(root/'standard-source-manifest.json', manifest)
        if manifest.get('kind') == 'standard-existing-sources-v2' and manifest['selected']:
            completion = standard_sources.load('standard-source-hosting-completion.py')
            write(root/completion.PLAN, completion.plan_record(manifest))
    if november_release.approved(request):
        write(root / 'november-scope-proof.json', november_release.verify(request, read(root / 'baseline.json'), names, backend_fingerprints))
    if reference_cleanup.approved(request):
        write(root / 'reference-cleanup-scope-proof.json', reference_cleanup.verify(request, read(root / 'baseline.json'), names, production_selection_fingerprints))
    if public_navigation_direct.approved(request):
        write(root / 'public-navigation-direct-scope-proof.json', public_navigation_direct.verify(request, read(root / 'baseline.json'), names, production_selection_fingerprints, backend_fingerprints))
    if direct_reliability.approved(request):
        write(root / 'direct-reliability-scope-proof.json', direct_reliability.verify(request, read(root / 'baseline.json'), names, production_selection_fingerprints, backend_fingerprints))
    if direct_realtime.approved(request):
        write(root / 'direct-realtime-scope-proof.json', direct_realtime.verify(request, read(root / 'baseline.json'), names, production_selection_fingerprints, backend_fingerprints))
        write(root / 'direct-realtime-test-rules-proof.json', direct_realtime.load('direct_realtime_test_rules','direct-realtime-production-rules.py').verify_test_evidence(root))
        write(root / 'direct-realtime-observed-base-proof.json', direct_realtime.load('direct_realtime_observed_base','direct-realtime-production-rules.py').verify_observed_base(root))
    if public_navigation_touch.approved(request):
        write(root / 'public-navigation-touch-scope-proof.json', public_navigation_touch.verify(request, read(root / 'baseline.json'), names, production_selection_fingerprints, backend_fingerprints))
    if november10_release.approved(request):
        write(root / 'november10-scope-proof.json', november10_release.verify(request, read(root / 'baseline.json'), names, production_selection_fingerprints))
    if team_trophy.approved(request):
        require(read(root/'baseline.json')['productionRun'] == 41354381330 and len(names) == 115
                and team_trophy.NEW not in names, 'Reference PROD equipes differente')
    if validated_portal.approved(request):
        write(root / 'validated-portal-proof.json', validated_portal.verify(request, read(root / 'baseline.json'), names))
    if portal_access_ns.approved(request):
        write(root / 'portal-access-ns-proof.json', portal_access_ns.verify(request, read(root / 'baseline.json'), names))
    if nap_account.approved(request):
        write(root / 'nap-account-proof.json', nap_account.verify(request, read(root / 'baseline.json'), names))
    if nap_retained.approved(request):
        nap_retained.selection(request, selected)
        write(root / 'nap-retained-proof.json', nap_retained.verify(request, read(root / 'baseline.json'), names, backend_fingerprints))
    if approved_license_report_functions(request):
        proof = license_release.verify(request, read(root/'baseline.json'),
            backend_fingerprints(request['productionCommit']), backend_fingerprints(request['candidate']), names)
        c = license_release.contract(request)
        artifact(c['migrationRun'], 'nap-license-reports-result', root/'license-migration', '.github/workflows/nap-authorized-license-reports.yml')
        migrated = read(root/'license-migration/result.json')
        require(migrated.get('verified') is True and migrated.get('sourceHash') == c['sourceHash']
                and migrated.get('imported') == 10 and migrated.get('alreadyPresent') == 0
                and migrated.get('realEmailsSent') == 0 and migrated.get('nativeRowsChanged') == 0,
                'Reprise NAP initiale non prouvee')
        proof['migrationRun'] = c['migrationRun']
        proof['officialSourceHash'] = c['sourceHash']
        write(root / 'license-report-proof.json', proof)
    if public_reader_idf_preservation(request) is not None:
        before = backend_fingerprints(request['productionCommit'])
        after = backend_fingerprints(request['candidate'])
        require(set(before) == set(after)
                and {n for n in after if before[n] != after[n]} == {'readNapPublicSwimmer'}
                and (before['readNapPublicSwimmer'], after['readNapPublicSwimmer']) == PUBLIC_READER_IDF_HASHES
                and names.get('readNapPublicSwimmer', {}).get('state') == 'ACTIVE',
                'Dependances du lecteur public ou inventaire different du perimetre approuve')
        write(root / 'public-reader-idf-proof.json', {'pair': list(PUBLIC_READER_IDF_PAIR),
            'fingerprints': list(PUBLIC_READER_IDF_HASHES), 'onlyChangedFunction': 'readNapPublicSwimmer',
            'existingReader': True, 'networkCalls': 0})
    if club_directory_idf_preservation(request) is not None:
        before = backend_fingerprints(request['productionCommit'])
        after = backend_fingerprints(request['candidate'])
        require(set(before) == set(after)
                and {n for n in after if before[n] != after[n]} == set(CLUB_DIRECTORY_HASHES)
                and all((before[n], after[n]) == hashes for n, hashes in CLUB_DIRECTORY_HASHES.items())
                and all(names.get(n, {}).get('state') == 'ACTIVE' for n in CLUB_DIRECTORY_HASHES),
                'Dependances ou inventaire repertoires club hors perimetre approuve')
        write(root / 'club-directory-idf-proof.json', {'pair': list(CLUB_DIRECTORY_PAIR),
            'fingerprints': CLUB_DIRECTORY_HASHES, 'selected': selected, 'existingFunctions': True,
            'sourceOnly': True, 'configurationChanges': False, 'networkCalls': 0})
    if approved_grouped_functions(request):
        proof = grouped.verify_fingerprints(backend_fingerprints(request['productionCommit']),
            backend_fingerprints(request['candidate']), names)
        require(read(root / 'baseline.json')['productionRun'] == grouped.contract()['productionRun'],
                'Reference PROD groupee differente')
        if grouped.all_mail_preservation(request) is not None:
            proof.pop('idfUnchanged')
            proof['mailPreservation'] = grouped.all_mail_preservation(request)
        write(root / 'grouped-idf-proof.json', proof)
    if approved_bcc_functions(request):
        require(read(root / 'baseline.json')['productionRun'] == bcc.for_request(request).contract()['productionRun'], 'Reference PROD CCI differente')
        write(root / 'bcc-proof.json', bcc.for_request(request).verify_fingerprints(backend_fingerprints(request['productionCommit']),
            backend_fingerprints(request['candidate']), names))
    if request.get('excludedBackendEvidence') is not None:
        verify_excluded_backend(root, state, selected)
    else:
        # Existing UI-only requests need no review. New backend requests are
        # rejected earlier by validate_request without structured evidence.
        require(not selected, 'Preuve structuree des exclusions backend absente')
    if request.get('standardSources', {}).get('schema') == 2 or any(
            k in request for k in ('a6ReliabilityRelease', 'a4DependenciesRelease', 'organizerFeesRelease', 'clubPaymentPdfRelease')):
        selected = sorted(selected)
    write(root / 'selection.json', selected)
    with open(os.environ['GITHUB_STEP_SUMMARY'], 'a') as summary:
        summary.write('\n## Bilan avant publication\n\n')
        summary.write(f"Version TEST : `{request['candidate']}`. Base PROD : `{request['productionCommit']}`.\n\n")
        for item in request['changes']:
            summary.write('- ' + item['title'].replace('\n', ' ') + ' â€” ' + item['validation'].replace('\n', ' ') + '\n')
        summary.write(f"\nFunctions selectionnees : {len(read(root / 'selection.json'))}. Regles/index/donnees exclus.\n")
        summary.write('\nTraitements : ' + (', '.join(selected) or 'aucun') + '.\n')
        if evidence:
            summary.write('\nBilan fonde sur les preuves de publication, sans acces Google. Firebase sera relu apres votre unique approbation et avant toute ecriture ; toute derive bloquera.\n')


def verify_excluded_backend(directory, state, selected):
    """Verify every retained changed function, never silently expand a lot."""
    root = Path(directory)
    request = read(root / 'request.json')
    scope = bcc.for_request(request)
    if scope.contract().get('limitedOct27'):
        scope.verify_retained(root, state, selected, SimpleNamespace(**globals()))
        return
    if any(k in request for k in ['publicAccessRelease', 'accessRevocationRelease', 'portalSessionPrepareRelease', 'portalSessionEnforcementRelease', 'optionalAccessObservationRelease']):
        source_policy(request).verify_retained_backend(root, state, selected, SimpleNamespace(**globals()))
        return
    review = request['excludedBackendEvidence']
    baseline = read(root / 'baseline.json')
    require(review['productionRun'] == baseline['productionRun']
            and review['candidate'] == request['candidate'], 'Origine revue backend differente du bilan')
    conservative = production_conservative_fingerprints if request.get('standardSources', {}).get('schema') == 2 else backend_fingerprints
    desired = conservative(request['candidate'])
    base = conservative(request['productionCommit'])
    retained = {}
    for function in state['functions']:
        name = function['name'].split('/')[-1]
        if name in selected:
            continue
        require(function.get('state') == 'ACTIVE' and SHA.fullmatch(str(function.get('commit', '')))
                and function.get('revision'), 'Provenance fonction conservee inconnue: ' + name)
        previous = conservative(function['commit'])
        require(name in desired and name in previous, 'Export conserve absent: ' + name)
        if previous[name] != desired[name]:
            retained[name] = (function, previous[name])
    rows = {row['name']: row for row in review['functions']}
    require(len(rows) == len(review['functions']) and set(rows) == set(retained),
            'Revue incomplete ou fonction exclue ajoutee')
    changed = []
    for name, (function, previous) in retained.items():
        row = rows[name]
        require(row['commit'] == function['commit'] and row['revision'] == function['revision']
                and row['before'] == previous and row['after'] == desired[name],
                'Empreinte ou revision exclue differente: ' + name)
        if base.get(name) != desired[name]:
            changed.append({'name': name, 'commit': function['commit']})
    # Earlier divergence is recorded, not treated as a reason to upgrade a
    # retained service. New divergence must pass the pinned offline suite.
    suite_path = ROOT / 'tests/release-excluded-backend-compatibility-tests.js'
    if request.get('standardSources', {}).get('schema') == 2:
        require(not retained and review['suite'] == 'retained-backend-fingerprints-v2',
                'Le parcours courant exige toutes les empreintes conservees identiques')
        suite_path = ROOT / 'tools/standard-source-policy-v2.py'
        result = {'suite':review['suite'], 'candidate':request['candidate'],
                  'productionCommit':request['productionCommit'], 'result':'success',
                  'networkCalls':0, 'passedFunctions':[], 'allRetainedFingerprintsIdentical':True}
    elif november_release.approved(request):
        november_release.retained_test_origins(request, read(root / 'test-proof.json'))
        require(sorted(retained) == november_release.contract()['retainedFunctions'], 'Revue November hors des deux preferences')
        require(not changed, 'Nouvelle divergence des preferences hors de la preuve heritee November')
        suite_path = ROOT / 'tools/verify-november-retained-scope.js'
        result = json.loads(run(['node', str(suite_path), str(ROOT), request['productionCommit'], request['candidate']]))
        require(result.get('passedFunctions') == sorted(retained), 'Perimetre de preuve November incomplet')
        # The proof reviews both old packages, while the common result contract
        # lists only NEW divergence since productionCommit. Both differences
        # were already present in the previous, authenticated production plan.
        result['reviewedFunctions'] = result['passedFunctions']
        result['passedFunctions'] = []
    elif direct_release.approved(request):
        direct_release.scope()
        result = {'suite':review['suite'], 'candidate':request['candidate'],
                  'productionCommit':request['productionCommit'], 'result':'success',
                  'networkCalls':0, 'passedFunctions':sorted(row['name'] for row in changed)}
    else:
        result = json.loads(run(['node', str(ROOT / 'tests/release-excluded-backend-compatibility-tests.js'),
                             str(ROOT), request['productionCommit'], request['candidate'],
                             json.dumps(sorted(changed, key=lambda row: row['name']))])) if changed else {
            'suite': review['suite'], 'candidate': request['candidate'], 'productionCommit': request['productionCommit'],
            'result': 'success', 'networkCalls': 0, 'passedFunctions': []}
    require(result.get('suite') == review['suite'] and result.get('candidate') == request['candidate']
            and result.get('productionCommit') == request['productionCommit']
            and result.get('result') == 'success' and result.get('networkCalls') == 0
            and result.get('passedFunctions') == sorted(row['name'] for row in changed),
            'Compatibilite des consommateurs exclus non demontree')
    result['reviewSha256'] = hashlib.sha256(json.dumps(review, sort_keys=True).encode()).hexdigest()
    result['suiteSha256'] = hashlib.sha256(suite_path.read_bytes()).hexdigest()
    result['retainedFunctions'] = (sorted(f['name'].split('/')[-1] for f in state['functions']
                                        if f['name'].split('/')[-1] not in selected)
                                   if request.get('standardSources', {}).get('schema') == 2 else sorted(rows))
    write(root / 'excluded-backend-verification.json', result)


def compare_prod(directory):
    require(snapshot('livepalmes') == read(Path(directory) / 'prod-before.json'), 'PROD a change depuis le bilan : nouvelle preparation requise')


def stage(candidate, project, destination, sha):
    require(project in PROJECTS and SHA.fullmatch(sha), 'Cible ou commit invalide')
    if project == 'livepalmes':
        subprocess.run(['node', str(ROOT / 'tools/prepare-production-functions.js'), candidate, destination, os.environ['APP_CHECK']], check=True)
    else:
        subprocess.run(['node', str(Path(candidate) / 'tools/prepare-firebase-test-functions.js'), 'all-safe', str(Path(destination).resolve())], check=True)
    index = Path(destination) / 'functions/index.js'
    if project == 'livepalmes' and os.environ.get('PLAN'):
        request = read(Path(os.environ['PLAN']) / 'request.json')
        team_scope = team_trophy.approved(request)
        if approved_public_nap_functions(request):
            subprocess.run(['node', str(ROOT / 'tools/prepare-production-nap-reader.js'), destination], check=True)
        notification = approved_notification_functions(request) + approved_public_nap_functions(request) + approved_access_request_functions(request)
        if team_scope:
            team_trophy.prepare_trophy_secret(destination)
            notification.append(team_trophy.NEW)
        if notification:
            if os.environ.get("PRODUCTION_ISOLATED_INPUTS"):
                selector = Path(destination) / "selector.txt"
                base = selector.read_text().strip()
                selector.write_text(",".join([base, *("functions:" + name for name in notification)]) + "\n")
            index.write_text(index.read_text() + '\nfor (const name of ' + json.dumps(notification) + ') { if (!backend[name]?.__endpoint) throw new Error("Export notifications absent: " + name); exports[name] = backend[name]; }\n')
    index.write_text(index.read_text() + '\nfor (const fn of Object.values(exports)) { if (!fn.__endpoint) throw new Error("Endpoint absent"); fn.__endpoint.labels = { ...fn.__endpoint.labels, "livepalmes-commit": ' + json.dumps(sha) + ' }; }\n')


def deploy_command(command, project):
    if project != 'livepalmes-test':
        subprocess.run(command, check=True)
        return
    for attempt in range(3):
        list_failure, upload_started = False, False
        with subprocess.Popen(command, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True) as process:
            for line in process.stdout:
                print(line, end='', flush=True)
                plain = re.sub(r'\x1b\[[0-9;]*m', '', line).strip()
                list_failure |= plain == 'Error: Failed to list functions for livepalmes-test'
                upload_started |= bool(re.search(r'functions: (?:functions source uploaded|(?:creating|updating|deleting) )', plain))
            result = process.wait()
        if result == 0:
            return
        if not list_failure or upload_started or attempt == 2:
            raise subprocess.CalledProcessError(result, command)
        delay = 20 * (attempt + 1)
        print(f'Consultation des Functions TEST interrompue avant publication ; nouvel essai du meme lot dans {delay} secondes.', flush=True)
        time.sleep(delay)


def deploy_batches(project, candidate, stage_path, selection_path, dry_run):
    require(project in PROJECTS, 'Projet interdit')
    require(read(os.environ['GOOGLE_APPLICATION_CREDENTIALS'])['project_id'] == project, 'Compte incorrect')
    selected = read(selection_path)
    extra = approved_extra_functions(read(Path(os.environ['PLAN']) / 'request.json')) if project == 'livepalmes' and os.environ.get('PLAN') else []
    require(len(selected) == len(set(selected)) and set(selected).issubset(set(safe_functions(candidate, project)) | set(extra)), 'Selection interdite')
    source_only = set(extra) - set(approved_notification_functions(read(Path(os.environ['PLAN']) / 'request.json'))) - set(approved_public_nap_functions(read(Path(os.environ['PLAN']) / 'request.json'))) - set(approved_access_request_functions(read(Path(os.environ['PLAN']) / 'request.json'))) if extra else set()
    if extra and team_trophy.approved(read(Path(os.environ['PLAN']) / 'request.json')):
        source_only.discard(team_trophy.NEW)
    if project == 'livepalmes' and os.environ.get('PLAN'):
        require_access_request_selection(read(Path(os.environ['PLAN']) / 'request.json'), selected)
    selected = [name for name in selected if name not in source_only]
    cli = str(Path(candidate).resolve() / 'tests/firestore-rules/node_modules/.bin/firebase')
    sha = os.environ['CANDIDATE_SHA']
    last_start = 0
    for offset in range(0, len(selected), 10):
        batch = selected[offset:offset + 10]
        if not dry_run:
            time.sleep(max(0, 61 - (time.monotonic() - last_start)))
        last_start = time.monotonic()
        batch_started = last_start
        command = [cli, 'deploy', '--project', project, '--config', str(Path(stage_path).resolve() / 'firebase.json'), '--only', ','.join('functions:' + n for n in batch), '--non-interactive', '--force']
        if dry_run:
            command.append('--dry-run')
        deploy_command(command, project)
        if not dry_run:
            functions = {f['name'].split('/')[-1]: f for f in snapshot(project)['functions']}
            require(all(n in functions and functions[n]['state'] == 'ACTIVE' and functions[n]['commit'] == sha for n in batch), 'Lot incomplet : publication interrompue avant Hosting')
        print(f'Lot {offset // 10 + 1} controle ({len(batch)} Functions).', flush=True)
        elapsed = round(time.monotonic() - batch_started, 1)
        timing = {'project': project, 'mode': 'simulation' if dry_run else 'deploy',
                  'batch': offset // 10 + 1, 'functions': batch, 'seconds': elapsed}
        print('Duree lot : ' + json.dumps(timing), flush=True)
        summary = os.environ.get('GITHUB_STEP_SUMMARY')
        if summary:
            with open(summary, 'a', encoding='utf-8') as stream:
                stream.write(f'\nLot {timing["batch"]} {project} ({timing["mode"]}) : {len(batch)} fonctions, {elapsed} s â€” ' + ', '.join(batch) + '\n')


def team_hosting_resume(root, request, selected):
    team_trophy.selection(request, selected)
    after = read(root / 'previous/production-after.json')
    functions = after['functions']
    require(after['candidate'] == request['candidate'] and after['errors'] == []
            and len(functions) == len(selected)
            and {f['name'] for f in functions} == {team_trophy.PREFIX + name for name in selected}
            and all(f['state'] == 'ACTIVE' and f['revision'] and f['updateTime'] for f in functions),
            'Reprise Hosting interdite sans preuve complete des Functions')
    witness = 'team-trophy-controls-before.json'
    guards = root / 'previous/guards'
    before = read(guards / witness)
    require(before and before == read(guards / 'team-trophy-controls-after.json'),
            'Temoins mails et automates de la tentative incoherents')
    write(root / witness, before)


def fetch_plan(preparation, resume, directory):
    root = Path(directory)
    if resume != '0':
        info = gh(f'repos/{os.environ["GITHUB_REPOSITORY"]}/actions/runs/{resume}')
        require(info['path'] == '.github/workflows/livepalmes-production-release.yml', 'Run de reprise incorrect')
        artifact(resume, 'release-plan', root)
        require({'historyIdentityInstall', 'historyIdentityActivation'}.isdisjoint(read(root / 'request.json')),
                'Service des identités : examiner les reçus, aucune reprise générique')
        artifact(resume, 'production-code-backup', root / 'encrypted')
        artifact(resume, 'production-after', root / 'previous')
        # A Hosting attempt always records its resulting release, including on failure.
        items = gh(f'repos/{os.environ["GITHUB_REPOSITORY"]}/actions/runs/{resume}/artifacts?per_page=100')['artifacts']
        if any(a['name'] == 'production-hosting-after' for a in items):
            artifact(resume, 'production-hosting-after', root / 'previous')
        if approved_bcc_functions(read(root / 'request.json')):
            artifact(resume, 'production-bcc-guards', root)
        if nap_account.approved(read(root / 'request.json')):
            artifact(resume, 'production-idf-preservation', root / 'previous/guards')
        if portal_access_ns.approved(read(root / 'request.json')):
            artifact(resume, 'production-idf-preservation', root / 'previous/guards')
            for witness in ['portal-access-ns-before.json', 'portal-access-ns-after.json']:
                source = root/'previous/guards'/witness
                if source.exists():
                    write(root/witness, read(source))
        if validated_portal.approved(read(root / 'request.json')):
            artifact(resume, 'production-idf-preservation', root / 'previous/validated-guards')
            for witness in ['validated-portal-before.json', 'validated-portal-after.json']:
                source = root/'previous/validated-guards'/witness
                if source.exists():
                    write(root/witness, read(source))
        if november_release.approved(read(root / 'request.json')):
            guards = root / 'previous/november-guards'
            artifact(resume, 'production-idf-preservation', guards, '.github/workflows/livepalmes-production-release.yml')
            november_release.restore_witness(root, guards)
        if reference_cleanup.approved(read(root / 'request.json')):
            guards = root / 'previous/reference-cleanup-guards'
            artifact(resume, 'production-idf-preservation', guards, '.github/workflows/livepalmes-production-release.yml')
            reference_cleanup.restore_witness(root, guards)
        if public_navigation_direct.approved(read(root / 'request.json')):
            guards = root / 'previous/public-navigation-direct-guards'
            artifact(resume, 'production-idf-preservation', guards, '.github/workflows/livepalmes-production-release.yml')
            public_navigation_direct.restore_witness(root, guards)
        if direct_reliability.approved(read(root / 'request.json')):
            guards = root / 'previous/direct-reliability-guards'
            artifact(resume, 'production-idf-preservation', guards, '.github/workflows/livepalmes-production-release.yml')
            direct_reliability.restore_witness(root, guards)
        if public_navigation_touch.approved(read(root / 'request.json')):
            guards = root / 'previous/public-navigation-touch-guards'
            artifact(resume, 'production-idf-preservation', guards, '.github/workflows/livepalmes-production-release.yml')
            public_navigation_touch.restore_witness(root, guards)
        if (source_policy(read(root/'request.json')).enabled(read(root/'request.json'))
                and read(root/'request.json').get('standardSources', {}).get('schema') != 2):
            guards = root/'previous/standard-guards'
            info = artifact(resume, 'production-idf-preservation', guards)
            require(info['path'] == '.github/workflows/livepalmes-production-release.yml',
                    'Temoins de reprise hors workflow officiel')
            source_policy(read(root/'request.json')).restore_witness(root, guards)
        if november10_release.approved(read(root / 'request.json')):
            guards = root / 'previous/november10-guards'
            artifact(resume, 'production-idf-preservation', guards, '.github/workflows/livepalmes-production-release.yml')
            november10_release.restore_witness(root, guards)
    else:
        artifact(preparation, 'release-plan', root, '.github/workflows/livepalmes-production-preflight.yml')
    value = read(root / 'request.json')
    forbach_function_only = value['candidate'] == forbach.CANDIDATE
    if forbach_function_only:
        forbach.validate_plan(root, value, preparation, resume, os.environ.get('READINESS_RUN'), SimpleNamespace(**globals()))
    require(not (resume != '0' and http_headers.approved(value)), 'Reprise HTTP automatique non autorisee : arret sans ecriture')
    require(not (resume != '0' and direct_csp.approved(value)), 'Reprise CSP automatique interdite')
    require(not (resume != '0' and direct_realtime.approved(value)), 'Reprise signal prive non autorisee : arret sans ecriture')
    require(not (resume != '0' and any(k in value for k in ['officialReviewRelease', 'publicPrivacyRelease', 'publicAccessRelease', 'portalSessionPrepareRelease', 'portalSessionEnforcementRelease', 'optionalAccessObservationRelease'])), 'Reprise du contrat specifique non autorisee : arret sans ecriture')
    require(not (resume != '0' and 'officialsTopCityRelease' in value.get('standardSources', {})),
            'Reprise du contrat officiels/TOP non autorisee')
    require(not (resume != '0' and 'regionalRecordsCareerRelease' in value.get('standardSources', {})),
            'Reprise du contrat records regionaux/fiche non autorisee')
    require(not (resume != '0' and 'historyPublicRelease' in value.get('standardSources', {})),
            'Reprise du contrat Historique public non autorisee')
    require(not (resume != '0' and any(marker in value.get('standardSources', {}) for marker in ('napFusionNativeRelease', 'napFusionHistoryRelease'))),
            'Reprise generique interdite pour la protection des liens natifs du palmares')
    require(not (resume != '0' and 'historyIdentityYearRelease' in value.get('standardSources', {})),
            'Reprise generique de la correction Historique non autorisee')
    require(not (resume != '0' and 'directWinPalmeGroupRelease' in value.get('standardSources', {})),
            'Reprise generique interdite pour la livraison Direct–WinPalme groupee')
    require(not (resume != '0' and 'winpalmeMastersRelaysRelease' in value.get('standardSources', {})),
            'Reprise generique interdite pour la correction des relais Masters')
    require(not (resume != '0' and 'decisionRecapRelease' in value.get('standardSources', {})),
            'Reprise generique des confirmations et recapitulatifs interdite')
    require(not (resume != '0' and 'directForfaitsEquipesRelease' in value.get('standardSources', {})),
            'Reprise generique des forfaits PDF et equipes engagees interdite')
    require(not (resume != '0' and 'dijonResultsRelease' in value.get('standardSources', {})),
            'Reprise generique des resultats Dijon interdite')
    require(not (resume != '0' and 'homeCdnCacheRelease' in value.get('standardSources', {})),
            'Reprise generique du cache CDN accueil interdite')
    require(not (resume != '0' and 'importTimingRelease' in value.get('standardSources', {})),
            'Reprise generique interdite pour le chronometrage ZIP')
    require(not (resume != '0' and 'dijonWinPalmeRelease' in value.get('standardSources', {})),
            'Reprise generique Dijon–WinPalme non autorisee')
    require(not value.get('verificationOnly'), 'Bilan de verification uniquement : publication interdite')
    require(SHA.fullmatch(value['candidate']), 'Commit invalide')
    selected = read(root / 'selection.json')
    backend = bool(selected)
    require(resume == '0' or 'a6ReliabilityRelease' not in value, 'Reprise A6 non qualifiée')
    if resume != '0' and 'a4DependenciesRelease' in value:
        source_policy(value).qualify_recovery(root, resume, info, items, selected)
    if resume != '0' and 'a5RetirementRelease' in value:
        completion = standard_sources.load('a5-legacy-direct-production-completion.py')
        require(completion.qualify(root,resume,info,items,selected,SimpleNamespace(**globals())), 'Finition A5 non qualifiee')
        backend = False
    if resume != '0' and any(k in value for k in ('organizerFeesRelease', 'clubPaymentPdfRelease')):
        source_policy(value).qualify_hosting_only(root, resume, info, items, selected)
        backend = False
    if resume != '0' and 'accessRevocationRelease' in value:
        completion = standard_sources.load('access-revocation-production-recovery.py')
        require(completion.hosting_only(root,value,selected,SimpleNamespace(**globals())), 'Cloture Hosting A3.3 non qualifiee')
        backend = False
    standard_hosting_only = resume != '0' and (root/'standard-hosting-completion-policy.json').exists()
    if standard_hosting_only:
        completion = standard_sources.load('standard-source-hosting-completion.py')
        completion.qualify(root,preparation,resume,info,items,SimpleNamespace(**globals()))
        backend = False
    sb_hosting_only = resume != '0' and 'importSbResultsRelease' in value.get('standardSources', {})
    if sb_hosting_only:
        completion = standard_sources.load('import-sb-hosting-completion.py')
        completion.qualify(root,preparation,resume,info,items,SimpleNamespace(**globals()))
        backend = False
    if resume != '0' and team_trophy.approved(value):
        require(resume == '41743477574' and info['conclusion'] == 'failure'
                and not (root / 'previous/production-hosting-after.json').exists(),
                'Tentative equipes/trophee hors reprise Hosting approuvee')
        artifact(resume, 'production-idf-preservation', root / 'previous/guards')
        team_hosting_resume(root, value, selected)
        backend = False
    evidence_path = root / 'test-proof.json'
    verified = reusable_verification(read(evidence_path), value['candidate']) if evidence_path.exists() else False
    output(candidate=value['candidate'], backend=str(backend).lower(), verified=str(verified).lower(),
           forbach_function_only=str(forbach_function_only).lower(),
           sb_hosting_only=str(sb_hosting_only).lower(),
           standard_hosting_only=str(standard_hosting_only).lower(),
           a5_retirement_rules=str('a5RetirementRelease' in value and bool(source_policy(value).approved(value))).lower(),
           direct_realtime_rules=str(bool(direct_realtime.approved(value))).lower(),
           preserved_sources_only=str(bool(source_policy(value).enabled(value) or november10_release.approved(value) or reference_cleanup.approved(value) or public_navigation_direct.approved(value) or direct_reliability.approved(value) or direct_realtime.approved(value) or public_navigation_touch.approved(value))).lower(),
           license_reports=str(bool(approved_license_report_functions(value))).lower(),
           portal_session_enforcement_reader=str('portalSessionEnforcementRelease' in value and bool(source_policy(value).approved(value))).lower(),
           portal_session_enforcement_rules=str('portalSessionEnforcementRelease' in value and bool(source_policy(value).approved(value))).lower(),
           optional_access_reader=str('optionalAccessObservationRelease' in value and bool(source_policy(value).approved(value))).lower(),
           portal_session_prepare_reader=str('portalSessionPrepareRelease' in value and bool(source_policy(value).approved(value))).lower(),
           access_revocation_reader=str('accessRevocationRelease' in value and bool(source_policy(value).approved(value))).lower(),
           idf_preservation=str(idf_preservation(value) is not None).lower(),
           mail_controls=str(idf_preservation(value) is not None or any(value.get(k) for k in
               ['additionalNotificationFunctions','additionalPublicNapFunctions','additionalAccessRequestFunctions',
                'additionalClubDirectoryFunctions','additionalGroupedFunctions','additionalBccFunctions'])).lower(),
           nap_account=str(bool(nap_account.approved(value))).lower(),
           bcc_preservation=str(bool(approved_bcc_functions(value))).lower())


def verify_resume(directory, backup):
    root = Path(directory)
    if (root/'standard-hosting-selection.json').exists():
        completion = standard_sources.load('standard-source-hosting-completion.py')
        return completion.verify_resume(root, Path(backup), SimpleNamespace(**globals()))
    if (root/'sb-hosting-completion.json').exists():
        completion = standard_sources.load('import-sb-hosting-completion.py')
        return completion.verify_resume(root,Path(backup),SimpleNamespace(**globals()))
    spec = importlib.util.spec_from_file_location('release_state', ROOT / 'tools/production-release-state.py')
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    os.environ['CONFIRM_CODE_ROLLBACK'] = 'livepalmes'
    module.rollback(Path(backup), root / 'previous/production-after.json', apply=False)
    expected = read(root / 'previous/production-after.json')
    current = snapshot('livepalmes')
    require({f['name']: {k: f[k] for k in ['name', 'revision', 'updateTime', 'state']} for f in current['functions']} == {f['name']: f for f in expected['functions']}, 'Revisions modifiees depuis la tentative')
    after_hosting = root / 'previous/production-hosting-after.json'
    expected_hosting = read(after_hosting) if after_hosting.exists() else read(root / 'prod-before.json')['hosting']
    require(current['hosting']['name'] == expected_hosting['name'], 'Hosting modifie depuis la tentative')
    request = read(root / 'request.json')
    if 'a5RetirementRelease' in request:
        require(current['hosting']['version'] == request['productionHosting'], 'Version Hosting A5 initiale differente')
        standard_sources.load('a5-legacy-direct-production-completion.py').verify(root, Path(backup), module)
    if any(k in request for k in ('organizerFeesRelease', 'clubPaymentPdfRelease')):
        require(current['hosting']['version'] == request['productionHosting'], 'Version Hosting initiale differente')
        source_policy(request).verify_installed_archives(root, Path(backup), module)


def main():
    mode, *args = sys.argv[1:]
    if mode == 'fetch-plan':
        fetch_plan(*args)
    elif mode == 'verify-resume':
        verify_resume(*args)
    elif mode in {'standard-hosting-before', 'standard-hosting-after'}:
        completion = standard_sources.load('standard-source-hosting-completion.py')
        verify = completion.verify_hosting_before if mode == 'standard-hosting-before' else completion.verify_revisions
        verify(Path(args[0]), SimpleNamespace(**globals()))
    elif mode == 'request':
        prepare_request(*args)
    elif mode == 'artifact':
        artifact(*args)
    elif mode == 'proof':
        proof(*args)
    elif mode == 'verify-test':
        verify_test(*args)
    elif mode == 'verify-test-evidence':
        verify_test(*args, live=False)
    elif mode == 'freeze-evidence':
        freeze_plan(*args, evidence=True)
    elif mode == 'test-selection':
        test_selection(*args)
    elif mode == 'backend-proof':
        backend_proof(*args)
    elif mode == 'check-test':
        check_test(*args)
    elif mode == 'selection':
        prepare_selection(*args)
    elif mode == 'freeze':
        freeze_plan(*args)
    elif mode == 'compare-prod':
        compare_prod(*args)
    elif mode == 'stage':
        stage(*args)
    elif mode == 'batches':
        require(args[-1] in {'dry-run', 'deploy'}, 'Mode de deploiement inconnu')
        deploy_batches(*args[:-1], dry_run=args[-1] == 'dry-run')
    else:
        raise ValueError('Mode inconnu')

if __name__ == '__main__':
    main()
