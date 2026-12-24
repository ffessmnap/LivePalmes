"""Closed PROD contract for the validated public home cache source."""
from importlib.util import module_from_spec, spec_from_file_location
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[1]
spec = spec_from_file_location('closed_source_policy', ROOT / 'tools/closed-source-production-policy.py')
shared = module_from_spec(spec)
spec.loader.exec_module(shared)

MARKER = 'homeCdnCacheRelease'
KIND = 'home-cdn-cache-existing-source-v1'
CONTRACT_SHA = '223812dfbce3cb6255bf863da2fcf41455f7f3b1c386e7357519afcbbcff67cd'
INDEX = 'functions/index.js'


class HomeCachePolicy(shared.ClosedSourcePolicy):
    def check_source_paths(self, baseline, candidate, paths, git):
        c = self.contract
        shared.require(git('rev-parse', baseline + ':' + INDEX) == c['indexBefore']
                       and git('rev-parse', candidate + ':' + INDEX) == c['indexAfter'],
                       'Routage accueil hors contrat')
        for name in shared.v2.legacy.PROTECTED:
            if name != INDEX:
                shared.require(git('rev-parse', baseline + ':' + name) == git('rev-parse', candidate + ':' + name),
                               'Configuration hors contrat accueil : ' + name)
        shared.v2.source_paths(candidate, candidate, paths, git)

    def freeze(self, request, baseline, functions, selected, precise, conservative, git, changed):
        self.paths(request, changed, git)
        value = shared.v2.freeze_selected(request, baseline, functions, selected, precise,
                                          conservative, git, changed, self.approved(request), self.kind)
        value['staticPaths'] = sorted(set(value['staticPaths']) | {'index.html'})
        return self.validate_manifest(value)

    def validate_manifest(self, value):
        super().validate_manifest(value)
        shared.require(value['staticPaths'] == self.contract['staticPaths'], 'Contrôles accueil hors contrat')
        return value


policy = HomeCachePolicy(
    ROOT / '.github/releases/evidence/20261224-home-cdn-cache-production-contract.json',
    CONTRACT_SHA, MARKER, KIND, 'Cache CDN de l’accueil',
)

if __name__ == '__main__':
    shared.require(len(sys.argv) == 5 and sys.argv[1] == 'readiness', 'Commande inconnue')
    policy.require_readiness(*sys.argv[2:])
