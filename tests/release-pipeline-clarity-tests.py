"""Presentation-only SQL scope, actionable read-only discovery and no accidental TEST dispatch."""
import importlib.util
import json
import os
from pathlib import Path
import tempfile
import unittest
from types import SimpleNamespace
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
def load(name, file):
    spec = importlib.util.spec_from_file_location(name, ROOT/'tools'/file)
    value = importlib.util.module_from_spec(spec); spec.loader.exec_module(value); return value
scope = load('clarity_scope','test-verification-evidence.py')
auto = load('clarity_auto','automatic-test-publication.py')
readiness = load('clarity_readiness','check-release-prerequisites.py')
proofs = load('clarity_proofs','ci-suite-evidence.py')
timing = load('clarity_timing','ci-runtime.py')


class ClarityTests(unittest.TestCase):
    def test_only_proven_presentation_paths_omit_sql_and_never_fake_a_proof(self):
        for paths in [['portail.css'], ['assets/direct/direct.css','docs/a.md'], ['css/a.css','assets/a.png']]:
            self.assertFalse(scope.mysql_required(paths), paths)
        for paths in [[], ['index.html'], ['app.js'], ['functions/x.css'], ['unknown/x.css'],
                      ['tools/x.py'], ['tests/a.js'], ['css/a.css','functions/index.js'], ['firebase.json']]:
            self.assertTrue(scope.mysql_required(paths), paths)
        with tempfile.TemporaryDirectory() as directory, patch.dict(os.environ, {'MYSQL_REQUIRED':'false'}), patch.object(proofs,'proof') as create:
            proofs.record(['mysql'],directory); create.assert_not_called()
            self.assertFalse((Path(directory)/'mysql.json').exists())

    def run_info(self):
        return {'event':'push','head_branch':'main','head_repository':{'full_name':'owner/repo'},
                'path':'.github/workflows/livepalmes-verification-preview.yml',
                'status':'completed','conclusion':'success','run_attempt':1,'head_sha':'c'*40}

    def test_tooling_only_commit_never_queries_firebase_or_dispatches_test(self):
        def git(*args): return 'c'*40 if args[0]=='rev-parse' else 'tools/runner.js\ndocs/releases/PROCEDURE.md\n'
        with patch.object(auto.cycle,'gh',return_value={'object':{'sha':'c'*40}}), patch.object(auto.cycle,'git',side_effect=git), patch.object(auto.cycle,'latest_run') as previous:
            result,reason=auto.inputs_for(self.run_info(),'owner/repo','unused')
            self.assertIsNone(result); self.assertIn('aucun deploiement',reason); previous.assert_not_called()

    def test_versioned_rule_snapshots_are_metadata_but_actual_rules_stay_sensitive(self):
        app,backend=auto.cycle.classify(['.github/releases/evidence/20261113-observed-before.rules','portail.css'])
        self.assertEqual(app,['portail.css']); self.assertFalse(backend)
        for p in ['firestore.rules','storage.rules','firebase.json','.github/other.rules',
                  '.github/releases/evidence/unknown.rules','.github/releases/evidence/20261113-../firestore.rules']:
            with self.subTest(path=p), self.assertRaises(ValueError): auto.cycle.classify([p])

    def test_sensitive_delta_is_manual_but_api_or_proof_failure_remains_failure(self):
        def git(*args):
            if args[0]=='rev-parse': return 'c'*40
            return 'portail.css\n' if args[-2]=='c'*40+'^' else 'firestore.rules\n'
        with tempfile.TemporaryDirectory() as directory, patch.object(auto.cycle,'gh',return_value={'object':{'sha':'c'*40}}), patch.object(auto.cycle,'git',side_effect=git), patch.object(auto.cycle,'latest_run',return_value=12), patch.object(auto.cycle,'artifact',return_value={'head_sha':'b'*40}), patch.object(auto.cycle,'read',return_value={'candidate':'b'*40}), patch.object(auto.subprocess,'run'):
            result,reason=auto.inputs_for(self.run_info(),'owner/repo',directory)
            self.assertIsNone(result); self.assertIn('Parcours manuel requis',reason)
            with patch.object(auto.cycle,'artifact',side_effect=ValueError('preuve expiree')), self.assertRaises(ValueError):
                auto.inputs_for(self.run_info(),'owner/repo',directory)

    def test_unattested_or_unrelated_test_baseline_stops_before_production_reads(self):
        def git(*args):
            if args[0]=='rev-parse':return 'c'*40
            if args[0]=='merge-base':raise ValueError('Historical baseline refused')
            return 'portail.css\n'
        with tempfile.TemporaryDirectory() as directory, patch.object(auto.cycle,'gh',return_value={'object':{'sha':'c'*40}}), patch.object(auto.cycle,'git',side_effect=git), patch.object(auto.cycle,'latest_run',return_value=12), patch.object(auto.cycle,'artifact',return_value={'head_sha':'b'*40}), patch.object(auto.cycle,'read',return_value={'candidate':'b'*40}), patch.object(auto.cycle,'production_evidence') as production:
            with self.assertRaisesRegex(ValueError,'baseline refused'):auto.inputs_for(self.run_info(),'owner/repo',directory)
            production.assert_not_called()

    def test_discovery_exposes_identity_and_available_state_without_plan_or_secret(self):
        credential={'type':'service_account','project_id':'livepalmes','client_email':'existing@livepalmes.iam.gserviceaccount.com','private_key':'NEVER_EXPORT'}
        permissions=['firebasehosting.sites.get','firebasehosting.sites.update']
        rules=SimpleNamespace(PERMISSIONS=['firebaserules.releases.get','firebaserules.rulesets.get','firebaserules.releases.update','firebaserules.rulesets.create'])
        verification=SimpleNamespace(reusable=lambda *args:True)
        for allowed in [permissions,permissions+rules.PERMISSIONS]:
            rules.snapshot=lambda token:({'sha256':'observed'},'actual source')
            rules.digest=lambda source:'observed'
            with tempfile.TemporaryDirectory() as directory, patch.dict(os.environ,{'PRODUCTION_DISCOVERY_JSON':json.dumps({'candidate':'a'*40,'services':['hosting','rules']}),'GITHUB_SHA':'b'*40,'GITHUB_RUN_ID':'71','GOOGLE_APPLICATION_CREDENTIALS':'unused'}), patch.object(readiness,'identity_context'), patch.object(readiness.cycle,'git'), patch.object(readiness.cycle,'read',return_value=credential), patch.object(readiness,'load',side_effect=lambda name,file:verification if 'evidence' in file else rules), patch.object(readiness,'read',return_value={'permissions':allowed}), patch.object(readiness.cycle,'api',return_value={'releases':[{'name':'release','version':{'name':'version'}}]}), patch.object(readiness.subprocess,'check_output',return_value='SECRET_TOKEN'), patch.object(readiness.cycle,'artifact') as plan:
                readiness.discover(directory,'hosting')
                report=json.loads((Path(directory)/'production-discovery-hosting.json').read_text())
                self.assertFalse(report['publicationAllowed']); self.assertTrue(report['readOnly']); self.assertEqual(report['iamWrites'],0)
                self.assertEqual(report['identity']['client_email'],credential['client_email']); self.assertIn('hosting',report)
                self.assertEqual(report['discoveryComplete'],allowed!=permissions)
                self.assertEqual('rules' in report,allowed!=permissions)
                self.assertNotIn('NEVER_EXPORT',json.dumps(report)); self.assertNotIn('SECRET_TOKEN',json.dumps(report)); plan.assert_not_called()
                self.assertFalse((Path(directory)/'prerequisites-hosting.json').exists())

    def test_discovery_unknown_service_fails_before_cloud(self):
        with patch.dict(os.environ,{'PRODUCTION_DISCOVERY_JSON':json.dumps({'candidate':'a'*40,'services':['iam-write']})}), patch.object(readiness,'identity_context'), patch.object(readiness,'read') as cloud, self.assertRaises(ValueError):
            readiness.discover('unused','hosting')
        cloud.assert_not_called()

    def test_history_identity_activation_changes_only_one_flag_and_revision(self):
        activation = load('history_identity_activation', 'history-identity-production-activation.py')
        env = {activation.FLAG: 'false', 'GCLOUD_PROJECT': 'livepalmes'}
        current = {'serviceConfig': {'environmentVariables': env, 'serviceAccountEmail': 'existing'}}
        self.assertEqual(activation.patch_body(current), {
            'name': activation.TARGET,
            'serviceConfig': {'environmentVariables': {**env, activation.FLAG: 'true'}}
        })
        self.assertEqual(env[activation.FLAG], 'false')
        with self.assertRaises(ValueError):
            activation.patch_body({'serviceConfig': {'environmentVariables': {activation.FLAG: 'true'}}})

        row = {'name': activation.TARGET, 'revision': 'one', 'updateTime': 'earlier',
               'state': 'ACTIVE', 'commit': 'a' * 40}
        others = [{'name': f'{activation.install.PREFIX}fixture{n}', 'revision': 'retained'} for n in range(119)]
        new = {**row, 'revision': 'two', 'updateTime': 'later'}
        self.assertEqual(activation.validate_after([row, *others], [*reversed(others), new]), new)
        for invalid in ({**new, 'commit': 'b' * 40}, {**new, 'state': 'FAILED'}, row):
            with self.assertRaises(ValueError):
                activation.validate_after([row, *others], [invalid, *others])
        with self.assertRaises(ValueError):
            activation.validate_after([row, *others], [new, {**others[0], 'revision': 'changed'}, *others[1:]])

        workflow = (ROOT / activation.install.PRODUCTION).read_text(encoding='utf-8')
        release, dedicated = workflow.split('  history_identity_preflight:', 1)
        self.assertEqual(release.count("&& inputs.history_identity_activation_test == '0' &&"), 6)
        self.assertIn("environment: production", dedicated)
        self.assertIn("test \"$CONTROLLER_CI\" = true", dedicated)
        self.assertLess(dedicated.index("open-v2"), dedicated.index(".py activate"))
        self.assertIn("production-history-identity-activation", dedicated)

    def test_history_identity_activation_rejects_an_unreviewed_previous_run(self):
        activation = load('identity_activation_stop', 'history-identity-production-activation.py')
        cycle = SimpleNamespace(latest_run_info=lambda *args, **kwargs: {'id': 42})
        with self.assertRaises(ValueError):
            activation.require_previous_install(cycle, 43)

    def test_history_identity_observation_uses_original_backup_without_a_writer(self):
        activation = load('identity_observe', 'history-identity-production-activation.py')
        self.assertEqual(activation.different_fields({'serviceConfig': {'flag': 'true', 'keys': ['same']}},
                         {'serviceConfig': {'flag': 'true', 'keys': ['new']}}), ['serviceConfig.keys'])
        workflow = (ROOT / activation.install.PRODUCTION).read_text(encoding='utf-8')
        release, observed = workflow.split('\n  history_identity_observation:', 1)
        self.assertEqual(release.count('&& !inputs.history_identity_observation'), 8)
        self.assertIn("RESUME: '46686698255'", observed)
        self.assertLess(observed.index('validate-source'), observed.index('open-v2'))
        self.assertIn('production-history-identity-observation', observed)
        self.assertNotIn('.py activate ', observed)
        self.assertNotIn('firebase deploy', observed)

    def test_history_identity_year_is_closed_and_checks_all_archive_paths(self):
        from io import BytesIO
        from zipfile import ZipFile

        policy = load('history_identity_year', 'history-identity-year-production-policy.py')
        request = {'schema': 1, **policy.SCOPE, 'freezeTestCandidate': True,
                   'standardSources': {'schema': 2, policy.MARKER: True, 'functions': [policy.NAME],
                                       'productionRun': policy.PRODUCTION_RUN, 'approval': policy.APPROVAL}}
        self.assertEqual(policy.approved(request), [policy.NAME])
        with self.assertRaises(ValueError):
            policy.approved({**request, 'testRun': policy.TEST_RUN + 1})
        with self.assertRaises(ValueError):
            policy.approved({**request, 'standardSources': {**request['standardSources'],
                                                            'functions': [policy.NAME, 'other']}})

        row = {'name': policy.TARGET.replace("/livepalmes/", "/livepalmes-test/"), 'commit': policy.CANDIDATE,
               'revision': policy.TEST_REVISION, 'state': 'ACTIVE'}
        proof = {'candidate': policy.CANDIDATE, 'state': {'functions': [row]}}
        policy.verify_test_sources(proof)
        with self.assertRaises(ValueError):
            policy.verify_test_sources({**proof, 'state': {'functions': [{**row, 'revision': 'otra'}]}})

        def archive(files):
            out = BytesIO()
            with ZipFile(out, 'w') as stream:
                for name, content in files.items():
                    stream.writestr(name, content)
            return out.getvalue()

        initial = {'index.js': b'standalone', '.env.livepalmes': b'flag=false'}
        original = archive({**initial, **dict.fromkeys(policy.MODULES, b'before')})
        current = {**initial, **dict.fromkeys(policy.MODULES, b'after')}
        policy.validate_archive_delta(original, archive(current))
        with self.assertRaises(ValueError):
            policy.validate_archive_delta(original, archive({**current, 'index.js': b'common'}))
        with self.assertRaises(ValueError):
            policy.validate_archive_delta(original, archive({**current, 'initializer.js': b'extra'}))

    def test_dijon_winpalme_contract_keeps_scope_and_runtime_closed(self):
        adapter = load('dijon_prod_test', 'dijon-winpalme-production-policy.py')
        policy = adapter.policy
        c = policy.contract
        request = {'schema': 1, 'candidate': c['candidate'], 'productionCommit': c['productionCommit'],
                   'productionHosting': c['productionHosting'], 'testRun': c['testRun'],
                   'freezeTestCandidate': True, 'standardSources': {'schema': 2, adapter.MARKER: adapter.CONTRACT_SHA,
                   'functions': c['allowedFunctions'], 'productionRun': c['productionRun'], 'approval': c['approval']}}
        self.assertEqual(len(policy.approved(request)), 10)
        ordinary = load('dijon_ordinary', 'standard-source-policy-v2.py')
        self.assertEqual(set(c['allowedFunctions']) - ordinary.eligible(), {
            'closeDueEngagementCompetitions', 'manageLivePalmesDirect', 'notifyEngagementCompetitionDocuments',
            'processNapCompetitionNotifications', 'processNapNotificationTask'
        })
        for incompatible in (
            {**request, 'testRun': c['testRun'] + 1},
            {**request, 'standardSources': {**request['standardSources'], 'functions': c['allowedFunctions'][1:]}},
            {**request, 'standardSources': {**request['standardSources'], adapter.MARKER: '0' * 64}},
        ):
            with self.assertRaises(ValueError):
                policy.approved(incompatible)
        with self.assertRaises(ValueError):
            policy.restore_witness(None, None)

        name = 'processNapNotificationTask'
        current = {'name': adapter.PREFIX + name, 'state': 'ACTIVE', 'environment': 'GEN_2', 'updateTime': 'earlier',
                   'buildConfig': {'runtime': 'nodejs22', 'entryPoint': name},
                   'serviceConfig': {'revision': 'one', 'environmentVariables': {'SETTING': 'same'}},
                   'labels': {'livepalmes-commit': c['productionCommit'], 'other': 'retained'}}
        following = {**current, 'updateTime': 'later',
                     'serviceConfig': {**current['serviceConfig'], 'revision': 'two'},
                     'labels': {**current['labels'], 'livepalmes-commit': c['candidate']}}
        policy.assert_selected(current, following, c['candidate'])
        following['serviceConfig']['environmentVariables'] = {'SETTING': 'changed'}
        with self.assertRaises(ValueError):
            policy.assert_selected(current, following, c['candidate'])

    def test_import_timing_accepts_only_the_validated_portal_and_existing_sources(self):
        adapter = load('timing_prod_test', 'import-timing-production-policy.py')
        c = adapter.policy.contract
        request = {'schema': 1, 'candidate': c['candidate'], 'productionCommit': c['productionCommit'],
                   'productionHosting': c['productionHosting'], 'testRun': c['testRun'],
                   'freezeTestCandidate': True, 'standardSources': {'schema': 2, adapter.MARKER: adapter.CONTRACT_SHA,
                   'functions': c['allowedFunctions'], 'productionRun': c['productionRun'], 'approval': c['approval']}}
        router = load('timing_router', 'production-source-policy.py')
        self.assertEqual(router.for_request(request).approved(request), [
            'createCompetitionImport', 'deleteCompetitionImport', 'previewCompetitionImport',
            'savePerformanceCorrection', 'updateCompetitionImportRecordAlertDecision',
        ])
        self.assertEqual(c['inventoryCount'], 120)
        ordinary = load('timing_ordinary', 'standard-source-policy-v2.py')
        self.assertEqual(set(c['allowedFunctions']) - ordinary.eligible(), {
            'createCompetitionImport', 'deleteCompetitionImport', 'savePerformanceCorrection',
        })
        for altered in (
            {**request, 'candidate': '0' * 40},
            {**request, 'standardSources': {**request['standardSources'], 'productionRun': c['productionRun'] - 1}},
            {**request, 'standardSources': {**request['standardSources'], 'functions': c['allowedFunctions'][1:]}},
            {**request, 'standardSources': {**request['standardSources'], 'configurationChanges': True}},
        ):
            with self.assertRaises(ValueError):
                router.for_request(altered)
        with self.assertRaises(ValueError):
            adapter.policy.restore_witness(None, None)

    def test_direct_winpalme_group_pins_the_candidate_and_complete_protected_selection(self):
        adapter = load('direct_winpalme_group_prod', 'direct-winpalme-group-production-policy.py')
        c = adapter.policy.contract
        request = {'schema': 1, 'candidate': c['candidate'], 'productionCommit': c['productionCommit'],
                   'productionHosting': c['productionHosting'], 'testRun': c['testRun'],
                   'freezeTestCandidate': True, 'standardSources': {'schema': 2, adapter.MARKER: adapter.CONTRACT_SHA,
                   'functions': c['allowedFunctions'], 'productionRun': c['productionRun'], 'approval': c['approval']}}
        router = load('direct_winpalme_group_router', 'production-source-policy.py')
        self.assertEqual(router.for_request(request).approved(request), c['allowedFunctions'])
        self.assertEqual(len(c['allowedFunctions']), 10)
        ordinary = load('direct_winpalme_group_ordinary', 'standard-source-policy-v2.py')
        self.assertEqual(set(c['allowedFunctions']) - ordinary.eligible(), {
            'closeDueEngagementCompetitions', 'manageLivePalmesDirect', 'notifyEngagementCompetitionDocuments',
            'processNapCompetitionNotifications', 'processNapNotificationTask',
        })
        for altered in (
            {**request, 'testRun': c['testRun'] + 1},
            {**request, 'candidate': '0' * 40},
            {**request, 'standardSources': {**request['standardSources'], 'functions': c['allowedFunctions'][1:]}},
            {**request, 'standardSources': {**request['standardSources'], 'functions': c['allowedFunctions'] + ['other']}},
        ):
            with self.assertRaises(ValueError):
                router.for_request(altered)
        with self.assertRaises(ValueError):
            adapter.policy.restore_witness(None, None)

    def test_winpalme_masters_production_is_closed_to_approved_relay_sources(self):
        adapter = load('masters_relays_prod', 'winpalme-masters-relays-production-policy.py')
        contract = adapter.policy.contract
        request = {
            'schema': 1, 'candidate': contract['candidate'], 'productionCommit': contract['productionCommit'],
            'productionHosting': contract['productionHosting'], 'testRun': contract['testRun'],
            'freezeTestCandidate': True,
            'standardSources': {
                'schema': 2, adapter.MARKER: adapter.CONTRACT_SHA, 'functions': contract['allowedFunctions'],
                'productionRun': contract['productionRun'], 'approval': contract['approval'],
            },
        }
        router = load('masters_relays_router', 'production-source-policy.py')
        self.assertEqual(router.for_request(request).approved(request), contract['allowedFunctions'])
        self.assertEqual(len(contract['allowedFunctions']), 8)
        ordinary = load('masters_relays_ordinary', 'standard-source-policy-v2.py')
        self.assertEqual(set(contract['allowedFunctions']) - ordinary.eligible(), {
            'closeDueEngagementCompetitions', 'notifyEngagementCompetitionDocuments',
            'processNapCompetitionNotifications', 'processNapNotificationTask',
        })
        source = request['standardSources']
        for altered in (
            {**request, 'candidate': '0' * 40},
            {**request, 'testRun': contract['testRun'] + 1},
            {**request, 'standardSources': {**source, 'functions': contract['allowedFunctions'][1:]}},
            {**request, 'standardSources': {**source, 'functions': contract['allowedFunctions'] + ['other']}},
            {**request, 'standardSources': {**source, 'configurationChanges': True}},
            {**request, 'standardSources': {**source, 'winpalmeMastersRelays': adapter.CONTRACT_SHA}},
        ):
            with self.assertRaises(ValueError):
                router.for_request(altered)
        with self.assertRaises(ValueError):
            adapter.policy.restore_witness(None, None)

    def test_direct_forfaits_equipes_release_is_closed_to_the_two_existing_sources(self):
        adapter = load('direct_forfaits_equipes_prod', 'direct-forfaits-equipes-production-policy.py')
        policy = adapter.policy
        contract = policy.contract
        request = {
            'schema': 1, 'candidate': contract['candidate'], 'productionCommit': contract['productionCommit'],
            'productionHosting': contract['productionHosting'], 'testRun': contract['testRun'],
            'freezeTestCandidate': True,
            'standardSources': {'schema': 2, adapter.MARKER: adapter.CONTRACT_SHA,
                                'functions': contract['allowedFunctions'], 'productionRun': contract['productionRun'],
                                'approval': contract['approval']},
        }
        router = load('direct_forfaits_equipes_router', 'production-source-policy.py')
        self.assertEqual(router.for_request(request).approved(request), ['manageLivePalmesDirect', 'readNapPublicSwimmer'])
        self.assertEqual(contract['inventoryCount'], 120)
        self.assertEqual(contract['updateMask'], ['build_config.source', 'labels'])
        self.assertFalse(policy.binding_changes)
        self.assertNotIn('manageLivePalmesDirect', adapter.shared.v2.eligible())
        for altered in (
            {**request, 'candidate': '0' * 40},
            {**request, 'testRun': contract['testRun'] + 1},
            {**request, 'standardSources': {**request['standardSources'], 'functions': ['readNapPublicSwimmer']}},
            {**request, 'standardSources': {**request['standardSources'], 'configurationChanges': True}},
        ):
            with self.assertRaises(ValueError):
                router.for_request(altered)
        with self.assertRaises(ValueError):
            policy.restore_witness(None, None)

    def test_dijon_results_release_keeps_the_six_sources_and_the_pinned_mask(self):
        adapter = load('dijon_results_prod', 'dijon-results-production-policy.py')
        policy, router = adapter.policy, load('dijon_results_router', 'production-source-policy.py')
        contract = policy.contract
        selected = ['createCompetitionImport', 'deleteCompetitionImport', 'previewCompetitionImport',
                    'readNapPublicSwimmer', 'savePerformanceCorrection', 'updateCompetitionImportRecordAlertDecision']
        source = {'schema': 2, adapter.MARKER: adapter.CONTRACT_SHA, 'functions': selected,
                  'productionRun': contract['productionRun'], 'approval': contract['approval']}
        request = {'schema': 1, 'candidate': contract['candidate'], 'productionCommit': contract['productionCommit'],
                   'productionHosting': contract['productionHosting'], 'testRun': contract['testRun'],
                   'freezeTestCandidate': True, 'standardSources': source}

        self.assertEqual(router.for_request(request).approved(request), selected)
        self.assertEqual(contract['inventoryCount'], 120)
        self.assertEqual(policy.update_mask, ('build_config.source', 'labels'))
        self.assertFalse(policy.binding_changes)
        self.assertTrue({'createCompetitionImport', 'deleteCompetitionImport', 'savePerformanceCorrection'}
                        .isdisjoint(adapter.shared.v2.eligible()))
        for altered in (
            {**request, 'candidate': '0' * 40},
            {**request, 'testRun': contract['testRun'] + 1},
            {**request, 'standardSources': {**source, 'functions': selected[1:]}},
            {**request, 'standardSources': {**source, 'bindingChanges': True}},
        ):
            with self.assertRaises(ValueError):
                router.for_request(altered)
        with self.assertRaises(ValueError):
            policy.restore_witness(None, None)

    def test_home_cdn_cache_release_is_closed_to_one_reader_and_exact_routing(self):
        adapter = load('home_cdn_cache_prod', 'home-cdn-cache-production-policy.py')
        policy, router = adapter.policy, load('home_cdn_cache_router', 'production-source-policy.py')
        contract = policy.contract
        source = {'schema': 2, adapter.MARKER: adapter.CONTRACT_SHA,
                  'functions': ['readNapPublicSwimmer'],'productionRun': contract['productionRun'],
                  'approval': contract['approval']}
        request = {'schema': 1, 'candidate': contract['candidate'], 'productionCommit': contract['productionCommit'],
                   'productionHosting': contract['productionHosting'], 'testRun': contract['testRun'],
                   'freezeTestCandidate': True, 'standardSources': source}
        self.assertEqual(router.for_request(request).approved(request), ['readNapPublicSwimmer'])
        self.assertEqual(contract['inventoryCount'], 120)
        self.assertEqual(contract['sharedCacheMaximumSeconds'], 60)
        self.assertIn('index.html', contract['staticPaths'])
        self.assertFalse(policy.binding_changes)
        for altered in (
            {**request, 'candidate': '0' * 40},
            {**request, 'testRun': contract['testRun'] + 1},
            {**request, 'standardSources': {**source, 'functions': []}},
            {**request, 'standardSources': {**source, 'configurationChanges': True}},
        ):
            with self.assertRaises(ValueError):
                router.for_request(altered)
        with self.assertRaises(ValueError):
            policy.restore_witness(None, None)

    def test_forbach_reuses_only_the_official_plan_and_retains_hosting(self):
        forbach = load('forbach_qualification', 'forbach-qualification-production.py')
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            manifest = {'selected': [forbach.FUNCTION]}
            reports = {
                kind: {'schema': 1, 'kind': kind, 'planRun': int(forbach.PREPARATION),
                       'candidate': forbach.CANDIDATE, 'ready': True, 'readOnly': True, 'missingPermissions': []}
                for kind in ('backend', 'hosting')
            }
            reports['backend']['standardSources'] = {
                'manifestSha256': forbach.MANIFEST_SHA256, 'existingSources': [forbach.FUNCTION],
                'retainedFunctions': 119, 'configurationChanges': False, 'bindingChanges': False,
            }
            for kind, report in reports.items():
                dest = root / ('forbach-readiness-' + kind)
                dest.mkdir()
                auto.cycle.write(dest / f'prerequisites-{kind}.json', report)
            auto.cycle.write(root / 'selection.json', [forbach.FUNCTION])
            policy = SimpleNamespace(manifest=lambda *args: manifest, digest=lambda _: forbach.MANIFEST_SHA256)
            with patch.object(auto.cycle, 'artifact') as get_artifact, patch.object(auto.cycle, 'source_policy', return_value=policy):
                forbach.validate_plan(root, {}, forbach.PREPARATION, '0', forbach.READINESS, auto.cycle)
                self.assertEqual(get_artifact.call_count, 2)
                for preparation, resume, readiness in (('0', '0', forbach.READINESS),
                                                       (forbach.PREPARATION, '1', forbach.READINESS),
                                                       (forbach.PREPARATION, '0', '0')):
                    with self.assertRaises(ValueError):
                        forbach.validate_plan(root, {}, preparation, resume, readiness, auto.cycle)
                auto.cycle.write(root / 'selection.json', [forbach.FUNCTION, 'readNapPublicSwimmer'])
                with self.assertRaises(ValueError):
                    forbach.validate_plan(root, {}, forbach.PREPARATION, '0', forbach.READINESS, auto.cycle)

        identity = {'name': 'sites/livepalmes/releases/1', 'version': 'sites/livepalmes/versions/site'}
        forbach.assert_hosting_preserved({**identity, 'message': 'Publication du site précédente'}, identity)
        with self.assertRaises(ValueError):
            forbach.assert_hosting_preserved(identity, {**identity, 'name': 'sites/livepalmes/releases/2'})

    def test_forbach_closure_only_accepts_the_known_summary_failure(self):
        forbach = load('forbach_qualification_closure', 'forbach-qualification-production.py')
        run = {'id': forbach.ORIGIN, 'head_sha': forbach.ORIGIN_HEAD, 'head_branch': 'main',
               'path': forbach.RELEASE_WORKFLOW, 'run_attempt': 1, 'status': 'completed', 'conclusion': 'failure'}
        job = {'id': forbach.ORIGIN_JOB, 'conclusion': 'failure',
               'steps': [{'name': 'Conclure', 'conclusion': 'failure'}]}
        forbach.verify_failed_conclusion(run, job, auto.cycle.require)
        with self.assertRaises(ValueError):
            forbach.verify_failed_conclusion({**run, 'run_attempt': 2}, job, auto.cycle.require)
        with self.assertRaises(ValueError):
            forbach.verify_failed_conclusion(run, {**job, 'steps': job['steps'] + [
                {'name': 'Confirmer la conservation de la version Hosting pour Forbach', 'conclusion': 'failure'}]},
                auto.cycle.require)

    def test_decision_recap_release_limits_the_binding_delta_and_its_inverse(self):
        adapter = load('decision_recap_prod', 'decision-recap-production-policy.py')
        policy, prefix = adapter.policy, adapter.shared.PREFIX
        contract = policy.contract
        request = {
            'schema': 1, 'candidate': contract['candidate'], 'productionCommit': contract['productionCommit'],
            'productionHosting': contract['productionHosting'], 'testRun': contract['testRun'],
            'freezeTestCandidate': True,
            'standardSources': {'schema': 2, adapter.MARKER: adapter.CONTRACT_SHA,
                                'functions': contract['allowedFunctions'], 'productionRun': contract['productionRun'],
                                'approval': contract['approval']},
        }
        router = load('decision_recap_router', 'production-source-policy.py')
        self.assertEqual(router.for_request(request).approved(request), contract['allowedFunctions'])
        self.assertEqual(len(contract['allowedFunctions']), 16)
        with self.assertRaises(ValueError):
            router.for_request({**request, 'testRun': contract['testRun'] + 1})
        with self.assertRaises(ValueError):
            policy.restore_witness(None, None)

        def registry_git(*args):
            reference = args[-1]
            if reference == contract['candidate'] + ':' + adapter.TEST_REGISTRY:
                return adapter.TEST_REGISTRY_TRANSITION[1]
            if reference == contract['productionCommit'] + ':' + adapter.TEST_REGISTRY:
                return adapter.TEST_REGISTRY_TRANSITION[0]
            return 'unchanged'

        policy.check_source_paths(contract['productionCommit'], contract['candidate'], ['functions/index.js'], registry_git)
        with self.assertRaises(ValueError):
            policy.check_source_paths(contract['productionCommit'], contract['candidate'],
                                      ['functions/index.js'], lambda *args: 'unreviewed')

        def binding(key, version):
            return {'key': key, 'secret': key, 'version': version, 'projectId': 'livepalmes'}

        def function(name, bindings):
            return {'name': prefix + name, 'state': 'ACTIVE', 'environment': 'GEN_2', 'updateTime': 'before',
                    'labels': {'livepalmes-commit': 'a' * 40, 'keep': 'label'},
                    'buildConfig': {'runtime': 'nodejs22', 'entryPoint': name},
                    'serviceConfig': {'serviceAccountEmail': 'runtime@example.test', 'revision': 'before',
                                      'secretEnvironmentVariables': bindings, 'timeoutSeconds': 120}}

        target, donor = prefix + adapter.TARGET, prefix + adapter.REFERENCE
        nap = binding(adapter.NAP, 'latest')
        smtp = [binding(key, str(i)) for i, key in enumerate(sorted(adapter.SMTP), 1)]
        before = {target: function(adapter.TARGET, [nap]), donor: function(adapter.REFERENCE, smtp)}
        planned = policy.expected_after(before)
        self.assertEqual(before[target]['serviceConfig']['secretEnvironmentVariables'], [nap])
        self.assertEqual(planned[donor], before[donor])
        initial_mask = 'build_config.source,labels'
        for desired, bindings in [(planned[target], [nap, *smtp]), (before[target], [nap])]:
            body = {'name': target, 'buildConfig': {'source': {}}, 'labels': {}}
            self.assertEqual(policy.add_bindings_to_patch(body, initial_mask, desired), ','.join(policy.update_mask))
            self.assertEqual(body['serviceConfig'], {'secretEnvironmentVariables': bindings})
        body = {'name': donor}
        self.assertEqual(policy.add_bindings_to_patch(body, initial_mask, planned[donor]), initial_mask)
        self.assertEqual(body, {'name': donor})
        for modified in [
            {target: function(adapter.TARGET, [nap, smtp[0]]), donor: before[donor]},
            {target: before[target], donor: function(adapter.REFERENCE, smtp[:-1])},
            {target: before[target], donor: function(adapter.REFERENCE, [*smtp, smtp[0]])},
            {target: before[target], donor: function(adapter.REFERENCE, [{**smtp[0], 'projectId': 'other'}, *smtp[1:]])},
        ]:
            with self.assertRaises(ValueError):
                policy.expected_after(modified)

        deployed = {**planned[target], 'updateTime': 'after',
                    'serviceConfig': {**planned[target]['serviceConfig'], 'revision': 'after'},
                    'labels': {**before[target]['labels'], 'livepalmes-commit': contract['candidate']}}
        policy.assert_selected(planned[target], deployed, contract['candidate'])
        with self.assertRaises(ValueError):
            policy.assert_selected(before[target], deployed, contract['candidate'])
        deployed['serviceConfig']['timeoutSeconds'] = 300
        with self.assertRaises(ValueError):
            policy.assert_selected(planned[target], deployed, contract['candidate'])

    def test_history_identity_discovery_checks_only_create_and_runtime_permissions(self):
        candidate = 'a'*40
        value = {'candidate':candidate, 'services':['hosting','sources'], 'historyIdentityInstall':True}
        credentials = {'type':'service_account','project_id':'livepalmes','client_email':'existing@livepalmes.iam.gserviceaccount.com'}
        account = 'runtime@livepalmes.iam.gserviceaccount.com'
        reference = {'name':'projects/livepalmes/locations/europe-west1/functions/getNapPerformanceAdministration',
                     'environment':'GEN_2','state':'ACTIVE','buildConfig':{'runtime':'nodejs22'},
                     'serviceConfig':{'serviceAccountEmail':account,'secretEnvironmentVariables':[
                         {'key':'LIVEPALMES_NAP_PASSWORD','secret':'LIVEPALMES_NAP_PASSWORD','version':'dummy'}]}}
        state = SimpleNamespace(API='https://cloudfunctions.googleapis.com/v2/',request=lambda url:{'functions':[reference]})
        verification = SimpleNamespace(reusable=lambda *args:True)
        with tempfile.TemporaryDirectory() as directory, patch.dict(os.environ,{
            'PRODUCTION_DISCOVERY_JSON':json.dumps(value),'GITHUB_SHA':'b'*40,'GITHUB_RUN_ID':'71','GOOGLE_APPLICATION_CREDENTIALS':'unused'
        }), patch.object(readiness,'identity_context'), patch.object(readiness.cycle,'git') as git, \
             patch.object(readiness.cycle,'read',return_value=credentials), \
             patch.object(readiness,'load',side_effect=lambda name,file:verification if 'evidence' in file else state), \
             patch.object(readiness,'read',side_effect=lambda url,body:{'permissions':[
                 name for name in body['permissions'] if name!='run.services.setIamPolicy'] if url==readiness.IAM else []}) as cloud:
            readiness.discover(directory,'backend')
            report=json.loads((Path(directory)/'production-discovery-backend.json').read_text())
            self.assertIn(('cat-file','-e',candidate+':functions/nap-history-identity-production.js'),[call.args for call in git.call_args_list])
            self.assertEqual(cloud.call_count,2)
            self.assertEqual(set(cloud.call_args_list[0].args[1]['permissions'])-set(readiness.permissions('backend',True,False)),
                {'cloudfunctions.functions.create','cloudfunctions.functions.sourceCodeSet','cloudfunctions.functions.setIamPolicy',
                 'run.services.getIamPolicy','run.services.setIamPolicy'})
            self.assertEqual(cloud.call_args_list[1].args,('https://iam.googleapis.com/v1/projects/-/serviceAccounts/'+account+':testIamPermissions',
                {'permissions':['iam.serviceAccounts.actAs']}))
            self.assertFalse(report['historyIdentityInstall']['alreadyPresent'])
            self.assertEqual(report['missingPermissions'],['run.services.setIamPolicy','iam.serviceAccounts.actAs'])
            self.assertFalse(report['discoveryComplete'])
            self.assertFalse(report['publicationAllowed'])
            self.assertEqual(report['iamWrites'],0)
            self.assertNotIn('secretEnvironmentVariables',json.dumps(report))
        for invalid in [{**value,'historyIdentityInstall':'true'},{**value,'services':['sources']},{**value,'controlsProductionRun':1}]:
            with patch.dict(os.environ,{'PRODUCTION_DISCOVERY_JSON':json.dumps(invalid)}), patch.object(readiness,'identity_context'), \
                 patch.object(readiness,'read') as cloud, self.assertRaises(ValueError):
                readiness.discover('unused','backend')
            cloud.assert_not_called()

    def test_control_observation_rejects_implicit_reference_or_other_services_before_cloud(self):
        for value in [
            {'candidate':'a'*40,'services':['hosting'],'controlsProductionRun':11},
            {'candidate':'a'*40,'services':['hosting','sources','rules'],'controlsProductionRun':11},
            {'candidate':'a'*40,'services':['hosting','sources'],'controlsProductionRun':True},
            {'candidate':'a'*40,'services':['hosting','sources'],'controlsProductionRun':0},
            {'candidate':'a'*40,'services':['hosting','sources'],'controlsProductionRun':11,'skipControls':True}]:
            with self.subTest(value=value), patch.dict(os.environ,{'PRODUCTION_DISCOVERY_JSON':json.dumps(value)}), \
                 patch.object(readiness,'identity_context'),patch.object(readiness,'read') as cloud, \
                 patch.object(readiness.cycle,'production_evidence') as production, self.assertRaises(ValueError):
                readiness.discover('unused','backend')
            cloud.assert_not_called();production.assert_not_called()

    def test_queue_permission_probe_is_exactly_scoped_and_cannot_change_iam(self):
        for url,body in [(readiness.TASK_QUEUE_IAM,{'permissions':['cloudtasks.queues.update']}),
                         (readiness.TASK_QUEUE_IAM,None),
                         (readiness.TASK_QUEUE_IAM.replace('processNapNotificationTask','other'),{'permissions':['cloudtasks.queues.get']})]:
            with patch.object(readiness.subprocess,'check_output') as token,self.assertRaises(ValueError):readiness.read(url,body)
            token.assert_not_called()
        class Response:
            def __enter__(self):return self
            def __exit__(self,*args):pass
            def read(self,*args):return b'{"permissions":["cloudtasks.queues.get"]}'
        with patch.object(readiness.subprocess,'check_output',return_value='fixture-token'), \
             patch.object(readiness.urllib.request,'urlopen',return_value=Response()) as http:
            result=readiness.read(readiness.TASK_QUEUE_IAM,{'permissions':['cloudtasks.queues.get']})
        self.assertEqual(result,{'permissions':['cloudtasks.queues.get']})
        request=http.call_args.args[0]
        self.assertEqual(request.get_method(),'POST');self.assertEqual(request.full_url,readiness.TASK_QUEUE_IAM)
        self.assertEqual(json.loads(request.data),{'permissions':['cloudtasks.queues.get']})

    def test_full_delivery_timing_keeps_sources_and_does_not_sum_job_durations(self):
        rows=[{'phase':'requested','at':'2026-11-13T08:30:49Z','source':'human approval'},
              {'phase':'production-approved','at':'2026-11-13T08:30:49Z','source':'human approval'},
              {'phase':'published','at':'2026-11-13T11:45:41Z','source':'GitHub release'},
              {'phase':'verified','at':'2026-11-13T11:48:38Z','source':'public checks'}]
        result=timing.delivery({'milestones':rows})
        self.assertEqual(result['durationsSeconds']['requestToVerified'],11869)
        self.assertEqual(result['durationsSeconds']['approvalToPublished'],11692)
        for invalid in [[],rows+[rows[0]],[{**rows[0],'source':''}], [{**rows[0],'at':'2026-11-13T08:30:49'}],
                        [rows[0],{**rows[-1],'at':'2026-11-12T08:30:49Z'}]]:
            with self.subTest(invalid=invalid),self.assertRaises(ValueError): timing.delivery({'milestones':invalid})

    def test_denied_rules_contract_keeps_the_actual_source_and_fingerprint(self):
        rules=load('clarity_rules','direct-realtime-production-rules.py')
        contract=readiness.cycle.direct_realtime.contract()
        observed={**contract['rules']['observedBefore'],'sha256':'different'}
        with tempfile.TemporaryDirectory() as directory, patch.object(rules,'context',return_value=(contract,'unused','identity')), patch.object(rules,'snapshot',return_value=(observed,'actual observed source')):
            with self.assertRaisesRegex(ValueError,'Base reelle'):
                rules.readiness(directory,observation_directory=directory)
            result=json.loads((Path(directory)/'production-rules-observed.json').read_text())
            self.assertFalse(result['expectedBaseMatches']); self.assertFalse(result['publicationAllowed'])
            self.assertEqual(result['observed'],observed)
            self.assertEqual((Path(directory)/'production-rules-observed.rules').read_text(),'actual observed source')

    def test_source_discovery_is_one_bounded_get_and_refuses_truncated_inventory(self):
        credential={'type':'service_account','project_id':'livepalmes','client_email':'existing@livepalmes.iam.gserviceaccount.com'}
        granted=readiness.permissions('backend',True,False)
        verification=SimpleNamespace(reusable=lambda *args:True)
        for truncated in [False,True]:
            state=SimpleNamespace(API='https://cloudfunctions.googleapis.com/v2/',request=lambda url:{'functions':[{'name':'function','state':'ACTIVE','serviceConfig':{'revision':'revision','secret':'MUST_NOT_EXPORT'}}], **({'nextPageToken':'more'} if truncated else {})})
            with tempfile.TemporaryDirectory() as directory, patch.dict(os.environ,{'PRODUCTION_DISCOVERY_JSON':json.dumps({'candidate':'a'*40,'services':['sources']}),'GITHUB_SHA':'b'*40,'GITHUB_RUN_ID':'71','GOOGLE_APPLICATION_CREDENTIALS':'unused'}), patch.object(readiness,'identity_context'), patch.object(readiness.cycle,'git'), patch.object(readiness.cycle,'read',return_value=credential), patch.object(readiness,'load',side_effect=lambda name,file:verification if 'evidence' in file else state), patch.object(readiness,'read',return_value={'permissions':granted}), patch.object(state,'request',wraps=state.request) as get:
                if truncated:
                    with self.assertRaisesRegex(ValueError,'incomplet'): readiness.discover(directory,'backend')
                else: readiness.discover(directory,'backend')
                get.assert_called_once(); self.assertIn('pageSize=500',get.call_args.args[0]); self.assertEqual(len(get.call_args.args),1)
                report=json.loads((Path(directory)/'production-discovery-backend.json').read_text())
                self.assertFalse(report['publicationAllowed']); self.assertNotIn('MUST_NOT_EXPORT',json.dumps(report))
                self.assertEqual(report['discoveryComplete'],not truncated)

    def test_history_install_receipt_keeps_hosting_and_rejects_inventory_drift(self):
        install = load('new_history_install', 'history-identity-production-install.py')
        c = install.contract()
        request = install.request_for(c)
        previous_run = c['productionRun']
        original = [
            {'name':install.PREFIX+f'function{i}', 'state':'ACTIVE', 'revision':f'rev{i}',
             'updateTime':f'time{i}', 'commit':'c'*40}
            for i in range(c['inventoryCount'])
        ]
        new = {'name':install.PREFIX+install.FUNCTION, 'state':'ACTIVE', 'revision':'new',
               'updateTime':'now', 'commit':c['candidate']}
        hosting = {'name':'sites/livepalmes/releases/retained','version':c['productionHosting'],
                   'message':f'LivePalmes {c["productionCommit"]} run {previous_run}'}
        run = previous_run+1
        backup = {'producerRun':run, 'type':'original', 'ciphertextSha256':'b'*64}
        receipt = {'schema':1, 'contractSha256':install.CONTRACT_SHA, 'run':run,
                   'previousRun':previous_run, 'previousCount':c['inventoryCount'],
                   'new':new, 'hosting':hosting, 'backup':backup,
                   'archive':{'allPathsAndFileBytesIdentical':True, 'generationReadAndReferencesRechecked':True,
                              'identity':{k:v for k,v in new.items() if k != 'commit'}},
                   'anonymousRejected':True,'writesEnabled':False,'applicationWrites':0}
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            def write(path, value):
                path.parent.mkdir(parents=True,exist_ok=True)
                path.write_text(json.dumps(value),encoding='utf-8')
            cycle = SimpleNamespace(artifact=lambda *args:None,
                                    read=lambda p:json.loads(p.read_bytes()),write=write)
            write(root/'production-plan/request.json',request)
            write(root/'production-plan/selection.json',[install.FUNCTION])
            write(root/'production-plan/prod-before.json',{'hosting':hosting,'functions':original})
            write(root/f'production-plan/code-backup-link-{run}.json',backup)
            write(root/'production-hosting/production-hosting-after.json',hosting)
            write(root/'history-identity-install/history-identity-install.json',receipt)
            after = {'candidate':c['candidate'],'errors':[],'functions':original+[new]}
            target = root/'production-state/production-after.json'
            write(target,after)
            state = install.preserved_reference(cycle,root,run)
            self.assertEqual(len(state['functions']),120)
            self.assertEqual(state['hosting'],hosting)
            self.assertEqual(cycle.read(root/'baseline.json')['productionCommit'],c['productionCommit'])
            for bad in ([{**original[0],'revision':'drift'}]+original[1:]+[new],
                        original+[new,new], original[1:]+[new]):
                write(target,{**after,'functions':bad})
                with self.assertRaises(ValueError):
                    install.preserved_reference(cycle,root,run)
            write(target,after)
            write(root/'production-hosting/production-hosting-after.json',{**hosting,'message':'invented'})
            with self.assertRaises(ValueError):
                install.preserved_reference(cycle,root,run)

    def test_history_fingerprint_reads_only_a_real_git_origin_with_the_entry(self):
        install = load('installed_fingerprint_scope', 'history-identity-production-install.py')
        cycle = install.load('release-cycle.py')
        contract = install.contract()
        expected = {install.FUNCTION:'a'*64}
        with patch.object(cycle.history_provenance,'exists',side_effect=[False,True,True]), \
                patch.object(cycle.subprocess,'check_output',side_effect=['','functions/nap-history-identity-production.js\n']) as git, \
                patch.object(cycle,'run',return_value=json.dumps(expected)) as run:
            self.assertEqual(cycle.history_identity_fingerprint('b'*40), {})
            git.assert_not_called()
            self.assertEqual(cycle.history_identity_fingerprint(contract['productionCommit']), {})
            run.assert_not_called()
            self.assertEqual(cycle.history_identity_fingerprint(contract['candidate']), expected)
            self.assertEqual(run.call_args.args[0][-1],contract['candidate'])

    def test_standard_sources_preserve_the_dedicated_install_without_adding_eligibility(self):
        install = load('history_scope', 'history-identity-production-install.py')
        policy = load('history_standard', 'standard-source-policy-v2.py')
        c = install.contract()
        origin = {'name':install.PREFIX+install.FUNCTION, 'commit':c['candidate'], 'state':'ACTIVE',
                  'revision':'active', 'updateTime':'time'}
        target = 'f'*40
        ordinary = {'old': 'baseline'}
        def fingerprint(commit):
            return ordinary if commit == c['productionCommit'] else {**ordinary, install.FUNCTION:'new-source'}
        baseline = {'productionRun':57, 'productionCommit':c['productionCommit'], 'source':'verified-publication-artifacts'}
        value = {'schema':1,'candidate':target,'productionCommit':c['productionCommit'],
                 'productionHosting':c['productionHosting'],'testRun':c['testRun'],
                 'standardSources':{'schema':2,'productionRun':57,'functions':[],'approval':c['approval']}}
        def git(command, spec):
            return spec.split(':',1)[-1]
        manifest = policy.freeze(value,baseline,{install.FUNCTION:origin},[],fingerprint,fingerprint,git,[])
        self.assertEqual(manifest['selected'],[])
        self.assertEqual(manifest['inventoryCount'],1)
        self.assertNotIn(install.FUNCTION,policy.eligible())
        def changed(commit):
            return {**fingerprint(commit),install.FUNCTION:'drift'} if commit == target else fingerprint(commit)
        with self.assertRaises(ValueError):
            policy.freeze(value,baseline,{install.FUNCTION:origin},[],changed,changed,git,[])



