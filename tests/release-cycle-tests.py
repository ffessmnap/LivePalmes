"""Offline safety scenarios for the reusable release circuit."""
import importlib.util
import io
import json
import os
import subprocess
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
from helpers.history_fixture import historical_output, fixture_git
spec=importlib.util.spec_from_file_location('cycle',Path(__file__).parents[1]/'tools/release-cycle.py')
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)

class ReleaseTests(unittest.TestCase):
    def test_decision_mail_discovery_observes_only_two_existing_services(self):
        from types import SimpleNamespace
        observer = m.standard_sources.load('check-release-prerequisites.py')
        prefix = 'projects/livepalmes/locations/europe-west1/functions/'
        target, reference = prefix+'resolveEngagementSwimmerChangeRequest', prefix+'processNapNotificationTask'
        def service(name, keys):
            return {'name': name, 'state': 'ACTIVE', 'serviceConfig': {'revision': name+'-r1',
                'serviceAccountEmail': 'mail@livepalmes.iam.gserviceaccount.com',
                'secretEnvironmentVariables': [dict(key=k, secret=k, version='latest', projectId='livepalmes') for k in keys]}}
        smtp = ['LIVEPALMES_MAIL_FROM', 'LIVEPALMES_SMTP_HOST', 'LIVEPALMES_SMTP_PORT',
                'LIVEPALMES_SMTP_USER', 'LIVEPALMES_SMTP_PASS', 'LIVEPALMES_SMTP_SECURE']
        services = {target: service(target, ['LIVEPALMES_NAP_PASSWORD']), reference: service(reference, smtp)}
        urls = []
        def get(url):
            urls.append(url)
            return services[url.split('?')[0]]
        state = SimpleNamespace(API='', request=get)
        with patch.object(observer, 'read', return_value={'permissions': ['iam.serviceAccounts.actAs']}):
            result = observer.observe_decision_mail_bindings(state, services.values())
        self.assertTrue(result['canUseRuntime'])
        self.assertEqual(result['missingSmtpKeys'], sorted(smtp))
        self.assertEqual([url.split('?')[0] for url in urls], [target, reference])
        services[target]['serviceConfig']['secretEnvironmentVariables'] += services[reference]['serviceConfig']['secretEnvironmentVariables']
        with patch.object(observer, 'read', return_value={}):
            result = observer.observe_decision_mail_bindings(state, services.values())
        self.assertEqual(result['missingSmtpKeys'], [])
        self.assertFalse(result['canUseRuntime'])
        services[reference]['serviceConfig']['secretEnvironmentVariables'][0]['projectId'] = 'another-project'
        with self.assertRaises(ValueError):
            observer.observe_decision_mail_bindings(state, services.values())

    def test_direct_release_is_closed_and_preserves_the_structurally_unchanged_backend(self):
        policy = m.direct_release
        request = {'schema':1, 'candidate':policy.CANDIDATE, 'productionCommit':policy.BASE,
                   'productionHosting':'sites/livepalmes/versions/18c1ef8d34dce98f', 'testRun':42306711779,
                   'directRelease':'20261106-direct-paris'}
        self.assertEqual(policy.approved(request), [policy.READER])
        for changed in ({'candidate':'f'*40}, {'testRun':1}, {'additionalNotificationFunctions':[]}):
            with self.assertRaises(ValueError):
                policy.approved({**request, **changed})
        with patch.object(policy.subprocess,'check_output',side_effect=historical_output):
            proof = policy.scope()
        self.assertTrue(proof['otherHandlersAndSharedInitializationUnchanged'])
        origin = {'state':'ACTIVE', 'commit':'7a6eedb6ee8b6c5943c194e88611219602782fdf', 'revision':'verified'}
        functions = {policy.READER:origin, **{f'old{i}':origin for i in range(115)}}
        with patch.object(policy.subprocess,'check_output',side_effect=historical_output):
            self.assertEqual(policy.select(request, policy.SELECTED, {'productionRun':41925812934}, functions), policy.SELECTED)
        with self.assertRaises(ValueError):
            policy.select(request, policy.SELECTED, {'productionRun':1}, functions)

    def test_team_account_trigger_accepts_permutations_but_rejects_filter_changes(self):
        from types import SimpleNamespace
        policy = m.team_trophy
        state = policy.load('test_release_state','production-release-state.py')
        name = 'syncNapClubAccountEmails'
        filters = [
            {'attribute':'database','value':'(default)'},
            {'attribute':'document','operator':'match-path-pattern','value':'users/{uid}'},
            {'attribute':'namespace','value':'(default)'},
        ]
        before = {'name':policy.PREFIX+name,'state':'ACTIVE','environment':'GEN_2',
                  'buildConfig':{'runtime':'nodejs22','entryPoint':name},'serviceConfig':{},
                  'eventTrigger':{'eventFilters':filters}}
        after = {**before,'labels':{'livepalmes-commit':policy.CANDIDATE},
                 'eventTrigger':{'eventFilters':filters[::-1]}}
        comparison = SimpleNamespace(rollback_patch=state.rollback_patch)
        policy.assert_config(before,after,comparison)
        after['eventTrigger']['eventFilters'] = filters[:-1]
        with self.assertRaisesRegex(ValueError,'Filtres annuaire NAP modifies'):
            policy.assert_config(before,after,comparison)

    def test_team_hosting_resume_requires_complete_clean_proof_and_matching_guards(self):
        policy = m.team_trophy
        selected = policy.SOURCE_ONLY + [policy.NEW]
        selected += [f'ordinary{i}' for i in range(116 - len(selected))]
        request = {'candidate':policy.CANDIDATE,'productionCommit':policy.BASE,
                   'productionHosting':'sites/livepalmes/versions/073cb6f89178c29e',
                   'testRun':policy.TEST_RUN,'testBackendRuns':[1234],
                   'teamTrophyRelease':'20261104-equipes-trophee-sources'}
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            guards = root / 'previous/guards'
            guards.mkdir(parents=True)
            before = guards / 'team-trophy-controls-before.json'
            after = guards / 'team-trophy-controls-after.json'
            proof = root / 'previous/production-after.json'
            witness = {'mailRevision': 9}
            functions = [{'name': policy.PREFIX + name, 'revision': 'new',
                          'updateTime': 'verified', 'state': 'ACTIVE'} for name in selected]
            report = {'candidate': policy.CANDIDATE, 'errors': [], 'functions': functions}
            m.write(before, witness)
            m.write(after, witness)
            m.write(proof, report)
            m.team_hosting_resume(root, request, selected)
            self.assertEqual(m.read(root / before.name), witness)
            m.write(proof, {**report, 'functions': functions[:-1]})
            with self.assertRaisesRegex(ValueError, 'preuve complete'):
                m.team_hosting_resume(root, request, selected)
            m.write(proof, {**report, 'errors': ['drift']})
            with self.assertRaisesRegex(ValueError, 'preuve complete'):
                m.team_hosting_resume(root, request, selected)
            m.write(proof, report)
            m.write(after, {'mailRevision': 10})
            with self.assertRaisesRegex(ValueError, 'incoherents'):
                m.team_hosting_resume(root, request, selected)

    def test_team_trophy_release_is_bound_to_exact_candidate_and_safe_closure_window(self):
        from datetime import datetime, timezone
        policy = m.team_trophy
        request = {'candidate':policy.CANDIDATE,'productionCommit':policy.BASE,
                   'productionHosting':'sites/livepalmes/versions/073cb6f89178c29e',
                   'testRun':policy.TEST_RUN,'testBackendRuns':[1234],
                   'teamTrophyRelease':'20261104-equipes-trophee-sources'}
        self.assertEqual(m.approved_extra_functions(request),policy.SOURCE_ONLY+[policy.NEW])
        with self.assertRaises(ValueError):
            m.approved_extra_functions({**request,'candidate':'f'*40})
        with self.assertRaises(ValueError):
            m.approved_extra_functions({**request,'notificationMaintenancePlan':{}})
        with self.assertRaises(ValueError):
            policy.selection(request,policy.SOURCE_ONLY+[policy.NEW])
        now = datetime(2026,11,4,tzinfo=timezone.utc)
        row = {'status':{'stringValue':'pending'},'runAt':{'stringValue':'2026-11-05T00:00:00Z'}}
        policy.require_quiet_closures([row],now)
        for changed in ({'status':{'stringValue':'processing'}},
                        {'sourceHash':{'stringValue':'already-started'}},
                        {'runAt':{'stringValue':'2026-11-04T01:00:00Z'}}):
            with self.assertRaises(ValueError):
                policy.require_quiet_closures([{**row,**changed}],now)
        function = {'name':policy.PREFIX+policy.NEW,'state':'ACTIVE','environment':'GEN_2',
                    'buildConfig':{'runtime':'nodejs22','entryPoint':policy.NEW},
                    'labels':{'livepalmes-commit':policy.CANDIDATE},
                    'serviceConfig':{'secretEnvironmentVariables':[{'key':'LIVEPALMES_NAP_PASSWORD',
                        'secret':'LIVEPALMES_NAP_PASSWORD','projectId':'livepalmes'}]}}
        policy.assert_new(function)
        function['serviceConfig']['secretEnvironmentVariables'][0]['projectId'] = 'livepalmes-test'
        with self.assertRaises(ValueError):
            policy.assert_new(function)
        with tempfile.TemporaryDirectory() as directory:
            backend = Path(directory)/'functions'/'backend-index.js'
            backend.parent.mkdir()
            backend.write_text('if (ENVIRONMENT.sportingDataSource === "nap") {\n'
                               '  const napPassword = defineSecret("LIVEPALMES_NAP_PASSWORD");\n}\n'
                               'if (ENVIRONMENT.projectId === "livepalmes-test") {\n'
                               '  const napPassword = defineSecret("LIVEPALMES_NAP_PASSWORD");\n}\n')
            policy.prepare_trophy_secret(directory)
            self.assertIn('process.env.LIVEPALMES_NAP_PASSWORD', backend.read_text())
            self.assertEqual(backend.read_text().count('const napPassword = defineSecret("LIVEPALMES_NAP_PASSWORD");'),1)

    def test_team_closure_source_patch_never_changes_runtime_settings(self):
        source = m.ROOT / 'tools/team-closure-test-sources.py'
        spec = importlib.util.spec_from_file_location('team_closure_sources_test', source)
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        name = 'processNapNotificationTask'
        function = {'name':module.PREFIX+name,'state':'ACTIVE','environment':'GEN_2',
                    'buildConfig':{'runtime':'nodejs22','entryPoint':name},
                    'serviceConfig':{'timeoutSeconds':300},'labels':{'existing':'keep'}}
        payload = module.patch_source(function,{'bucket':'fixture','object':'source.zip'})
        self.assertEqual(set(payload),{'name','buildConfig','labels'})
        self.assertEqual(payload['labels']['existing'],'keep')
        self.assertEqual(set(payload['buildConfig']),{'source'})
        with self.assertRaises(ValueError):
            module.patch_source({**function,'name':function['name'].replace('livepalmes-test','livepalmes')},
                                {'bucket':'fixture','object':'source.zip'})
        with self.assertRaises(ValueError):
            module.patch_source({**function,'name':module.PREFIX+'manageDamienHebertEdition'},
                                {'bucket':'fixture','object':'source.zip'})

    def test_prod_isolates_only_exact_test_session_rules(self):
        base = '3ebb91ed1ebd714d192d6bfe9457b47f8e05f964'
        candidate = 'e4ca772bc3aee5743139be9f5ce91a35d25cad14'
        with patch.object(m.subprocess,'check_output',side_effect=historical_output), patch.object(m,'git',side_effect=fixture_git):
            self.assertEqual(m.isolated_test_rules(['firestore.rules'], base, candidate), {'firestore.rules'})
        with self.assertRaises(ValueError):
            with patch.object(m.subprocess,'check_output',side_effect=historical_output), patch.object(m,'git',side_effect=fixture_git):
                m.isolated_test_rules(['firestore.rules'], candidate, base)
        with self.assertRaises(ValueError):
            m.classify(['firestore.rules'])

    def setUp(self):
        # Mock deployments must not append fictitious lots to a real Actions summary.
        summary = patch.dict(os.environ, {'GITHUB_STEP_SUMMARY': ''})
        summary.start()
        self.addCleanup(summary.stop)

    def test_release_control_commands_remain_separate_shell_lines(self):
        source = (m.ROOT / '.github/workflows/livepalmes-production-release.yml').read_text()
        block = source.split('- name: Verifier le circuit de publication', 1)[1].split('- uses:', 1)[0]
        self.assertIn('run: node tooling/tools/run-verification-tests.js publicationFallback\n', block)
        inventory=json.loads((m.ROOT/'tools/verification-tests.json').read_text())
        files=inventory['publicationFallback']
        self.assertIn('tests/release-excluded-backend-compatibility-tests.js',files)
        self.assertIn('tests/release-c0-compatibility-tests.js',files)
        for file in files:
            self.assertRegex(file,r'^(tests|tools)/[a-z0-9-]+\.(js|py)$')

    def test_candidate_historical_proofs_have_full_git_history(self):
        checkout_ref='actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1'
        def checkouts(name):
            script="const fs=require('node:fs'),yaml=require('./tests/firestore-rules/node_modules/js-yaml');process.stdout.write(JSON.stringify(yaml.load(fs.readFileSync(process.argv[1],'utf8'))));"
            workflow=json.loads(subprocess.check_output(['node','-e',script,str(m.ROOT/'.github/workflows'/name)],cwd=m.ROOT,text=True))
            steps=[step for job in workflow['jobs'].values() for step in job.get('steps',[]) if step.get('uses','').startswith('actions/checkout@')]
            self.assertTrue(steps,name)
            self.assertTrue(all(step['uses']==checkout_ref for step in steps),name)
            return steps
        test_checkouts=[step for step in checkouts('livepalmes-test-backend.yml') if step.get('with',{}).get('ref')=='${{ inputs.expected_commit }}']
        self.assertEqual(len(test_checkouts),1)
        self.assertEqual(test_checkouts[0]['with']['fetch-depth'],0)
        self.assertIs(test_checkouts[0]['with']['persist-credentials'],False)
        for name in ['livepalmes-production-preflight.yml', 'livepalmes-production-release.yml']:
            candidates=[step for step in checkouts(name) if step.get('with',{}).get('path')=='candidate']
            self.assertTrue(candidates,name)
            for candidate in candidates:
                self.assertEqual(candidate['with']['fetch-depth'],0,name)
                self.assertIs(candidate['with']['persist-credentials'],False,name)

    def setUp(self):
        # Offline scenarios must not inherit the release request of the CI runner.
        environment = patch.dict(os.environ)
        environment.start()
        self.addCleanup(environment.stop)
        os.environ.pop('PLAN', None)

    def test_test_deploy_retries_only_prepublication_list_failure(self):
        class Cli:
            def __init__(self, code, output): self.code, self.stdout = code, io.StringIO(output)
            def __enter__(self): return self
            def __exit__(self, *args): self.stdout.close()
            def wait(self): return self.code
        command = ['firebase', 'deploy', '--project', 'livepalmes-test', '--only', 'functions:one']
        message = '\x1b[31mError:\x1b[39m Failed to list functions for livepalmes-test\n'
        with patch.object(m.subprocess, 'Popen', side_effect=[Cli(1,message),Cli(0,'Done\n')]) as run, patch.object(m.time,'sleep') as pause:
            m.deploy_command(command,'livepalmes-test')
            self.assertEqual(run.call_count,2); pause.assert_called_once_with(20)
            self.assertEqual(run.call_args_list[0].args,run.call_args_list[1].args)
        with patch.object(m.subprocess,'Popen',side_effect=[Cli(1,message) for _ in range(3)]) as run, patch.object(m.time,'sleep') as pause, self.assertRaises(m.subprocess.CalledProcessError):
            m.deploy_command(command,'livepalmes-test')
        self.assertEqual(run.call_count,3); self.assertEqual([c.args[0] for c in pause.call_args_list],[20,40])
        for error in ['Error: Permission denied\n','i functions: functions source uploaded successfully\n'+message,'i functions: updating Node.js function one\n'+message]:
            with patch.object(m.subprocess,'Popen',return_value=Cli(1,error)) as run, patch.object(m.time,'sleep') as pause, self.assertRaises(m.subprocess.CalledProcessError):
                m.deploy_command(command,'livepalmes-test')
            self.assertEqual(run.call_count,1); pause.assert_not_called()
        with patch.object(m.subprocess,'run',side_effect=m.subprocess.CalledProcessError(1,command)) as run, patch.object(m.subprocess,'Popen') as streamed, self.assertRaises(m.subprocess.CalledProcessError):
            m.deploy_command(command,'livepalmes')
        self.assertEqual(run.call_count,1); streamed.assert_not_called()

    def test_native_resolution_with_mail_is_protected_on_both_projects(self):
        root=Path(__file__).parents[1]
        self.assertNotIn('resolveEngagementSwimmerChangeRequest',m.safe_functions(root,'livepalmes-test'))
        self.assertNotIn('resolveEngagementSwimmerChangeRequest',m.safe_functions(root,'livepalmes'))
        self.assertNotIn('resolveEngagementSwimmerChangeRequest',m.safe_functions(root))

    def test_native_notification_previews_never_extend_production_scope(self):
        root=Path(__file__).parents[1]
        test_scope=m.safe_functions(root,'livepalmes-test')
        production_scope=m.safe_functions(root,'livepalmes')
        for name in ['notifyEngagementCompetitionDocuments','listEngagementCompetitionMailJobs',
                     'prepareEngagementOpeningNotificationEmails','prepareEngagementClubRecapEmails','sendEngagementPreparedEmails']:
            self.assertIn(name,test_scope)
            self.assertNotIn(name,production_scope)
        for name in ['closeDueEngagementCompetitions','resolveEngagementAccessRequest']:
            self.assertNotIn(name,m.safe_functions(root,'livepalmes-test'))
        with self.assertRaises(ValueError):m.safe_functions(root,'unknown')
    def test_reuse_only_successful_verification_of_exact_candidate(self):
        candidate='a'*40
        evidence={'candidate':candidate,'verification':{'schema':1,'candidate':candidate,'suite':'verify-livepalmes','result':'success'}}
        self.assertTrue(m.reusable_verification(evidence,candidate))
        self.assertFalse(m.reusable_verification(evidence,'b'*40))
        self.assertFalse(m.reusable_verification({'candidate':candidate},candidate))
        for key,value in [('schema',2),('candidate','b'*40),('suite','partial'),('result','failure')]:
            altered={**evidence,'verification':{**evidence['verification'],key:value}}
            self.assertFalse(m.reusable_verification(altered,candidate))

    def test_reuse_flag_comes_from_verified_plan_not_request(self):
        with tempfile.TemporaryDirectory() as d:
            root=Path(d);request=self.request();request['verified']=True
            m.write(root/'request.json',request);m.write(root/'selection.json',[])
            with patch.object(m,'artifact') as verified_artifact,patch.object(m,'output') as out:
                m.fetch_plan('12','0',d)
            verified_artifact.assert_called_once_with('12','release-plan',root,'.github/workflows/livepalmes-production-preflight.yml')
            self.assertEqual(out.call_args.kwargs['verified'],'false')
            m.write(root/'test-proof.json',{'candidate':request['candidate'],'verification':{'schema':1,'candidate':request['candidate'],'suite':'verify-livepalmes','result':'success'}})
            with patch.object(m,'artifact'),patch.object(m,'output') as out:
                m.fetch_plan('12','0',d)
            self.assertEqual(out.call_args.kwargs['verified'],'true')

    def function(self, name, commit='b'*40):
        return {'name': 'projects/livepalmes-test/locations/europe-west1/functions/' + name,
                'state': 'ACTIVE', 'commit': commit, 'revision': 'revision-' + name, 'updateTime': 'now'}

    def test_test_selection_reuses_per_function_despite_other_drift(self):
        one, two, nap = [self.function(n) for n in ['one', 'two', 'nap']]
        original = {'hosting': {'version': 'old'}, 'functions': [one, two, nap]}
        state = {'hosting': {'version': 'new'}, 'functions': [one, two, {**nap, 'revision': 'changed'}]}
        with tempfile.TemporaryDirectory() as d:
            root = Path(d)
            m.write(root/'previous-test/test-proof.json', {'state': original})
            with patch.dict(os.environ, {'CANDIDATE_SHA': 'a'*40, 'GITHUB_RUN_ID': '13'}), patch.object(m, 'snapshot', return_value=state), patch.object(m, 'latest_run', return_value=12), patch.object(m, 'artifact'), patch.object(m, 'targeted_test_evidence', return_value=set()), patch.object(m, 'safe_functions', return_value=['one', 'two']), patch.object(m, 'needs_function', side_effect=[True, False]), patch.object(m, 'output'):
                m.test_selection(d, '.')
            self.assertEqual(m.read(root/'test-selection.json'), ['one'])
            state['functions'][1] = {**two, 'revision': 'unproven'}
            with patch.dict(os.environ, {'CANDIDATE_SHA': 'a'*40, 'GITHUB_RUN_ID': '13'}), patch.object(m, 'snapshot', return_value=state), patch.object(m, 'latest_run', return_value=12), patch.object(m, 'artifact'), patch.object(m, 'targeted_test_evidence', return_value=set()), patch.object(m, 'safe_functions', return_value=['one', 'two']), patch.object(m, 'needs_function', return_value=False) as comparisons, patch.object(m, 'output'):
                m.test_selection(d, '.')
            self.assertEqual(m.read(root/'test-selection.json'), ['two'])
            comparisons.assert_called_once_with(one, 'one', 'a'*40, project='livepalmes-test')

    def test_a3_recovery_is_independent_of_legacy_receipt_failure(self):
        one = self.function('getPublicEngagementClubDirectory')
        for proven, changed, allowed in [(True, False, True), (False, False, False), (True, True, False)]:
            with self.subTest(proven=proven, changed=changed), tempfile.TemporaryDirectory() as d:
                m.write(Path(d)/'previous-test/test-proof.json', {'state': {'functions': []}})
                with patch.dict(os.environ, {'CANDIDATE_SHA': 'a'*40, 'GITHUB_RUN_ID': '13', 'HOSTING_ONLY': 'true'}), \
                     patch.object(m, 'snapshot', return_value={'functions': [one]}), patch.object(m, 'latest_run', return_value=12), \
                     patch.object(m, 'artifact'), patch.object(m, 'targeted_test_evidence', side_effect=subprocess.CalledProcessError(128, ['git', 'merge-base'])), \
                     patch.object(m, 'public_access_recovery_evidence', return_value={one['name']} if proven else set()) as recovery, \
                     patch.object(m, 'safe_functions', return_value=['getPublicEngagementClubDirectory']), patch.object(m, 'needs_function', return_value=changed), patch.object(m, 'output') as output:
                    if allowed:
                        m.test_selection(d, '.')
                        output.assert_called_once_with(backend='false')
                    else:
                        with self.assertRaisesRegex(ValueError, 'Hosting seul refuse'):
                            m.test_selection(d, '.')
                    recovery.assert_called_once()

    def test_a5_receipt_survives_legacy_failure_but_still_needs_equivalence(self):
        one = self.function('verifyPin')
        for proven, changed, allowed in [(True, False, True), (False, False, False), (True, True, False)]:
            with self.subTest(proven=proven, changed=changed), tempfile.TemporaryDirectory() as d:
                m.write(Path(d)/'previous-test/test-proof.json', {'state': {'functions': []}})
                with patch.dict(os.environ, {'CANDIDATE_SHA': 'a'*40, 'GITHUB_RUN_ID': '13', 'HOSTING_ONLY': 'true'}), \
                     patch.object(m, 'snapshot', return_value={'functions': [one]}), patch.object(m, 'latest_run', return_value=12), \
                     patch.object(m, 'artifact'), patch.object(m, 'targeted_test_evidence', side_effect=subprocess.CalledProcessError(128, ['git', 'merge-base'])), \
                     patch.object(m, 'a5_retirement_test_evidence', return_value={one['name']} if proven else set()) as evidence, \
                     patch.object(m, 'safe_functions', return_value=['verifyPin']), patch.object(m, 'needs_function', return_value=changed), patch.object(m, 'output') as output:
                    if allowed:
                        m.test_selection(d, '.')
                        output.assert_called_once_with(backend='false')
                    else:
                        with self.assertRaisesRegex(ValueError, 'Hosting seul refuse'):
                            m.test_selection(d, '.')
                    evidence.assert_called_once()

    def test_hosting_only_requires_proven_equivalent_backend(self):
        one = self.function('one')
        for proven, changed, allowed in [(True, False, True), (True, True, False), (False, False, False)]:
            with self.subTest(proven=proven, changed=changed), tempfile.TemporaryDirectory() as d:
                m.write(Path(d)/'previous-test/test-proof.json', {'state': {'functions': [one] if proven else []}})
                with patch.dict(os.environ, {'CANDIDATE_SHA': 'a'*40, 'GITHUB_RUN_ID': '13', 'HOSTING_ONLY': 'true'}), patch.object(m, 'snapshot', return_value={'functions': [one]}), patch.object(m, 'latest_run', return_value=12), patch.object(m, 'artifact'), patch.object(m, 'targeted_test_evidence', return_value=set()), patch.object(m, 'safe_functions', return_value=['one']), patch.object(m, 'needs_function', return_value=changed), patch.object(m, 'output') as output:
                    if allowed:
                        m.test_selection(d, '.')
                        output.assert_called_once_with(backend='false')
                    else:
                        with self.assertRaisesRegex(ValueError, 'Hosting seul refuse'):
                            m.test_selection(d, '.')
                        output.assert_not_called()
        workflow=(Path(__file__).parents[1]/'.github/workflows/livepalmes-test-common.yml').read_text(encoding='utf-8')
        self.assertIn('HOSTING_ONLY: ${{ inputs.hosting_only }}', workflow)
        selection = workflow.index('    - name: Selectionner les Functions TEST reellement differentes')
        prepare = workflow.index('    - name: Preparer le backend TEST')
        self.assertNotIn('HOSTING_ONLY:', workflow[:selection])
        self.assertIn('HOSTING_ONLY: ${{ inputs.hosting_only }}', workflow[selection:prepare])
        self.assertEqual(workflow.count("steps.selection.outputs.backend == 'true' && !inputs.verification_only && !inputs.hosting_only"), 3)

    def test_targeted_proof_restores_only_exact_live_revision(self):
        one, two = self.function('one'), self.function('two')
        with tempfile.TemporaryDirectory() as d:
            root = Path(d)
            m.write(root/'backend-12/test-backend-proof.json', {'schema': 1, 'candidate': 'b'*40, 'state': {'functions': [one, two]}})
            runs = {'workflow_runs': [{'id': 12, 'head_sha': 'b'*40, 'status': 'completed', 'conclusion': 'success', 'run_attempt': 1}]}
            current = {'functions': [one, {**two, 'revision': 'changed'}]}
            with patch.dict(os.environ, {'GITHUB_REPOSITORY': 'owner/repo'}), patch.object(m, 'gh', return_value=runs), patch.object(m, 'artifact', return_value={'head_sha': 'b'*40}):
                self.assertEqual(m.targeted_test_evidence(root, current), {one['name']})
                m.write(root/'backend-12/test-backend-proof.json', {'schema': 1, 'candidate': 'c'*40, 'state': {'functions': [one]}})
                self.assertEqual(m.targeted_test_evidence(root, current), set())

    def test_unknown_proof_republishes_only_unknown_functions(self):
        one, two = self.function('one'), self.function('two')
        with tempfile.TemporaryDirectory() as d:
            with patch.dict(os.environ, {'CANDIDATE_SHA': 'a'*40, 'GITHUB_RUN_ID': '13'}), patch.object(m, 'snapshot', return_value={'functions': [one, two]}), patch.object(m, 'latest_run', side_effect=ValueError('absent')), patch.object(m, 'targeted_test_evidence', return_value={one['name']}), patch.object(m, 'safe_functions', return_value=['one', 'two']), patch.object(m, 'needs_function', return_value=False), patch.object(m, 'output'):
                m.test_selection(d, '.')
            self.assertEqual(m.read(Path(d)/'test-selection.json'), ['two'])

    def test_targeted_proof_requires_active_labelled_revision(self):
        one = self.function('one', 'a'*40)
        with tempfile.TemporaryDirectory() as d:
            root = Path(d); (root/'selector').write_text('one')
            with patch.dict(os.environ, {'TARGET_FIREBASE_PROJECT': 'livepalmes-test', 'CANDIDATE_SHA': 'a'*40}), patch.object(m, 'snapshot', return_value={'functions': [one]}):
                m.backend_proof(root/'proof', root/'selector')
                self.assertEqual(m.read(root/'proof/test-backend-proof.json')['state']['functions'], [one])
            for bad in [{**one, 'state': 'FAILED'}, {**one, 'commit': 'b'*40}, {**one, 'revision': None}]:
                with patch.dict(os.environ, {'TARGET_FIREBASE_PROJECT': 'livepalmes-test', 'CANDIDATE_SHA': 'a'*40}), patch.object(m, 'snapshot', return_value={'functions': [bad]}), self.assertRaises(ValueError):
                    m.backend_proof(root/'proof', root/'selector')

    def test_partial_or_failed_targeted_runs_cannot_prove_revisions(self):
        one = self.function('one')
        for status, conclusion, attempt in [('in_progress', None, 1), ('completed', 'failure', 1), ('completed', 'success', 2)]:
            with patch.dict(os.environ, {'GITHUB_REPOSITORY': 'owner/repo'}), patch.object(m, 'gh', return_value={'workflow_runs': [{'id': 12, 'head_sha': 'b'*40, 'status': status, 'conclusion': conclusion, 'run_attempt': attempt}]}), patch.object(m, 'artifact') as artifact:
                self.assertEqual(m.targeted_test_evidence('.', {'functions': [one]}), set())
                artifact.assert_not_called()
    def test_workflow_keeps_only_writer_behind_approval(self):
        workflows=Path(__file__).parents[1]/'.github/workflows'
        preflight=(workflows/'livepalmes-production-preflight.yml').read_text()
        release=(workflows/'livepalmes-production-release.yml').read_text()
        self.assertNotIn('environment: production',preflight)
        self.assertNotIn('FIREBASE_SERVICE_ACCOUNT',preflight)
        self.assertNotIn('google-github-actions',preflight)
        self.assertIn('environment: production',release)
        self.assertLess(release.index('Relire TEST avant toute ecriture PROD'),release.index('Sauvegarder le code PROD'))
        self.assertLess(release.index('Verifier que PROD correspond encore au bilan'),release.index('Publier les Functions'))

    def test_targeted_workflow_records_labels_before_deploy_and_proof_after(self):
        workflow=(Path(__file__).parents[1]/'.github/workflows/livepalmes-test-backend.yml').read_text(encoding='utf-8')
        self.assertLess(workflow.index('Attester le commit'), workflow.index('Dry-run des index'))
        self.assertLess(workflow.index('Déployer uniquement les Functions'), workflow.index('Conserver les revisions'))
        self.assertIn('livepalmes-commit', workflow)
        self.assertIn('test-backend-proof', workflow)
        self.assertIn("inputs.lot != 'bootstrap' && github.ref == 'refs/heads/main'", workflow)

    def test_production_evidence_preserves_unselected_commit(self):
        with tempfile.TemporaryDirectory() as d:
            root=Path(d)
            before=[{'name':'functions/one','commit':'b'*40},{'name':'functions/two','commit':'c'*40}]
            m.write(root/'production-plan/request.json',{'candidate':'a'*40})
            m.write(root/'production-plan/prod-before.json',{'functions':before})
            m.write(root/'production-plan/selection.json',['one'])
            m.write(root/'production-state/production-after.json',{'candidate':'a'*40,'errors':[], 'functions':[{'name':f['name'],'state':'ACTIVE','revision':'r','updateTime':'now'} for f in before]})
            m.write(root/'production-hosting/production-hosting-after.json',{'name':'release','version':'version'})
            with patch.object(m,'latest_run',return_value=12),patch.object(m,'artifact'),patch.object(m,'snapshot') as google:
                result=m.production_evidence(root);google.assert_not_called()
            self.assertEqual([f['commit'] for f in result['functions']],['a'*40,'c'*40])
            self.assertEqual(result['hosting']['message'],'LivePalmes '+'a'*40+' run 12')

    def test_freeze_reduces_only_functions_with_equal_code(self):
        with tempfile.TemporaryDirectory() as d:
            root=Path(d);r=self.request();m.write(root/'request.json',r);m.write(root/'selection.json',['one','two'])
            state={'hosting':{'version':r['productionHosting'],'message':'LivePalmes '+r['productionCommit']+' run 12'},'functions':[{'name':'functions/one'},{'name':'functions/two'}]}
            r['excludedBackendEvidence']={};m.write(root/'request.json',r)
            with patch.object(m,'production_evidence',return_value=state),patch.object(m,'needs_function',side_effect=[False,True]),patch.object(m,'verify_excluded_backend') as review,patch.dict(os.environ,{'GITHUB_STEP_SUMMARY':str(root/'summary')}):
                m.freeze_plan(root,evidence=True)
                review.assert_called_once_with(root,state,['two'])
            self.assertEqual(m.read(root/'selection.json'),['two'])

    def test_unchanged_backend_can_keep_older_commit(self):
        fn={'state':'ACTIVE','commit':'b'*40}
        with patch.object(m,'production_selection_fingerprints',return_value={'one':'same'}):
            self.assertFalse(m.needs_function(fn,'one','a'*40))
        with patch.object(m,'production_selection_fingerprints',side_effect=[{'one':'old'},{'one':'new'}]):
            self.assertTrue(m.needs_function(fn,'one','a'*40))
        self.assertTrue(m.needs_function({'state':'FAILED'},'one','a'*40))
        self.assertTrue(m.needs_function({'state':'ACTIVE','commit':None},'one','a'*40))

    def test_selection_comparison_is_separate_for_test_and_production(self):
        fn = {'state': 'ACTIVE', 'commit': 'b'*40}
        with patch.object(m, 'production_selection_fingerprints', side_effect=[{'one':'old'}, {'one':'new'}]) as prod, patch.object(m, 'test_backend_fingerprints', return_value={'one':'same'}) as test:
            self.assertTrue(m.needs_function(fn, 'one', 'a'*40))
            self.assertFalse(m.needs_function(fn, 'one', 'a'*40, project='livepalmes-test'))
            self.assertEqual(prod.call_count, 2)
            self.assertEqual(test.call_count, 2)
        with patch.object(m, 'test_backend_fingerprints', side_effect=ValueError('Unknown origin')):
            self.assertTrue(m.needs_function(fn, 'one', 'a'*40, project='livepalmes-test'))
        with self.assertRaises(ValueError):
            m.needs_function(fn, 'one', 'a'*40, project='other')

    def test_production_selection_never_guesses_unknown_or_missing_sources(self):
        fn = {'state': 'ACTIVE', 'commit': 'b'*40}
        with patch.object(m, 'production_selection_fingerprints', side_effect=ValueError('Unknown origin')):
            self.assertTrue(m.needs_function(fn, 'one', 'a'*40))
        with patch.object(m, 'production_selection_fingerprints', side_effect=[{'one':'same'}, {}]), self.assertRaisesRegex(ValueError, 'Export candidat absent'):
            m.needs_function(fn, 'one', 'a'*40)
        with patch.object(m, 'production_selection_fingerprints', side_effect=[{'one':'same'}, ValueError('Bad candidate')]), self.assertRaisesRegex(ValueError, 'Bad candidate'):
            m.needs_function(fn, 'one', 'a'*40)

    def test_legacy_authorization_fingerprints_are_not_selection_hashes(self):
        m.backend_fingerprints.cache_clear()
        with patch.object(m, 'run', return_value='{"functions":{"one":"legacy"}}') as command, patch.object(m.history_provenance, 'exists', return_value=True), \
                patch.object(m, 'history_identity_fingerprint', return_value={}), \
                patch.object(m, 'production_selection_fingerprints') as selection:
            self.assertEqual(m.backend_fingerprints('a'*40), {'one':'legacy'})
            self.assertIn('release-function-fingerprints.js', command.call_args.args[0][1])
            selection.assert_not_called()
        m.backend_fingerprints.cache_clear()

    def test_preflight_validates_test_revision_with_test_comparator(self):
        with tempfile.TemporaryDirectory() as d:
            root = Path(d); request = self.request()
            m.write(root/'request.json', request); m.write(root/'paths.json', ['functions/index.js'])
            m.write(root/'test-proof.json', {'state': {'functions': [{'name':'functions/one'}]}})
            with patch.object(m, 'validate_request', return_value=True), patch.object(m, 'safe_functions', return_value=['one']), patch.object(m, 'needs_function', return_value=False) as compare:
                m.prepare_selection(root, '.')
                compare.assert_called_once_with({'name':'functions/one'}, 'one', request['candidate'], project='livepalmes-test')
                self.assertEqual(m.read(root/'selection.json'), ['one'])

    def test_readonly_plan_never_calls_google(self):
        with tempfile.TemporaryDirectory() as d:
            r=self.request();m.write(Path(d)/'request.json',r)
            m.write(Path(d)/'test/test-proof.json',{'candidate':r['candidate'],'state':{'revision':'published'}})
            with patch.object(m,'artifact',return_value={'head_sha':r['candidate']}),patch.object(m,'snapshot') as google:
                m.verify_test(d,live=False);google.assert_not_called()

    def test_verification_only_plan_cannot_publish(self):
        with tempfile.TemporaryDirectory() as d:
            r=self.request();r['verificationOnly']=True;m.write(Path(d)/'request.json',r)
            with patch.object(m,'artifact'),self.assertRaisesRegex(ValueError,'publication interdite'):
                m.fetch_plan('12','0',d)

    def test_latest_failed_production_does_not_use_older_success(self):
        with patch.dict(os.environ,{'GITHUB_REPOSITORY':'owner/repo'}),patch.object(m,'gh',return_value={'workflow_runs':[{'id':2,'status':'completed','conclusion':'failure'},{'id':1,'status':'completed','conclusion':'success'}]}),self.assertRaises(ValueError):
            m.latest_run('livepalmes-production-release.yml')

    def test_coordination_without_deployment_does_not_hide_previous_exact_proof(self):
        runs = [{'id': 2, 'status': 'completed', 'conclusion': 'success'},
                {'id': 1, 'status': 'completed', 'conclusion': 'success'}]
        responses = [{'workflow_runs': runs}, {'jobs': [{'name': 'test', 'conclusion': 'skipped'}]},
                     {'jobs': [{'name': 'test', 'conclusion': 'success'}]}]
        with patch.dict(os.environ, {'GITHUB_REPOSITORY': 'owner/repo'}), patch.object(m, 'gh', side_effect=responses):
            self.assertEqual(m.latest_run('livepalmes-test-common.yml', reuse_revisions=True), 1)

    def test_test_diagnostic_does_not_replace_deployment_proof(self):
        with patch.dict(os.environ,{'GITHUB_REPOSITORY':'owner/repo'}),patch.object(m,'gh',return_value={'workflow_runs':[{'id':2,'display_title':'Verification TEST sans deploiement','status':'completed','conclusion':'success'},{'id':1,'status':'completed','conclusion':'success'}]}):
            self.assertEqual(m.latest_run('livepalmes-test-common.yml'),1)

    def test_cancelled_test_reuses_earlier_reference_only(self):
        runs = [{'id': 3, 'status': 'completed', 'conclusion': 'cancelled'},
                {'id': 2, 'status': 'completed', 'conclusion': 'cancelled'},
                {'id': 1, 'status': 'completed', 'conclusion': 'success'}]
        with patch.dict(os.environ, {'GITHUB_REPOSITORY': 'owner/repo'}), patch.object(m, 'gh', return_value={'workflow_runs': runs}):
            self.assertEqual(m.latest_run('livepalmes-test-common.yml'), 1)
            with self.assertRaises(ValueError):
                m.latest_run('livepalmes-production-release.yml')
        with patch.dict(os.environ, {'GITHUB_REPOSITORY': 'owner/repo'}), patch.object(m, 'gh', return_value={'workflow_runs': runs[:2]}), self.assertRaises(ValueError):
            m.latest_run('livepalmes-test-common.yml')

    def test_failed_or_running_test_is_not_skipped(self):
        for status, conclusion in [('completed', 'failure'), ('in_progress', None)]:
            runs = [{'id': 2, 'status': status, 'conclusion': conclusion},
                    {'id': 1, 'status': 'completed', 'conclusion': 'success'}]
            with self.subTest(status=status), patch.dict(os.environ, {'GITHUB_REPOSITORY': 'owner/repo'}), patch.object(m, 'gh', return_value={'workflow_runs': runs}), self.assertRaises(ValueError):
                m.latest_run('livepalmes-test-common.yml')

    def test_cancelled_partial_deployment_does_not_prove_changed_revision(self):
        one, two = self.function('one'), self.function('two')
        proof = {'state': {'functions': [one, two]}}
        current = {'functions': [one, {**two, 'revision': 'cancelled-partial-update'}]}
        self.assertEqual(m.matching_functions(proof, current), {one['name']})

    def test_revision_evidence_reuses_success_without_trusting_failed_or_running_run(self):
        runs = [{'id': 3, 'status': 'in_progress', 'conclusion': None},
                {'id': 2, 'status': 'completed', 'conclusion': 'failure'},
                {'id': 1, 'status': 'completed', 'conclusion': 'success'}]
        with patch.dict(os.environ, {'GITHUB_REPOSITORY': 'owner/repo'}), patch.object(m, 'gh', return_value={'workflow_runs': runs}):
            self.assertEqual(m.latest_run('livepalmes-test-common.yml', reuse_revisions=True), 1)
            with self.assertRaises(ValueError):
                m.latest_run('livepalmes-test-common.yml')
            with self.assertRaises(ValueError):
                m.latest_run('livepalmes-production-release.yml', reuse_revisions=True)
        with patch.dict(os.environ, {'GITHUB_REPOSITORY': 'owner/repo'}), patch.object(m, 'gh', return_value={'workflow_runs': runs[:2]}), self.assertRaises(ValueError):
            m.latest_run('livepalmes-test-common.yml', reuse_revisions=True)
        one = self.function('one')
        proof = {'state': {'functions': [one]}}
        for field, value in [('revision', 'partial'), ('updateTime', 'later'), ('commit', 'c'*40), ('state', 'FAILED')]:
            self.assertEqual(m.matching_functions(proof, {'functions': [{**one, field: value}]}), set())

    def test_unselected_test_change_blocks_hosting(self):
        with tempfile.TemporaryDirectory() as d:
            f={'name':'projects/livepalmes-test/locations/europe-west1/functions/one','revision':'old'}
            m.write(Path(d)/'test-before.json',{'functions':[f]});m.write(Path(d)/'test-selection.json',[])
            with patch.object(m,'snapshot',return_value={'functions':[{**f,'revision':'unexpected'}]}),self.assertRaisesRegex(ValueError,'non selectionnee'):
                m.check_test(d,'.')

    def test_read_only_checks_existing_snapshots_for_hosting_and_all_functions_drift(self):
        one = self.function('one')
        before = {'hosting': {'version': 'unchanged-version'}, 'functions': [one]}
        for mode, changed, error in [
                ('true', before, None),
                ('true', {**before, 'hosting': {'version': 'unexpected'}}, 'Hosting TEST modifie'),
                ('true', {**before, 'functions': [{**one, 'revision': 'unexpected'}]}, 'Functions TEST modifiees'),
                ('false', {**before, 'hosting': {'version': 'published'}, 'functions': [{**one, 'revision': 'published'}]}, None)]:
            with self.subTest(mode=mode, error=error), tempfile.TemporaryDirectory() as directory:
                m.write(Path(directory)/'test-before.json', before)
                m.write(Path(directory)/'test-selection.json', ['one'])
                with patch.dict(os.environ, {'TEST_VERIFICATION_ONLY': mode, 'CANDIDATE_SHA': 'a'*40}), \
                        patch.object(m, 'snapshot', return_value=changed) as snapshot, \
                        patch.object(m, 'safe_functions', return_value=['one']), \
                        patch.object(m, 'needs_function', return_value=False):
                    if error:
                        with self.assertRaisesRegex(ValueError, error):
                            m.check_test(directory, '.')
                    else:
                        m.check_test(directory, '.')
                    snapshot.assert_called_once_with('livepalmes-test')

    def test_pdf_extension_needs_specific_approval_and_exact_pair(self):
        for names, approval in [(['sendEmails'], 'accord'), (['closeDueEngagementCompetitions'], 'accord'), (list(m.PDF_FUNCTIONS), '')]:
            with self.assertRaises(ValueError):
                m.approved_pdf_functions({'additionalPdfFunctions': names, 'additionalPdfApproval': approval})
        self.assertEqual(set(m.approved_pdf_functions({'additionalPdfFunctions': list(m.PDF_FUNCTIONS), 'additionalPdfApproval': 'Antoine, Infra 25 septembre'})), m.PDF_FUNCTIONS)
    def test_dtn_extension_requires_exact_pair_and_approval(self):
        names = sorted(m.DTN_FUNCTIONS)
        for value in [{'additionalDtnFunctions': names},
                      {'additionalDtnFunctions': names[:1], 'additionalDtnApproval': 'accord'},
                      {'additionalDtnFunctions': names + names, 'additionalDtnApproval': 'accord'},
                      {'additionalDtnFunctions': ['sendEmails'], 'additionalDtnApproval': 'accord'}]:
            with self.assertRaises(ValueError):
                m.approved_extra_functions(value)
        self.assertEqual(m.approved_extra_functions({'additionalDtnFunctions': names, 'additionalDtnApproval': 'Antoine 30 septembre 22:55'}), names)
        self.assertEqual(m.approved_extra_functions({}), [])

    def test_dtn_offline_proof_must_match_exact_candidate_and_suite(self):
        with tempfile.TemporaryDirectory() as d:
            root = Path(d)
            request = self.request()
            request.update(additionalDtnFunctions=sorted(m.DTN_FUNCTIONS), additionalDtnApproval='Antoine 30 septembre')
            m.write(root/'request.json', request)
            m.write(root/'paths.json', ['functions/index.js'])
            proof = {'state': {'functions': []}, 'dtnExtensionVerification': {
                'schema': 1, 'candidate': request['candidate'], 'suite': 'dtn-shared-invalidation',
                'mode': 'offline-no-invocation', 'result': 'success', 'functions': sorted(m.DTN_FUNCTIONS)}}
            with patch.object(m, 'validate_request', return_value=True), patch.object(m, 'safe_functions', side_effect=lambda _: []):
                m.write(root/'test-proof.json', proof)
                m.prepare_selection(root, '.')
                self.assertEqual(m.read(root/'selection.json'), sorted(m.DTN_FUNCTIONS))
                for key, value in [('candidate', 'c'*40), ('result', 'failure'), ('suite', 'other')]:
                    altered = {**proof, 'dtnExtensionVerification': {**proof['dtnExtensionVerification'], key: value}}
                    m.write(root/'test-proof.json', altered)
                    with self.assertRaisesRegex(ValueError, 'Preuve'):
                        m.prepare_selection(root, '.')

    def test_test_staging_respects_external_destination(self):
        with tempfile.TemporaryDirectory() as d:
            candidate=Path(d)/'candidate'; candidate.mkdir()
            destination=Path(d)/'.firebase-test-functions'
            (destination/'functions').mkdir(parents=True)
            (destination/'functions/index.js').write_text('exports.example = {};')
            with patch.object(m.subprocess,'run') as command:
                m.stage(str(candidate),'livepalmes-test',str(destination),'a'*40)
            self.assertEqual(Path(command.call_args.args[0][-1]),destination)
            self.assertFalse((candidate/'.firebase-test-functions').exists())
            self.assertIn('livepalmes-commit',(destination/'functions/index.js').read_text())
    def request(self):
        return {'schema':1,'candidate':'a'*40,'productionCommit':'b'*40,'productionHosting':'sites/livepalmes/versions/example','testRun':12,'changes':[{'title':'Affichage','status':'validated','validation':'Antoine, retour sur le commit teste','paths':['portail.html']}]}
    def test_ui_does_not_select_backend(self):
        self.assertFalse(m.validate_request(self.request(),['portail.html','docs/example.md']))
    def test_unvalidated_work_blocks_release(self):
        value=self.request();value['changes'][0]['status']='in-progress'
        with self.assertRaises(ValueError):m.validate_request(value,['portail.html'])
    def test_unlisted_application_change_blocks_release(self):
        with self.assertRaises(ValueError):m.validate_request(self.request(),['portail.html','assets/extra.js'])
    def test_rules_indexes_and_data_need_separate_authorization(self):
        for path in ['firestore.rules','firestore.indexes.json','firebase.json','performances/public/data/records-data.js','archives/result.json']:
            with self.subTest(path=path),self.assertRaises(ValueError):m.classify([path])
    def test_server_home_routing_is_exact_explicit_and_test_only(self):
        before={'hosting':{'public':'.','ignore':['docs/**'],'rewrites':[]},'functions':{'source':'functions'}}
        after=json.loads(json.dumps(before))
        after['hosting']['ignore'].insert(0,'index.html')
        after['hosting']['rewrites']=[{'source':p,'function':{'functionId':'readNapPublicSwimmer','region':'europe-west1'}} for p in ('/','/index.html')]
        m.server_home_routing_only(before,after)
        for mutation in ('wildcard','function','ignore','rules'):
            altered=json.loads(json.dumps(after))
            if mutation=='wildcard':altered['hosting']['rewrites'][0]['source']='**'
            elif mutation=='function':altered['hosting']['rewrites'][0]['function']['functionId']='other'
            elif mutation=='ignore':altered['hosting']['ignore'].append('portail.html')
            else:altered['firestore']={'rules':'other.rules'}
            with self.subTest(mutation=mutation),self.assertRaises(ValueError):m.server_home_routing_only(before,altered)
        with patch.object(m,'ignored_top_paths',return_value=[]),patch.object(m,'git',side_effect=lambda *args:json.dumps(after if args[1]=='HEAD:firebase.json' else before)),patch.dict(os.environ,{'TARGET_FIREBASE_PROJECT':'livepalmes-test','BASE_SHA':'a'*40}):
            with self.assertRaises(ValueError):m.classify_test(['firebase.json'])
            self.assertEqual(m.classify_test(['firebase.json'],approved_home_routing=True),([],False))
            with self.assertRaises(ValueError):m.classify_test(['firebase.json','firestore.rules'],approved_home_routing=True)
            with patch.dict(os.environ,{'TARGET_FIREBASE_PROJECT':'livepalmes'}),self.assertRaises(ValueError):m.classify_test(['firebase.json'],approved_home_routing=True)
            with self.assertRaises(ValueError):m.classify(['firebase.json'])
    def test_production_home_routing_is_pinned_and_covered(self):
        import copy
        value = self.request()
        value.update(candidate='25ac21b69c8fd09c44399f1f65b3bd4e6a0e58bd',
                     productionCommit='ac78b50759ca209cddaa15d374eb5e01dd926268',
                     productionHomeRouting={'approval':'Antoine, preparation seulement, 19 octobre'},
                     additionalPublicNapFunctions=['readNapPublicSwimmer'],
                     additionalPublicNapApproval='Lecteur accueil valide sur TEST',
                     initialAutomaticMailEnabled=False,
                     excludedBackendReview='Revue requise',
                     excludedBackendEvidence={'schema':1,'candidate':'25ac21b69c8fd09c44399f1f65b3bd4e6a0e58bd',
                         'productionRun':38468987195,'suite':'retained-calendar-consumers-v1','functions':[]})
        before={'hosting':{'public':'.','ignore':[],'rewrites':[]}}
        after=copy.deepcopy(before)
        after['hosting']['ignore']=['index.html']
        after['hosting']['rewrites']=[{'source':p,'function':{'functionId':'readNapPublicSwimmer','region':'europe-west1'}} for p in ('/','/index.html')]
        def read_config(*args):
            return json.dumps(before if args[1].startswith(value['productionCommit']) else after)
        with patch.object(m,'git',side_effect=read_config),patch.object(m,'ignored_top_paths',return_value=[]):
            with self.assertRaises(ValueError):m.validate_request(value,['portail.html','firebase.json'])
            value['changes'][0]['paths'].append('firebase.json')
            self.assertTrue(m.validate_request(value,['portail.html','firebase.json']))
            for mutation in ('candidate','base','approval','reader','rules','configuration'):
                changed=copy.deepcopy(value)
                if mutation=='candidate':changed['candidate']='c'*40
                elif mutation=='base':changed['productionCommit']='d'*40
                elif mutation=='approval':changed['productionHomeRouting']['approval']=''
                elif mutation=='reader':changed['additionalPublicNapFunctions']=[]
                elif mutation=='configuration':after['hosting']['ignore'].append('portail.html')
                with self.subTest(mutation=mutation),self.assertRaises(ValueError), \
                     patch.object(m.subprocess,'check_output',side_effect=historical_output):
                    m.validate_request(changed,['portail.html','firebase.json']+(['firestore.rules'] if mutation=='rules' else []))
        with self.assertRaises(ValueError):m.classify(['firebase.json'])

    def test_test_top_exception_is_explicit_exact_and_test_only(self):
        with patch.object(m, 'ignored_top_paths', return_value=[]):
            paths=list(m.TEST_TOP_FILES)
            with self.assertRaises(ValueError):m.classify_test(paths)
            with patch.object(m,'git',side_effect=lambda *args:m.TEST_TOP_FILES[args[1][5:]]):
                self.assertEqual(m.classify_test(paths,True),([],False))
                with self.assertRaises(ValueError):m.classify_test(paths+['firebase.json'],True)
            with patch.object(m,'git',return_value='changed'),self.assertRaises(ValueError):
                m.classify_test(paths,True)
            with self.assertRaises(ValueError):m.classify(paths)

    def test_backend_requires_review_of_excluded_functions(self):
        value=self.request();value['changes'][0]['paths']=['functions/index.js']
        with self.assertRaises(ValueError):m.validate_request(value,['functions/index.js'])
        value['excludedBackendReview']='Analyse des fonctions de mail et schedulers : aucun changement a publier'
        with self.assertRaises(ValueError):m.validate_request(value,['functions/index.js'])
        value['excludedBackendEvidence']={'schema':1,'candidate':value['candidate'],'productionRun':12,
            'suite':'retained-calendar-consumers-v1','functions':[]}
        self.assertTrue(m.validate_request(value,['functions/index.js']))
    def test_changed_production_blocks_publication(self):
        with tempfile.TemporaryDirectory() as d:
            m.write(Path(d)/'prod-before.json',{'version':'old'})
            with patch.object(m,'snapshot',return_value={'version':'new'}),self.assertRaises(ValueError):m.compare_prod(d)
    def test_wrong_test_commit_blocks_plan(self):
        with tempfile.TemporaryDirectory() as d:
            r=self.request();m.write(Path(d)/'request.json',r)
            m.write(Path(d)/'test/test-proof.json',{'candidate':'c'*40,'state':{}})
            with patch.object(m,'artifact',return_value={'head_sha':'a'*40}),self.assertRaises(ValueError):m.verify_test(d)
    def test_changed_test_snapshot_blocks_plan(self):
        with tempfile.TemporaryDirectory() as d:
            r=self.request();m.write(Path(d)/'request.json',r)
            m.write(Path(d)/'test/test-proof.json',{'candidate':'a'*40,'state':{'revision':'old'}})
            with patch.object(m,'artifact',return_value={'head_sha':'a'*40}),patch.object(m,'snapshot',return_value={'revision':'new'}),self.assertRaises(ValueError):m.verify_test(d)
    def test_cli_zero_with_missing_function_is_failure(self):
        with tempfile.TemporaryDirectory() as d:
            m.write(Path(d)/'selection.json',['one']);m.write(Path(d)/'credentials.json',{'project_id':'livepalmes'})
            with patch.dict(os.environ,{'GOOGLE_APPLICATION_CREDENTIALS':str(Path(d)/'credentials.json'),'CANDIDATE_SHA':'a'*40}),patch.object(m,'safe_functions',return_value=['one']),patch.object(m.subprocess,'run') as command,patch.object(m,'snapshot',return_value={'functions':[]}),patch.object(m.time,'sleep'),self.assertRaises(ValueError):
                m.deploy_batches('livepalmes',d,d,str(Path(d)/'selection.json'),False)
            self.assertEqual(command.call_count,1)
    def test_batches_limited_to_ten_and_exclude_unsafe_functions(self):
        names=['fn'+str(i) for i in range(23)]
        with tempfile.TemporaryDirectory() as d:
            m.write(Path(d)/'selection.json',names);m.write(Path(d)/'credentials.json',{'project_id':'livepalmes'})
            with patch.dict(os.environ,{'GOOGLE_APPLICATION_CREDENTIALS':str(Path(d)/'credentials.json'),'CANDIDATE_SHA':'a'*40}),patch.object(m,'safe_functions',return_value=names),patch.object(m.subprocess,'run') as command:
                m.deploy_batches('livepalmes',d,d,str(Path(d)/'selection.json'),True)
                self.assertEqual(command.call_count,3)
                for call in command.call_args_list:
                    args=call.args[0];self.assertIn('--dry-run',args)
                    self.assertLessEqual(len(args[args.index('--only')+1].split(',')),10)
            m.write(Path(d)/'selection.json',['sendEmails'])
            with patch.dict(os.environ,{'GOOGLE_APPLICATION_CREDENTIALS':str(Path(d)/'credentials.json')}),patch.object(m,'safe_functions',return_value=names),self.assertRaises(ValueError):
                m.deploy_batches('livepalmes',d,d,str(Path(d)/'selection.json'),False)
    def test_tampered_artifact_not_extracted(self):
        metadata={'id':1,'name':'release-plan','expired':False,'digest':'sha256:'+'0'*64,'workflow_run':{'id':12}}
        responses=[{'status':'completed','head_branch':'main','run_attempt':1},{'artifacts':[metadata]},metadata]
        with tempfile.TemporaryDirectory() as d,patch.dict(os.environ,{'GITHUB_REPOSITORY':'ffessmnap/LivePalmes'}),patch.object(m,'gh',side_effect=responses),patch.object(m.subprocess,'check_output',return_value=b'tampered'),self.assertRaises(ValueError):
            m.artifact(12,'release-plan',d)
    def test_production_functions_unchanged_by_ui_plan(self):
        with tempfile.TemporaryDirectory() as d:
            r=self.request();m.write(Path(d)/'request.json',r);m.write(Path(d)/'paths.json',['portail.html'])
            with patch.object(m,'safe_functions') as backend:
                m.prepare_selection(d,'.');backend.assert_not_called()
            self.assertEqual(m.read(Path(d)/'selection.json'),[])

