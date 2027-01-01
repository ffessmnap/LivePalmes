"""Exercise the closed PROD migration policy entirely with synthetic rows."""
import copy
import importlib.util
import json
from pathlib import Path
import time
import unittest
from unittest.mock import patch

SPEC = importlib.util.spec_from_file_location('nap_cutover', Path(__file__).resolve().parents[1] / 'tools' / 'nap-federal-cutover-policy.py')
POLICY = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(POLICY)
CONTROLLER_SPEC = importlib.util.spec_from_file_location('nap_cutover_controller', Path(__file__).resolve().parents[1] / 'tools' / 'nap-federal-cutover-controller.py')
CONTROLLER = importlib.util.module_from_spec(CONTROLLER_SPEC)
CONTROLLER_SPEC.loader.exec_module(CONTROLLER)


class CutoverTests(unittest.TestCase):
    def setUp(self):
        self.contract = POLICY.contract()
        self.uploaded = {'bucket': 'gcf-v2-uploads-718081132564.europe-west1.cloudfunctions.appspot.com',
                         'object': 'fixture/archive.zip', 'generation': '123'}
        self.sql = {'key': POLICY.SECRET, 'secret': POLICY.SECRET, 'projectId': 'livepalmes', 'version': '2'}
        self.other = {'key': 'MAIL', 'secret': 'MAIL', 'projectId': 'livepalmes', 'version': '6'}
        self.rows = [self.function(name, True) for name in self.contract['selected']]
        self.rows += [self.function('retainedFixture' + str(i), False) for i in range(20)]

    def function(self, name, selected):
        source = {'bucket': 'gcf-v2-sources-718081132564-europe-west1', 'object': name + '/function-source.zip', 'generation': '123'}
        return {'name': POLICY.PREFIX + name, 'state': 'ACTIVE', 'environment': 'GEN_2', 'updateTime': 'fixture',
                'buildConfig': {'runtime': 'nodejs22', 'entryPoint': name, 'source': {'storageSource': source},
                                'sourceProvenance': {'resolvedStorageSource': source}},
                'serviceConfig': {'revision': name.lower() + '-1', 'timeoutSeconds': 60,
                                  'secretEnvironmentVariables': [dict(self.sql), dict(self.other)] if selected else [],
                                  'environmentVariables': {'CONFIG_FIXTURE': 'unchanged'}},
                'labels': {'livepalmes-commit': 'a' * 40, 'other-label': 'unchanged'}}

    def test_frozen_common_archive_is_runner_independent(self):
        actual = POLICY.archive_receipt(POLICY.common_archive())
        self.assertEqual(actual, self.contract['archives']['common'])

    def test_exact_failed_preparation_reference_does_not_accept_writes(self):
        failed = {'id': CONTROLLER.PREPARATION_FAILURE_RUN, 'head_sha': CONTROLLER.PREPARATION_FAILURE_HEAD,
                  'head_branch': 'main', 'run_attempt': 1, 'path': CONTROLLER.WORKFLOW,
                  'event': 'workflow_dispatch', 'status': 'completed', 'conclusion': 'failure'}
        previous = {'id': self.contract['productionRun'], 'status': 'completed', 'conclusion': 'success'}
        steps = [{'number': n, 'name': 'Authentifier le candidat, les 100 fonctions et la référence PROD' if n == 6 else 'fixture',
                  'status': 'completed', 'conclusion': 'success' if n <= 5 or n == 20 else 'failure' if n == 6 else 'skipped'}
                 for n in range(1, 26)]
        jobs = [{'id': 164714104156, 'name': 'nap_federal_cutover', 'status': 'completed',
                 'conclusion': 'failure', 'steps': steps}] + [
                 {'name': f'skipped-{n}', 'status': 'completed', 'conclusion': 'skipped'} for n in range(9)]

        class FakeCycle:
            def latest_run_info(self, workflow, skip):
                return failed

            def gh(self, path):
                if path.endswith('/jobs?per_page=100'):
                    return {'total_count': 10, 'jobs': jobs}
                if path.endswith('/artifacts?per_page=100'):
                    return {'total_count': 0, 'artifacts': []}
                if '/workflows/' in path:
                    return {'workflow_runs': [failed, previous]}
                return failed

        request = dict(CONTROLLER.PREPARATION_FAILURE_REQUEST)
        CONTROLLER.verify_initial_reference(FakeCycle(), request, 99999999999)
        request['maintenanceVersion'] += 'changed'
        with self.assertRaises(ValueError):
            CONTROLLER.verify_initial_reference(FakeCycle(), request, 99999999999)
        request = dict(CONTROLLER.PREPARATION_FAILURE_REQUEST)
        steps[7]['conclusion'] = 'success'
        with self.assertRaises(ValueError):
            CONTROLLER.verify_initial_reference(FakeCycle(), request, 99999999999)

    def test_finish_only_accepts_complete_authentic_prefix(self):
        names = self.contract['selected']
        completed = {name: {'archiveAttested': True,
                            'archive': self.contract['archives']['standalone' if name == self.contract['standalone'] else 'common']}
                     for name in names[:92]}
        self.assertEqual(CONTROLLER.finish_selection(completed), names[92:])
        wrong = dict(completed)
        wrong[names[92]] = wrong.pop(names[0])
        with self.assertRaises(ValueError):
            CONTROLLER.finish_selection(wrong)
        with self.assertRaises(ValueError):
            CONTROLLER.finish_selection({name: row for name, row in completed.items() if name in names[:76]})
        completed[names[0]]['archiveAttested'] = False
        with self.assertRaises(ValueError):
            CONTROLLER.finish_selection(completed)

    def test_finish_retry_rejects_any_post_preflight_activity(self):
        failed = {'id': CONTROLLER.FINISH_PREFLIGHT_FAILURE_RUN, 'head_sha': CONTROLLER.FINISH_PREFLIGHT_FAILURE_HEAD,
                  'head_branch': 'main', 'run_attempt': 1, 'path': CONTROLLER.WORKFLOW,
                  'event': 'workflow_dispatch', 'status': 'completed', 'conclusion': 'failure'}
        original = {'id': CONTROLLER.FINISH_SOURCE_RUN, 'status': 'completed', 'conclusion': 'failure'}
        steps = [{'number': n, 'name': 'Récupérer la tentative et la sauvegarde originales authentifiées' if n == 7 else 'fixture',
                  'status': 'completed', 'conclusion': 'success' if n <= 5 or n == 21 else 'failure' if n == 7 else 'skipped'}
                 for n in range(1, 27)]
        jobs = [{'id': 164733831129, 'name': 'nap_federal_cutover', 'status': 'completed',
                 'conclusion': 'failure', 'steps': steps}] + [
                 {'name': f'skipped-{n}', 'status': 'completed', 'conclusion': 'skipped'} for n in range(9)]

        class FakeCycle:
            def gh(self, path):
                if path.endswith('/jobs?per_page=100'):
                    return {'total_count': 10, 'jobs': jobs}
                if path.endswith('/artifacts?per_page=100'):
                    return {'total_count': 0, 'artifacts': []}
                if '/workflows/' in path:
                    return {'workflow_runs': [failed, original]}
                return failed

        request = dict(CONTROLLER.PREPARATION_FAILURE_REQUEST, operation='finish')
        CONTROLLER.verify_latest_source_attempt(FakeCycle(), failed, CONTROLLER.FINISH_SOURCE_RUN, request, 99999999999)
        steps[7]['conclusion'] = 'success'
        with self.assertRaises(ValueError):
            CONTROLLER.verify_latest_source_attempt(FakeCycle(), failed, CONTROLLER.FINISH_SOURCE_RUN, request, 99999999999)

    def test_exact_inventory_and_two_directions(self):
        POLICY.original_bindings(self.rows)
        for original in self.rows[:100]:
            for version, restore in [('3', False), ('2', True)]:
                body = POLICY.patch(original, self.uploaded, version, restore=restore)
                self.assertEqual(body['serviceConfig']['secretEnvironmentVariables'][1], self.other)
                self.assertEqual(body['labels']['other-label'], 'unchanged')
                observed = copy.deepcopy(original)
                observed['serviceConfig'].update(body['serviceConfig'])
                observed['labels'] = body['labels']
                POLICY.verify_after(original, observed, body)
                self.assertEqual(original['serviceConfig']['secretEnvironmentVariables'][0]['version'], '2')
        with self.assertRaises(ValueError):
            POLICY.patch(self.rows[-1], self.uploaded, '3')

    def test_latest_rollback_is_numeric(self):
        original = self.rows[0]
        original['serviceConfig']['secretEnvironmentVariables'][0]['version'] = 'latest'
        POLICY.original_bindings(self.rows)
        body = POLICY.patch(original, self.uploaded, '2', restore=True)
        self.assertEqual(body['serviceConfig']['secretEnvironmentVariables'][0]['version'], '2')
        self.assertEqual(body['labels'], original['labels'])
        with self.assertRaises(ValueError):
            POLICY.patch(original, self.uploaded, 'latest', restore=True)

    def test_inventory_drift_and_foreign_resource_refused(self):
        for bad in (self.rows[:-1], self.rows + [self.rows[0]]):
            with self.assertRaises(ValueError):
                POLICY.select(bad)
        mutated = copy.deepcopy(self.rows)
        mutated[-1]['serviceConfig']['secretEnvironmentVariables'] = [dict(self.sql)]
        with self.assertRaises(ValueError):
            POLICY.select(mutated)
        foreign = copy.deepcopy(self.rows[0])
        foreign['name'] = foreign['name'].replace('livepalmes/', 'livepalmes-test/')
        with self.assertRaises(ValueError):
            POLICY.patch(foreign, self.uploaded, '3')
        with self.assertRaises(ValueError):
            POLICY.patch(self.rows[0], {**self.uploaded, 'bucket': 'arbitrary-718081132564'}, '3')

    def test_wrong_version_and_side_effect_refused(self):
        original = self.rows[0]
        with self.assertRaises(ValueError):
            POLICY.patch(original, self.uploaded, '2')
        with self.assertRaises(ValueError):
            POLICY.patch(original, self.uploaded, '3', restore=True)
        body = POLICY.patch(original, self.uploaded, '3')
        observed = copy.deepcopy(original)
        observed['serviceConfig'].update(body['serviceConfig'])
        observed['labels'] = body['labels']
        observed['serviceConfig']['timeoutSeconds'] = 1
        with self.assertRaises(ValueError):
            POLICY.verify_after(original, observed, body)

    def test_discovery_digest_accepts_only_event_filter_permutations(self):
        original = self.rows[0]
        original['eventTrigger'] = {'eventType': 'fixture', 'eventFilters': [
            {'attribute': 'database', 'value': '(default)'}, {'attribute': 'namespace', 'value': '(default)'},
            {'attribute': 'document', 'value': 'fixtures/{id}', 'operator': 'match-path-pattern'}]}
        projected = {key: original.get(key) for key in ('buildConfig', 'serviceConfig', 'environment', 'eventTrigger', 'labels')}
        raw_digest = POLICY.digest(projected)
        reordered = copy.deepcopy(original)
        reordered['eventTrigger']['eventFilters'].reverse()
        self.assertTrue(POLICY.observation_matches(reordered, raw_digest))
        changed = copy.deepcopy(reordered)
        changed['eventTrigger']['eventFilters'][0]['value'] = 'another/{id}'
        self.assertFalse(POLICY.observation_matches(changed, raw_digest))
        changed = copy.deepcopy(reordered)
        changed['serviceConfig']['timeoutSeconds'] = 1
        self.assertFalse(POLICY.observation_matches(changed, raw_digest))
        changed = copy.deepcopy(reordered)
        changed['eventTrigger']['eventFilters'].append(copy.deepcopy(changed['eventTrigger']['eventFilters'][0]))
        self.assertFalse(POLICY.observation_matches(changed, raw_digest))

    def test_partial_progress_and_initial_latest_are_handled(self):
        self.rows[1]['serviceConfig']['secretEnvironmentVariables'][0]['version'] = 'latest'
        with patch.object(POLICY, 'archive_receipt', side_effect=[self.contract['archives']['common'], self.contract['archives']['standalone']]):
            requests = POLICY.prepare_requests(self.rows, '3', b'common', b'independent',
                                               {'common': self.uploaded, 'standalone': self.uploaded})
        self.assertEqual(len(requests), 100)
        first = self.rows[0]['name'].removeprefix(POLICY.PREFIX)
        second = self.rows[1]['name'].removeprefix(POLICY.PREFIX)
        after = copy.deepcopy(self.rows)
        after[0]['serviceConfig'].update(requests[first]['serviceConfig'])
        after[0]['serviceConfig']['revision'] = 'updated'
        after[0]['labels'] = requests[first]['labels']
        receipt = {first: {'identity': POLICY.identity(after[0]),
                           'configurationSha256': POLICY.digest(POLICY.configuration(after[0])), 'archiveAttested': True,
                           'source': POLICY.source(after[0])}}
        POLICY.verify_progress(self.rows, after, requests, receipt)
        self.assertEqual(POLICY.rollback_selection(self.rows, receipt), sorted([first, second]))
        with self.assertRaises(ValueError):
            POLICY.verify_progress(self.rows, after, requests, {})
        after[-1]['serviceConfig']['revision'] = 'unexpected'
        with self.assertRaises(ValueError):
            POLICY.verify_progress(self.rows, after, requests, receipt)

    def test_transport_batches_forward_and_rollback_preserve_twenty(self):
        class FakeBackend:
            def __init__(self, rows):
                self.rows = {row['name']: copy.deepcopy(row) for row in rows}

            def get(self, name):
                return copy.deepcopy(self.rows[name])

            def update_and_wait(self, name, mask, body):
                self.assert_mask(mask)
                row = self.rows[name]
                row['serviceConfig'].update(body['serviceConfig'])
                row['serviceConfig']['revision'] += '-updated'
                row['labels'] = body['labels']

            def assert_mask(self, mask):
                if mask != 'build_config.source,labels,service_config.secret_environment_variables':
                    raise AssertionError('unexpected write')

            def download(self, row):
                return POLICY.pack({'index.js': b'synthetic'})

        backend = FakeBackend(self.rows)
        current = copy.deepcopy(backend.rows)
        archives = {name: POLICY.archive_receipt(POLICY.pack({'index.js': b'synthetic'})) for name in self.contract['selected']}
        closed = []
        def verify_closure(name=None):
            closed.append(name)

        for version, restore in [('3', False), ('2', True)]:
            requests = {row['name'].removeprefix(POLICY.PREFIX): POLICY.patch(row, self.uploaded, version, restore=restore)
                        for row in self.rows[:100]}
            received = {}
            chosen = self.contract['selected']
            for offset in range(0, len(chosen), 4):
                POLICY.transport_batch(self.rows, requests, current, chosen[offset:offset+4], backend, archives,
                                       verify_closure, lambda name, item: received.update({name: item}))
            self.assertEqual(len(received), 100)
            for row in self.rows[100:]:
                self.assertEqual(backend.get(row['name']), row)
            for row in backend.rows.values():
                binding = POLICY.sql_binding(row)
                if binding:
                    self.assertEqual(binding['version'], version)
        self.assertEqual(closed.count(None), 100)

    def test_controller_rejects_non_protected_context_and_input(self):
        env = {'GITHUB_WORKFLOW_REF': CONTROLLER.REPO + '/' + CONTROLLER.WORKFLOW + '@refs/heads/main',
               'GITHUB_REPOSITORY': CONTROLLER.REPO, 'GITHUB_REF': 'refs/heads/main', 'GITHUB_EVENT_NAME': 'workflow_dispatch',
               'GITHUB_RUN_ATTEMPT': '1', 'GITHUB_RUN_ID': '123', 'NAP_FEDERAL_CONFIRMATION': 'true', 'VERIFIED_MAIN_CI': 'true'}
        CONTROLLER.context(env)
        for key, value in [('NAP_FEDERAL_CONFIRMATION', 'false'), ('VERIFIED_MAIN_CI', 'false'),
                           ('GITHUB_REF', 'refs/heads/feature'), ('GITHUB_RUN_ATTEMPT', '2'),
                           ('GITHUB_WORKFLOW_REF', 'other@refs/heads/main')]:
            with self.assertRaises(ValueError):
                CONTROLLER.context({**env, key: value})
        value = {'operation': 'forward', 'secretVersion': '3', 'maintenanceVersion': 'sites/livepalmes/versions/fixture',
                 'frozenDataReceiptSha256': 'a' * 64, 'deadlineUtc': int(time.time())+600}
        self.assertEqual(CONTROLLER.inputs(json.dumps(value)), value)
        for key, bad in [('operation', 'publish'), ('secretVersion', 'latest'), ('secretVersion', '2'),
                         ('maintenanceVersion', 'sites/livepalmes-test/versions/fixture'), ('deadlineUtc', 1),
                         ('deadlineUtc', int(time.time())+7200)]:
            with self.assertRaises(ValueError):
                CONTROLLER.inputs(json.dumps({**value, key: bad}))

    def test_controller_checks_each_exact_test_source(self):
        names = self.contract['selected'] + ['extraFixture0', 'extraFixture1', 'extraFixture2']
        states, receipts = [], []
        for name in names:
            state = {'name': 'projects/livepalmes-test/locations/europe-west1/functions/'+name, 'state': 'ACTIVE'}
            alias = name != 'syncNapClubAccountEmails'
            states.append(state)
            receipts.append({'identity': state, 'candidateEquivalent': True, 'alias': alias,
                             'newSecret': 'LIVEPALMES_NAP_RECIPE_CONFIG' if alias else None, 'version': '2' if alias else None})
        states.extend({'name': 'projects/livepalmes-test/locations/europe-west1/functions/testRetained'+str(i), 'state': 'ACTIVE'}
                      for i in range(20))
        proof = {'candidate': self.contract['candidate'], 'project': 'livepalmes-test', 'productionTouched': False,
                 'otherFunctionsUnchanged': True, 'allNapAliasesOnRecipe': True, 'secretVersion': '2',
                 'state': {'functions': states}, 'functions': receipts}
        CONTROLLER.verify_test_proof(proof, self.contract)
        proof['functions'][0]['candidateEquivalent'] = False
        with self.assertRaises(ValueError):
            CONTROLLER.verify_test_proof(proof, self.contract)

    def test_workflow_federal_mode_is_separate_and_backup_precedes_transport(self):
        text = (POLICY.ROOT / CONTROLLER.WORKFLOW).read_text(encoding='utf-8')
        ordinary, federal = text.split('\n  nap_federal_cutover:', 1)
        guards = [line for line in ordinary.splitlines() if line.startswith("    if: github.ref == 'refs/heads/main'")]
        self.assertEqual(len(guards), 9)
        self.assertTrue(all("inputs.nap_federal_cutover_request == ''" in line for line in guards))
        self.assertIn('environment: production', federal)
        self.assertIn('inputs.confirmation', federal)
        self.assertIn('VERIFIED_MAIN_CI=true', federal)
        self.assertLess(federal.index('diff -qr'), federal.index('name: production-code-backup'))
        self.assertLess(federal.index('name: production-code-backup'), federal.index('controller.py apply'))
        self.assertLess(federal.index('controller.py restore'), federal.index('controller.py finalize'))


if __name__ == '__main__':
    unittest.main()