class NapFederalMigrationObservationTests(unittest.TestCase):
    def setUp(self):
        self.tool = load('nap_migration_observation_fixture', 'nap-federal-production-observation.py')

    def test_transport_refuses_mutations_secret_payload_and_other_projects(self):
        t = self.tool
        read = t.read_only_transport('fixture-token')
        for url, body in (
            (t.SECRET + '/versions/latest:access', None),
            (t.RUN + t.PROJECT_PATH + '/locations/europe-west1/services/example:setIamPolicy', {}),
            (t.SCHEDULER + '/example:pause', {}),
            ('https://run.googleapis.com/v2/projects/other/locations/europe-west1/services', None),
        ):
            with self.assertRaises(ValueError):
                read(url, body)


    def test_scaling_validation_is_non_persisting_and_bounded(self):
        from urllib.parse import parse_qs, urlsplit
        import io
        t = self.tool
        name = t.VALIDATION_SERVICES[0]
        before = {'metadata': {'name': name.split('/')[-1], 'namespace': '718081132564',
                               'resourceVersion': 'fixture-resource-version'},
                  'spec': {'template': {'metadata': {'name': 'fixture-revision'}}, 'traffic': []},
                  'status': {'latestReadyRevisionName': 'fixture-revision'}}
        request = t.scaling_validation_request('fixture-token', name, before)
        self.assertEqual(request.method, 'PUT')
        self.assertEqual(parse_qs(urlsplit(request.full_url).query), {'dryRun': ['all']})
        proposed = json.loads(request.data)
        self.assertEqual(proposed['metadata']['annotations'], {'run.googleapis.com/scalingMode': 'manual',
                                                               'run.googleapis.com/manualInstanceCount': '0'})
        self.assertEqual(proposed['spec'], before['spec'])
        self.assertEqual(proposed['metadata']['resourceVersion'], before['metadata']['resourceVersion'])
        with self.assertRaises(ValueError):
            t.scaling_validation_request('fixture-token', t.PROJECT_PATH+'/locations/europe-west1/services/other', before)
        with patch.object(t, 'urlopen', return_value=io.BytesIO(json.dumps(proposed).encode())) as remote:
            result = t.validate_zero_capacity('fixture-token', lambda url: before, name)
            self.assertTrue(result['validated'])
            self.assertTrue(result['unchanged'])
            self.assertTrue(result['revisionSpecPreserved'])
            self.assertIn('dryRun=all', remote.call_args.args[0].full_url)
        after = {**before, 'metadata': {**before['metadata'], 'resourceVersion': 'changed'}}
        with patch.object(t, 'urlopen', return_value=io.BytesIO(json.dumps(proposed).encode())):
            snapshots = iter([before, after])
            with self.assertRaises(ValueError):
                t.validate_zero_capacity('fixture-token', lambda url: next(snapshots), name)

    def test_read_only_backend_snapshot_hides_environment_values_and_keeps_restore_metadata(self):
        t = self.tool
        f = t.PROJECT_PATH + '/locations/europe-west1/functions/readNapPublicSwimmer'
        s = t.PROJECT_PATH + '/locations/europe-west1/services/readnappublicswimmer'
        known = {
            'name': f, 'state': 'ACTIVE', 'environment': 'GEN_2', 'updateTime': 'fixture',
            'labels': {'livepalmes-commit': t.CANDIDATE},
            'buildConfig': {'runtime': 'nodejs22', 'source': {'storageSource': {'bucket': 'fixture', 'object': 'fixture', 'generation': '1'}}},
            'serviceConfig': {'service': s, 'revision': 'fixture-00001', 'serviceAccountEmail': 'fixture@livepalmes.iam.gserviceaccount.com',
                              'environmentVariables': {'KEEP': 'never expose value'},
                              'secretEnvironmentVariables': [{'key': 'LIVEPALMES_NAP_PASSWORD', 'secret': 'LIVEPALMES_NAP_PASSWORD', 'projectId': t.PROJECT, 'version': 'latest'}]},
        }
        def read(url, body=None):
            if url.endswith(':testIamPermissions'):
                return {'permissions': body['permissions']}
            if url.startswith(t.FUNCTIONS + '?'):
                return {'functions': [known]}
            if '/services?' in url:
                return {'services': [{'name': s, 'invokerIamDisabled': True, 'ingress': 'INGRESS_TRAFFIC_ALL'}]}
            if ':getIamPolicy' in url:
                return {'etag': 'etag', 'bindings': [{'role': 'roles/run.invoker', 'members': ['allUsers']}]}
            if url == t.RESOURCE:
                return {'parent': None}
            if url.startswith(t.SCHEDULER + '?'):
                return {'jobs': []}
            if url.startswith(t.QUEUES + '?'):
                return {'queues': []}
            if url.startswith(t.EVENTARC):
                return {'triggers': []}
            if url == t.SECRET + '/versions/latest':
                return {'name': t.PROJECT_PATH + '/secrets/LIVEPALMES_NAP_PASSWORD/versions/3', 'state': 'ENABLED'}
            self.fail(url)
        with tempfile.TemporaryDirectory() as root:
            result = t.observe('backend', root, read=read)
            raw = (Path(root)/result['file']).read_text(encoding='utf-8')
            o = json.loads(raw)['observations']
            self.assertTrue(result['observationComplete'])
            self.assertNotIn('never expose value', raw)
            self.assertEqual(o['functions'][0]['secretBindings'][0]['version'], 'latest')
            self.assertEqual(o['runServices']['functionsServices'][0]['iamPolicy']['etag'], 'etag')
            self.assertTrue(o['runServices']['functionsServices'][0]['invokerIamDisabled'])
            self.assertTrue(o['napSecretMetadata']['name'].endswith('/versions/3'))

    def test_read_only_rules_keeps_exact_release_ids_and_sources(self):
        t = self.tool
        names = [t.PROJECT_PATH + '/releases/cloud.firestore', t.PROJECT_PATH + '/releases/firebase.storage/livepalmes.firebasestorage.app']
        rows = [{'name': n, 'rulesetName': t.PROJECT_PATH + '/rulesets/fixture-' + str(i)} for i, n in enumerate(names)]
        def read(url, body=None):
            if url.endswith(':testIamPermissions'):
                return {'permissions': body['permissions']}
            if '/releases?' in url:
                return {'releases': rows}
            if '/rulesets/' in url:
                return {'source': {'files': [{'name': 'fixture.rules', 'content': 'fixture rules'}]}}
            self.fail(url)
        with tempfile.TemporaryDirectory() as root:
            result = t.observe('hosting', root, read=read)
            o = json.loads((Path(root)/result['file']).read_text(encoding='utf-8'))['observations']
            self.assertTrue(result['observationComplete'])
            self.assertEqual([r['name'] for r in o['rulesReleases']], names)
            self.assertTrue(all(r['source'][0]['content']=='fixture rules' for r in o['rulesReleases']))


if __name__=='__main__': unittest.main()