class RecordsCleanupTests(unittest.TestCase):
    def fixtures(self, exists=False, drift=False, dependent=False):
        header={'source':'/'+m.RECORDS_STATIC_PATH,'headers':[{'key':'Cache-Control','value':'public, max-age=300, stale-while-revalidate=86400'}]}
        before={'hosting':{'public':'.','ignore':['secret'],'headers':[header]}}
        after={'hosting':{'public':'.','ignore':['secret'],'headers':[]}}
        if drift: after['hosting']['ignore']=[]
        def fake(*args):
            if args[0]=='ls-tree':return 'blob exists' if exists else ''
            if args[1]==m.RECORDS_CLEANUP_BASE+':firebase.json':return json.dumps(before)
            if args[1]=='HEAD:firebase.json':return json.dumps(after)
            return 'data/records-data.js' if dependent else '<html></html>'
        return fake
    def test_exact_removal_test_only(self):
        paths=['firebase.json',m.RECORDS_STATIC_PATH]
        with patch.object(m,'git',side_effect=self.fixtures()):
            self.assertEqual(m.classify_test(paths,False,True),([],False))
        with self.assertRaises(ValueError):m.classify_test(paths)
        with self.assertRaises(ValueError):m.classify(paths)
    def test_replaced_snapshot_other_configuration_or_dependency_refused(self):
        for kwargs in ({'exists':True},{'drift':True},{'dependent':True}):
            with patch.object(m,'git',side_effect=self.fixtures(**kwargs)),self.assertRaises(ValueError):
                m.classify_test(['firebase.json',m.RECORDS_STATIC_PATH],False,True)
    def test_other_generated_file_still_refused(self):
        with patch.object(m,'git',side_effect=self.fixtures()),self.assertRaises(ValueError):
            m.classify_test(['firebase.json',m.RECORDS_STATIC_PATH,'performances/public/data/other.js'],False,True)

