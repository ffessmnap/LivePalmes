"""Closed PROD contract for the existing standalone history callable (no new IAM or data)."""
import hashlib
import io
import json
import os
from importlib.util import module_from_spec, spec_from_file_location
from pathlib import Path
import subprocess
import sys
import tempfile
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

ROOT = Path(__file__).resolve().parents[1]
spec = spec_from_file_location('closed_source_policy', ROOT / 'tools/closed-source-production-policy.py')
shared = module_from_spec(spec)
spec.loader.exec_module(shared)
MARKER = 'napFusionHistoryRelease'
KIND = 'nap-fusion-history-existing-source-v1'
CONTRACT_SHA = '698beb238e289ae69b78522dd065ea235dabad6aaadd2aed71e9c0ed00d25130'
NAME = 'manageNapHistoryIdentity'
TEST_NAMES = ['initializeNapHistoryIdentityTest', NAME]
TARGET = shared.PREFIX + NAME
REACHABLE_CHANGES = sorted(['functions/nap-history-identity-production.js', 'functions/nap-history-identity-publication.js',
                            'functions/nap-history-identity-store.js', 'functions/nap-history-import.js',
                            'functions/nap-history-native-links.js', 'functions/nap-history-view-operation.js'])


class HistoryLinkPolicy(shared.ClosedSourcePolicy):
    PERMISSIONS = [*shared.PERMISSIONS, 'run.services.getIamPolicy']
    TARGET = TARGET

    def approved(self, request):
        names = super().approved(request)
        shared.require(names == [NAME] and self.contract['reachableChanges'] == REACHABLE_CHANGES,
                       'Selection ou fermeture des dependances historiques hors contrat')
        return names

    def paths(self, request, changed, git):
        super().paths(request, changed, git)
        c = self.contract
        for tool in ('tools/prepare-history-identity-production.js', 'tools/prepare-production-functions.js'):
            shared.require(git('rev-parse', c['productionCommit'] + ':' + tool) == git('rev-parse', c['candidate'] + ':' + tool),
                           'Preparateur source autonome modifie')

    def validate_manifest(self, value):
        super().validate_manifest(value)
        c = self.contract
        target, = (r for r in value['origins'] if r['name'] == TARGET)
        shared.require(target['commit'] == c['standaloneOrigin'] and target['before'] == target['legacyBefore'] == c['beforeFingerprint']
                       and target['after'] == target['legacyAfter'] == c['afterFingerprint'], 'Empreintes autonomes hors contrat')
        return value

    def verify_test_sources(self, proof):
        c = self.contract
        rows = proof['state']['functions']
        names = {row['name'].split('/')[-1]: row for row in rows}
        shared.require(proof['candidate'] == c['candidate'] and len(rows) == c['testInventoryCount']
                       and shared.fingerprint_inventory(rows) == c['testOriginsSha256']
                       and all(names[name]['state'] == 'ACTIVE' and names[name]['commit'] == c['candidate']
                               for name in TEST_NAMES),
                       'Les deux sources dediees TEST ne sont pas prouvees au candidat autonome')

    def verify_dedicated_receipt(self, raw, common):
        c = self.contract
        shared.require(hashlib.sha256(raw.replace(b"\r\n", b"\n")).hexdigest() == c['dedicatedTestProofSha256'],
                       'Empreinte de la preuve TEST dediee differente')
        proof = json.loads(raw)
        rows = proof['state']['functions']
        expected = sorted((row for row in common['state']['functions'] if row['name'].split('/')[-1] in TEST_NAMES),
                          key=lambda row: row['name'])
        shared.require(proof['schema'] == 1 and proof['candidate'] == c['candidate'] and len(rows) == len(TEST_NAMES)
                       and sorted(rows, key=lambda row: row['name']) == expected,
                       'Preuve de deploiement TEST dediee differente de la version commune')

    def require_readiness(self, directory, preparation, readiness):
        super().require_readiness(directory, preparation, readiness)
        root = Path(directory)
        request = json.loads((root / 'request.json').read_bytes())
        if not self.enabled(request):
            return
        self.guard(root)
        c = self.contract
        cycle = shared.v2.load('release-cycle.py')
        path = root / (self.marker + '-dedicated-test')
        run = cycle.artifact(c['dedicatedTestRun'], 'test-backend-proof', path, '.github/workflows/livepalmes-test-backend.yml')
        shared.require(run['head_sha'] == c['candidate'] and run['event'] == 'workflow_dispatch',
                       'Run TEST dedie hors candidat integre sur main')
        self.verify_dedicated_receipt((path / 'test-backend-proof.json').read_bytes(), json.loads((root / 'test-proof.json').read_bytes()))

    def guard(self, directory, after=False):
        super().guard(directory, after)
        self.verify_test_sources(json.loads((Path(directory) / 'test-proof.json').read_bytes()))

    def runtime(self, function):
        super().runtime(function)
        service = function['serviceConfig']
        secrets = service.get('secretEnvironmentVariables', [])
        shared.require(not function.get('eventTrigger') and service['environmentVariables'].get('LIVEPALMES_HISTORY_IDENTITY_WRITES') == 'true'
                       and len(secrets) == 1 and secrets[0]['key'] == secrets[0]['secret'] == 'LIVEPALMES_NAP_PASSWORD'
                       and not service.get('secretVolumes'), 'Configuration du callable historique actif incompatible')

    def policy_sha(self, target):
        self.runtime(target)
        value = shared.v2.load('history-identity-production-activation.py').invocation_policy(target)
        return shared.digest({k: v for k, v in value.items() if k != 'etag'})

    def source_archive(self, candidate, sha):
        shared.require(sha == self.contract['candidate'] and
                       subprocess.check_output(['git', 'rev-parse', 'HEAD'], cwd=candidate).decode().strip() == sha and
                       not subprocess.check_output(['git', 'status', '--porcelain'], cwd=candidate), 'Checkout du candidat national modifie')
        with tempfile.TemporaryDirectory() as directory:
            stage = Path(directory) / 'stage'
            subprocess.run(['node', str(ROOT / 'tools/prepare-history-identity-production.js'), str(candidate.resolve()), str(stage), 'false'],
                           cwd=candidate, check=True, env={**os.environ, 'TARGET_FIREBASE_PROJECT': 'livepalmes'})
            shared.require((stage / 'selector.txt').read_text(encoding='utf-8').splitlines() == ['functions:'+NAME], 'Paquet autonome hors export unique')
            source = stage / 'functions'
            shared.require(not (source / 'backend-index.js').exists(), 'Exports communs presents dans le paquet autonome')
            data = io.BytesIO()
            with ZipFile(data, 'w', ZIP_DEFLATED) as archive:
                for path in sorted(source.rglob('*')):
                    shared.require(not path.is_symlink(), 'Lien interdit dans le paquet national')
                    if path.is_file():
                        archive.writestr(ZipInfo(path.relative_to(source).as_posix()), path.read_bytes(), compress_type=ZIP_DEFLATED)
            result = data.getvalue()
        reader = shared.v2.load('preflight-production-release.py').archive_manifest
        shared.require(shared.digest(reader(result)) == self.contract['newArchiveContentSha256'], 'Contenu ZIP autonome nouveau different du contrat')
        return result

    def validate_archive_delta(self, original, candidate):
        reader = shared.v2.load('preflight-production-release.py').archive_manifest
        old, new = reader(original), reader(candidate)
        c = self.contract
        delta = {'added': sorted(new.keys() - old.keys()), 'removed': sorted(old.keys() - new.keys()),
                 'changed': sorted(p for p in old.keys() & new.keys() if old[p] != new[p])}
        shared.require(shared.digest(old) == c['oldArchiveContentSha256'] and shared.digest(new) == c['newArchiveContentSha256']
                       and delta == c['archiveDelta'], 'Archives autonome initiale ou candidate differentes du delta complet autorise')
        # The complete package can contain inert modules for other exports; its
        # reached dependency graph and the package bytes are independently pinned.
        changed = {'functions/'+p for family in delta.values() for p in family}
        shared.require(set(REACHABLE_CHANGES) <= changed, 'Delta de fermeture du callable absent du paquet')

    def delivery_guard(self, plan, backup, target, archive):
        base = Path(backup) / 'sources' / (NAME + '.zip')
        self.validate_archive_delta(base.read_bytes(), archive)
        plan = Path(plan)
        self.verify_dedicated_receipt((plan / (self.marker + '-dedicated-test') / 'test-backend-proof.json').read_bytes(),
                                      json.loads((plan / 'test-proof.json').read_bytes()))
        preparation, readiness = os.environ['PREPARATION_RUN'], os.environ['READINESS_RUN']
        c = self.contract
        # The workflow has already authenticated both official readiness artefacts
        # before loading publication credentials. Recheck the retained witness.
        for kind in ("backend", "hosting"):
            row = json.loads((Path(plan) / (self.marker + "-readiness-" + kind) / ("prerequisites-" + kind + ".json")).read_bytes())
            shared.require(row.get("schema") == 1 and row.get("kind") == kind and row.get("candidate") == c["candidate"]
                           and row.get("planRun") == int(preparation) and int(readiness) > 0 and row.get("ready") is True
                           and row.get("readOnly") is True and row.get("missingPermissions") == [], "Temoin readiness autonome incompatible")
            if kind == "backend":
                shared.require(row.get("standardSources", {}).get("manifestSha256") == self.digest(self.manifest(plan)), "Manifeste readiness autonome different")
                expected = row["historyIdentityInvocationSha256"]
        shared.require(expected == self.policy_sha(target), 'Droit invocation different de la preuve fraiche')
        return expected

    def state_dispatch(self, args):
        if args[0] not in {'check', 'validate-rollback', 'rollback'}:
            return super().state_dispatch(args)
        state = shared.v2.load('production-release-state.py')
        before = self.policy_sha(state.request(state.API + TARGET))
        result = super().state_dispatch(args)
        shared.require(self.policy_sha(state.request(state.API + TARGET)) == before, 'Droit invocation modifie pendant la verification ou le retour')
        return result


policy = HistoryLinkPolicy(ROOT / '.github/releases/evidence/20261231-nap-fusions-history-production-contract.json',
                           CONTRACT_SHA, MARKER, KIND, 'Protection des publications du palmares')

if __name__ == '__main__':
    shared.require(len(sys.argv) == 5 and sys.argv[1] == 'readiness', 'Commande inconnue')
    policy.require_readiness(*sys.argv[2:])
