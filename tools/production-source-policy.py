"""Select a trusted policy; standard eligibility and historical contracts stay unchanged."""
import importlib.util
from functools import lru_cache
from pathlib import Path

ROOT = Path(__file__).resolve().parent


@lru_cache(maxsize=4)
def load(filename):
    spec = importlib.util.spec_from_file_location('source_'+filename.replace('-', '_'), ROOT/filename)
    module = importlib.util.module_from_spec(spec); spec.loader.exec_module(module)
    return module


def for_request(value):
    if value.get('standardSources', {}).get('schema') == 2:
        source = value['standardSources']
        if 'dijonWinPalmeRelease' in source:
            policy = load('dijon-winpalme-production-policy.py').policy
        elif 'importTimingRelease' in source:
            policy = load('import-timing-production-policy.py').policy
        elif 'directWinPalmeGroupRelease' in source:
            policy = load('direct-winpalme-group-production-policy.py').policy
        elif 'winpalmeMastersRelaysRelease' in source:
            policy = load('winpalme-masters-relays-production-policy.py').policy
        elif 'decisionRecapRelease' in source:
            policy = load('decision-recap-production-policy.py').policy
        elif 'directForfaitsEquipesRelease' in source:
            policy = load('direct-forfaits-equipes-production-policy.py').policy
        elif 'dijonResultsRelease' in source:
            policy = load('dijon-results-production-policy.py').policy
        elif 'homeCdnCacheRelease' in source:
            policy = load('home-cdn-cache-production-policy.py').policy
        elif 'historyIdentityYearRelease' in source:
            policy = load('history-identity-year-production-policy.py')
        elif 'napFusionNativeRelease' in source:
            policy = load('nap-fusions-native-production-policy.py').policy
        elif 'napFusionHistoryRelease' in source:
            policy = load('nap-fusions-history-production-policy.py').policy
        elif 'historyPublicRelease' in source:
            policy = load('history-publication-policy.py')
        elif 'regionalRecordsCareerRelease' in source:
            policy = load('regional-records-career-production-policy.py')
        elif 'officialsTopCityRelease' in source:
            policy = load('officials-top-city-production-policy.py')
        elif 'importSbResultsRelease' in source:
            policy = load('import-sb-production-policy.py')
        elif 'directPublicDisplayRelease' in source:
            policy = load('direct-public-display-production-policy.py')
        else:
            policy = load('standard-source-policy-v2.py')
        policy.approved(value)
        return policy
    if 'a6ReliabilityRelease' in value:
        policy = load('a6-production-reliability.py')
        policy.approved(value)
        return policy
    if 'a4DependenciesRelease' in value:
        policy = load('a4-production-dependencies.py')
        policy.approved(value)
        return policy
    if 'a5RetirementRelease' in value:
        policy = load('a5-legacy-direct-production-policy.py')
        policy.approved(value)
        return policy
    if 'optionalAccessObservationRelease' in value:
        policy = load('optional-access-production-policy.py')
        policy.approved(value)
        return policy
    if 'portalSessionEnforcementRelease' in value:
        policy = load('portal-session-enforcement-production-policy.py')
        policy.approved(value)
        return policy
    if 'portalSessionPrepareRelease' in value:
        policy = load('portal-session-prepare-production-policy.py')
        policy.approved(value)
        return policy
    if 'accessRevocationRelease' in value:
        policy = load('access-revocation-production-policy.py')
        policy.approved(value)
        return policy
    if 'publicAccessRelease' in value:
        policy = load('public-access-production-policy.py')
        policy.approved(value)
        return policy
    if 'publicPrivacyRelease' in value:
        policy = load('public-privacy-production-policy.py')
        policy.approved(value)
        return policy
    if 'clubPaymentPdfRelease' in value:
        policy = load('club-payment-pdf-production-policy.py')
        policy.approved(value)
        return policy
    if 'organizerFeesRelease' in value:
        policy = load('organizer-fees-production-policy.py')
        policy.approved(value)
        return policy
    if 'officialReviewRelease' in value:
        policy = load('official-review-production-policy.py')
        policy.approved(value)
        return policy
    return load('standard-source-policy.py')