class ClubReferenceCleanupTests(unittest.TestCase):
    def fake(self, replacement=False, wrong_blob=False, dependent=False):
        def git(*args):
            if args[0] == 'merge-base':
                return ''
            if args[0] == 'rev-parse':
                name = args[1].split(':', 1)[1]
                return '0'*40 if wrong_blob else m.CLUB_REFERENCE_CLEANUP_FILES[name]
            if args[0] == 'ls-tree':
                return args[-1] if replacement else ''
            if args[0] == 'show':
                return 'club-reference.json' if dependent else 'native club reader'
            raise AssertionError(args)
        return git

    def test_exact_deletion_is_manual_test_only_and_prod_still_refuses(self):
        paths = list(m.CLUB_REFERENCE_CLEANUP_FILES)
        with patch.dict(os.environ, {'TARGET_FIREBASE_PROJECT': 'livepalmes-test'}), patch.object(m, 'git', side_effect=self.fake()):
            self.assertEqual(m.classify_test(paths + ['functions/nap-clubs-by-ids.js'], approved_club_reference_cleanup=True), (['functions/nap-clubs-by-ids.js'], True))
            with self.assertRaises(ValueError):
                m.classify_test(paths)
            with self.assertRaises(ValueError):
                m.classify(paths)
            for extra in ['performances/public/data/other.json', 'firebase.json', 'firestore.rules']:
                with self.subTest(extra=extra), self.assertRaises(ValueError):
                    m.classify_test(paths + [extra], approved_club_reference_cleanup=True)
        with patch.dict(os.environ, {'TARGET_FIREBASE_PROJECT': 'livepalmes'}), patch.object(m, 'git', side_effect=self.fake()), self.assertRaises(ValueError):
            m.classify_test(paths, approved_club_reference_cleanup=True)

    def test_replacement_changed_blob_or_dependency_refused(self):
        for mutation in [{'replacement': True}, {'wrong_blob': True}, {'dependent': True}]:
            with self.subTest(mutation=mutation), patch.dict(os.environ, {'TARGET_FIREBASE_PROJECT': 'livepalmes-test'}), patch.object(m, 'git', side_effect=self.fake(**mutation)), self.assertRaises(ValueError):
                m.classify_test(list(m.CLUB_REFERENCE_CLEANUP_FILES), approved_club_reference_cleanup=True)


