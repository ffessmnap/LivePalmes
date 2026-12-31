"""Closed PROD contract for the native merger/deletion protection and approved competition UI."""
from importlib.util import module_from_spec, spec_from_file_location
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[1]
spec = spec_from_file_location('closed_source_policy', ROOT / 'tools/closed-source-production-policy.py')
shared = module_from_spec(spec)
spec.loader.exec_module(shared)

MARKER = 'napFusionNativeRelease'
KIND = 'nap-fusion-native-existing-sources-v1'

CONTRACT_SHA = '82886b84b80cc1dcf699785e510c96607be400a712c231bbc11371c8f0281846'
NAMES = ['deleteEngagementNationalClubSwimmer', 'getEngagementCompetitionStatistics',
         'mergeEngagementNationalClubSwimmer', 'previewEngagementClubSwimmerRecovery',
         'recoverEngagementClubSwimmer', 'updateEngagementNationalSwimmerIdentity']


class NativeLinkPolicy(shared.ClosedSourcePolicy):
    def approved(self, request):
        names = super().approved(request)
        shared.require(names == NAMES, 'Selection native et competition hors contrat')
        shared.v2.approval(self.contract['nativeApproval'])
        return names


policy = NativeLinkPolicy(ROOT / '.github/releases/evidence/20261231-nap-fusions-native-production-contract.json',
                          CONTRACT_SHA, MARKER, KIND, 'Protection native du palmares et fiche competition')

if __name__ == '__main__':
    shared.require(len(sys.argv) == 5 and sys.argv[1] == 'readiness', 'Commande inconnue')
    policy.require_readiness(*sys.argv[2:])