class PublicExportCleanupTests(unittest.TestCase):
    def fake(self, replacement=False, config=False, dependent=False, unknown=False):
        def git(*args):
            if args[0]=='ls-tree':
                if args[3]==m.PUBLIC_EXPORT_CLEANUP_BASE:return 'performances/public/data/performance-public/swimmers/a.json\nperformances/public/data/intranap-summary.js'
                return 'unexpected' if replacement else ''
            if args[1].endswith(':firebase.json'):
                return json.dumps({'hosting':{'public':'.','ignore':[] if config and args[1].startswith('HEAD:') else ['historical/**']}})
            return 'intranap-summary.js' if dependent else 'public/reference.js'
        return git
    def test_exact_deletion_and_prod_unchanged(self):
        paths=['performances/public/data/performance-public/swimmers/a.json','performances/public/data/intranap-summary.js']
        with patch.object(m,'git',side_effect=self.fake()):self.assertEqual(m.classify_test(paths,False,False,True),([],False))
        with self.assertRaises(ValueError):m.classify(paths)
        with patch.object(m,'git',side_effect=self.fake()),self.assertRaises(ValueError):m.classify_test(paths)
    def test_replacement_configuration_dependency_or_new_path_refused(self):
        path='performances/public/data/performance-public/swimmers/a.json'
        for kw in ({'replacement':True},{'config':True},{'dependent':True}):
            with patch.object(m,'git',side_effect=self.fake(**kw)),self.assertRaises(ValueError):m.classify_test([path],False,False,True)
        with patch.object(m,'git',side_effect=self.fake()),self.assertRaises(ValueError):m.classify_test([path.replace('a.json','new.json')],False,False,True)
    def test_unrelated_data_still_blocked(self):
        with patch.object(m,'git',side_effect=self.fake()),self.assertRaises(ValueError):m.classify_test(['performances/public/data/other.json'],False,False,True)

if __name__=='__main__':unittest.main()
