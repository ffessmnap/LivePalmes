"""Protected sources/labels-only updates of the two installed Multisport TEST services."""
import importlib.util
import json
import os
import sys
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def load(name):
    spec = importlib.util.spec_from_file_location(name, ROOT/'tools'/name)
    module = importlib.util.module_from_spec(spec);spec.loader.exec_module(module);return module


ms = load('multisport-test-service.py')
configuration = load('standard-source-policy.py').configuration
require, read, write, canonical, sha = ms.require, ms.read, ms.write, ms.canonical, ms.sha
CONFIRMATION = 'livepalmes-test-multisport-sources'
AUTH = ('https://identitytoolkit.googleapis.com/admin/v2/projects/livepalmes-test/config'
        '?fields=name,subtype,authorizedDomains,mfa(state,enabledProviders,providerConfigs(state,totpProviderConfig(adjacentIntervals)))')
PERMISSIONS = ['cloudfunctions.functions.get','cloudfunctions.functions.list','cloudfunctions.functions.update',
               'cloudfunctions.functions.sourceCodeGet','cloudfunctions.functions.sourceCodeSet','cloudfunctions.operations.get','run.services.getIamPolicy']


def context(candidate):
    require(os.environ.get('GITHUB_REPOSITORY') == 'ffessmnap/LivePalmes' and os.environ.get('GITHUB_REF') == 'refs/heads/main'
            and os.environ.get('GITHUB_WORKFLOW_REF') == 'ffessmnap/LivePalmes/'+ms.SOURCES_WORKFLOW+'@refs/heads/main'
            and os.environ.get('GITHUB_RUN_ATTEMPT') == '1' and os.environ.get('GITHUB_SHA') == candidate
            and os.environ.get('CONFIRMATION') == CONFIRMATION, 'Workflow sources hors TEST')


def pack(package, directory, candidate, kind):
    manifest = ms.pack(package,directory,candidate)
    release_kind=ms.source_release_kind()
    manifest['service'] = ms.SOURCE_NAMES[kind];manifest['contractSha256'] = sha(canonical(ms.sources_contract(kind,release_kind)))
    if release_kind!='access':manifest['releaseKind']=release_kind
    write(directory/'source-manifest.json',manifest);return manifest


def check_package(directory,candidate,kind):
    manifest = read(directory/'source-manifest.json');data = (directory/'service.zip').read_bytes()
    release_kind=ms.source_release_kind();keys={'schema','candidate','project','service','contractSha256','sourceSha256','files'}
    if release_kind!='access':keys.add('releaseKind')
    require(set(manifest)==keys and manifest.get('releaseKind','access')==release_kind
            and manifest['schema']==1 and manifest['candidate']==candidate and manifest['project']==ms.PROJECT
            and manifest['service']==ms.SOURCE_NAMES[kind] and manifest['contractSha256']==sha(canonical(ms.sources_contract(kind,release_kind)))
            and manifest['sourceSha256']==sha(data) and manifest['files']==ms.archive_files(data), 'Paquet sources TEST hors contrat')
    chain = read(directory/'chain.json');state,packages,previous_run,previous_kind = ms.sources_chain_state(chain)
    previous_release=chain['steps'][-1].get('releaseKind','access') if chain['steps'] else 'access'
    prior_rank=ms.SOURCE_RELEASE_RANK[previous_release];new_rank=ms.SOURCE_RELEASE_RANK[release_kind]
    require(prior_rank<=new_rank<=prior_rank+1,'Transition de contrat sources non autorisee')
    require(manifest['files'] != packages[kind]['archive']['files'], 'Archive deja installee ; aucune mise a jour necessaire')
    return manifest,data,chain,state,packages[kind],previous_run,previous_kind


def target_runtime(row,kind):
    name=ms.SOURCE_NAMES[kind]
    require(row['name']==ms.PREFIX+name and row['environment']=='GEN_2' and row['state']=='ACTIVE' and not row.get('eventTrigger')
            and row['buildConfig']['runtime']=='nodejs22' and row['buildConfig']['entryPoint']==name
            and row['serviceConfig']['serviceAccountEmail']==ms.contract()['runtimeAccount'], 'Service existant hors contrat')


class Google(ms.Google):
    def __init__(self,kind):
        self.kind=kind;self.name=ms.SOURCE_NAMES[kind];self.target=ms.PREFIX+self.name
        super().__init__()

    def request(self,url,method='GET',body=None):
        patch=ms.API+self.target+'?updateMask=build_config.source,labels'
        run_policies={f'https://run.googleapis.com/v2/projects/{project}/locations/{ms.REGION}/services/{n.lower()}:getIamPolicy'
                      for project in (ms.PROJECT,ms.PROJECT_NUMBER) for n in ms.SOURCE_NAMES.values()}
        account=urllib.parse.quote(ms.contract()['runtimeAccount'],safe='@.')
        act_as=f'https://iam.googleapis.com/v1/projects/{ms.PROJECT}/serviceAccounts/{account}:testIamPermissions'
        allowed=(method=='GET' and (url in (AUTH,ms.SIGNUP_CONFIG) or url in run_policies or url==ms.API+self.target or ms.allowed_api(url,method))) or (
            method=='POST' and url in (ms.API+self.target+':generateDownloadUrl',ms.API+ms.PREFIX.rstrip('/')+':generateUploadUrl',
                       f'https://cloudresourcemanager.googleapis.com/v1/projects/{ms.PROJECT}:testIamPermissions',act_as))
        if method=='PATCH':
            allowed=url==patch and set(body)=={'name','buildConfig','labels'} and body['name']==self.target and set(body['buildConfig'])=={'source'}
        require(allowed,'API hors sources TEST')
        req=urllib.request.Request(url,data=canonical(body) if body is not None else None,method=method,headers={'Authorization':'Bearer '+self.token,'Content-Type':'application/json'})
        try:
            with self.opener.open(req,timeout=60) as response:return json.load(response)
        except urllib.error.HTTPError as error:raise ValueError('API sources TEST HTTP '+str(error.code)) from None

    def qualify(self):
        result=self.request(f'https://cloudresourcemanager.googleapis.com/v1/projects/{ms.PROJECT}:testIamPermissions','POST',{'permissions':PERMISSIONS})
        require(set(PERMISSIONS)<=set(result.get('permissions',[])), 'Permissions update TEST manquantes')
        account=urllib.parse.quote(ms.contract()['runtimeAccount'],safe='@.')
        iam=self.request(f'https://iam.googleapis.com/v1/projects/{ms.PROJECT}/serviceAccounts/{account}:testIamPermissions','POST',{'permissions':['iam.serviceAccounts.actAs']})
        require('iam.serviceAccounts.actAs' in iam.get('permissions',[]),'Identite runtime TEST non utilisable')
        version=self.request(f'https://secretmanager.googleapis.com/v1/projects/{ms.PROJECT}/secrets/{ms.SECRET}/versions/1')
        require(version.get('state')=='ENABLED','Recette version 1 indisponible')

    def observation(self):
        rows,backend=self.snapshot()
        auth=self.request(AUTH);require(auth['name'] in (f'projects/{ms.PROJECT}/config',f'projects/{ms.PROJECT_NUMBER}/config'),'Auth hors TEST')
        auth['authorizedDomains']=sorted(auth.get('authorizedDomains',[]))
        invocations={}
        for kind,name in ms.SOURCE_NAMES.items():
            row=next(r for r in rows if r['name']==ms.PREFIX+name);target_runtime(row,kind)
            service=row['serviceConfig']['service']
            require(service in (f'projects/{ms.PROJECT}/locations/{ms.REGION}/services/{name.lower()}',f'projects/{ms.PROJECT_NUMBER}/locations/{ms.REGION}/services/{name.lower()}'),'Service Run hors contrat')
            policy=self.request('https://run.googleapis.com/v2/'+service+':getIamPolicy')
            require(policy.get('bindings')==[{'role':'roles/run.invoker','members':['allUsers']}],'Invocation modifiee')
            invocations[name]=sha(canonical(policy))
        return rows,{'backend':backend,'authSha256':sha(canonical(auth)),'invocationSha256':invocations}

    def archive(self,row,expected):
        source=row['buildConfig']['source']['storageSource']
        require(source['bucket']==f'gcf-v2-sources-{ms.PROJECT_NUMBER}-{ms.REGION}' and source['object']==self.name+'/function-source.zip'
                and str(source.get('generation','')).isdigit(),'Archive source hors service TEST')
        signed=self.request(ms.API+self.target+':generateDownloadUrl','POST',{})['downloadUrl'];url=urllib.parse.urlsplit(signed)
        require(url.scheme=='https' and url.hostname=='storage.googleapis.com' and urllib.parse.unquote(url.path).lstrip('/')==source['bucket']+'/'+source['object'],'URL archive hors contrat')
        with self.opener.open(signed,timeout=60) as response:
            require(response.headers.get('x-goog-generation')==str(source['generation']),'Generation source differente')
            data=response.read(10*1024**2+1)
        require(len(data)<=10*1024**2 and ms.archive_files(data)==expected,'Archive source hors preuve')
        return data,{'generation':str(source['generation']),'files':expected,'archiveSha256':sha(data)}

    def signup_policy(self):
        return ms.signup_policy(self.request(ms.SIGNUP_CONFIG))

    def refusals(self):
        statuses=[]
        for method,path in ms.source_probe_paths(self.kind,ms.source_release_kind()):
            url=f'https://{ms.REGION}-{ms.PROJECT}.cloudfunctions.net/{self.name}'+path
            for request,expected in ms.probe_requests(url,method):
                try:
                    with self.opener.open(request,timeout=30):raise ValueError('Acces sans autorisation accepte')
                except urllib.error.HTTPError as error:
                    with error:
                        require(error.code==expected and 'no-store' in error.headers.get('Cache-Control',''),'Refus HTTP de la source non confirme');statuses.append(error.code)
        return statuses


def signup_witness(directory,manifest,google):
    if manifest.get('releaseKind','access')=='access':return {}
    policy=google.signup_policy();ms.check_signup_policy(policy)
    previous=read(directory/'chain.json')['steps']
    if previous and previous[-1].get('releaseKind','access')!='access':
        require(policy==previous[-1]['signupPolicy'],'Politique inscription a derive depuis dernier recu')
    return {'signupPolicy':policy}

def current(directory,candidate,kind,google):
    manifest,data,chain,expected,prior,previous_run,previous_kind=check_package(directory,candidate,kind)
    rows,before=google.observation();require(before==expected,'Derive fonctions, Hosting commun, Rules, Auth ou invocation TEST')
    row=next(r for r in rows if r['name']==ms.PREFIX+ms.SOURCE_NAMES[kind]);target_runtime(row,kind)
    google.qualify()
    return manifest,data,prior,previous_run,previous_kind,row,before


def qualify(directory,candidate,kind,google):
    manifest,_,prior,previous_run,previous_kind,row,before=current(directory,candidate,kind,google)
    data,archive=google.archive(row,prior['archive']['files']);require(archive==prior['archive'],'Sauvegarde precedente hors recu')
    (directory/'before.zip').write_bytes(data)
    plan={'schema':1,'ready':True,'project':ms.PROJECT,'kind':kind,'candidate':candidate,'previousRun':previous_run,'previousKind':previous_kind,
          'chainSha256':sha(canonical(read(directory/'chain.json'))),'manifest':manifest,'before':before,'beforeArchive':archive,
          'configurationSha256':sha(canonical(configuration(row))),'observedAtUtc':datetime.now(timezone.utc).isoformat()}
    plan.update(signup_witness(directory,manifest,google))
    write(directory/'plan.json',plan);return plan


def check_plan(directory,candidate,kind):
    manifest,_,chain,state,prior,previous_run,previous_kind=check_package(directory,candidate,kind);plan=read(directory/'plan.json')
    backup=(directory/'before.zip').read_bytes()
    require(plan['schema']==1 and plan['ready'] is True and plan['project']==ms.PROJECT and plan['kind']==kind and plan['candidate']==candidate
            and plan['previousRun']==previous_run and plan['previousKind']==previous_kind and plan['chainSha256']==sha(canonical(chain))
            and plan['manifest']==manifest and plan['before']==state and plan['beforeArchive']==prior['archive']
            and sha(backup)==plan['beforeArchive']['archiveSha256'] and ms.archive_files(backup)==plan['beforeArchive']['files'], 'Preflight ou sauvegarde sources hors contrat')
    if manifest.get('releaseKind','access')!='access':ms.check_signup_policy(plan['signupPolicy'])
    else:require('signupPolicy' not in plan,'Temoin inscription hors livraison')
    return plan


def update(directory,candidate,kind,google):
    plan=check_plan(directory,candidate,kind);age=(datetime.now(timezone.utc)-datetime.fromisoformat(plan['observedAtUtc'])).total_seconds()
    require(0<=age<=3600,'Preflight sources TEST expire')
    manifest,data,prior,previous_run,previous_kind,row,before=current(directory,candidate,kind,google)
    require(sha(canonical(configuration(row)))==plan['configurationSha256'],'Configuration a derive')
    policy=signup_witness(directory,manifest,google)
    require(policy==({'signupPolicy':plan['signupPolicy']} if 'signupPolicy' in plan else {}),'Politique Auth inscription a derive')
    _,old_archive=google.archive(row,prior['archive']['files']);require(old_archive==plan['beforeArchive'],'Archive source a derive')
    source=google.upload(data);target=ms.PREFIX+ms.SOURCE_NAMES[kind]
    body={'name':target,'buildConfig':{'source':{'storageSource':source}},'labels':row['labels']|{'livepalmes-commit':candidate}}
    write(directory/'progress.json',{'candidate':candidate,'service':target,'stage':'patch-requested','previous':ms.identity(row)})
    google.wait(google.request(ms.API+target+'?updateMask=build_config.source,labels','PATCH',body))
    updated=google.request(ms.API+target);target_runtime(updated,kind)
    require(configuration(updated)==configuration(row) and updated['labels']==body['labels'],'Configuration ou labels hors perimetre')
    _,archive=google.archive(updated,manifest['files']);_,after=google.observation()
    refusals=google.refusals()
    proof={'schema':1,'operation':'sources-labels','project':ms.PROJECT,'kind':kind,'service':ms.SOURCE_NAMES[kind],
           'candidate':candidate,'run':int(os.environ['GITHUB_RUN_ID']),'previousRun':previous_run,'previousKind':previous_kind,
           'contractSha256':manifest['contractSha256'],'sourceSha256':manifest['sourceSha256'],'before':before,'after':after,
           'previousTarget':ms.function_record(row),'target':ms.function_record(updated),'beforeArchive':old_archive,'archive':archive,
           'configurationSha256':plan['configurationSha256'],'refusals':refusals,'productionTouched':False,'dataMutationByWorkflow':False}
    if policy:
        require(signup_witness(directory,manifest,google)==policy,'Politique Auth inscription apres sources differente')
        proof.update(policy|{'releaseKind':manifest['releaseKind']})
    ms.verify_sources_transition(proof,before,previous_run,previous_kind,prior['archive'])
    write(directory/'sources-proof.json',proof);return proof


def package_digest(directory,candidate,kind,mode):
    manifest,_,chain,*_=check_package(directory,candidate,kind)
    value={'manifest':manifest,'chain':chain}
    if mode=='update':value['plan']=check_plan(directory,candidate,kind)
    return sha(canonical(value))


def main():
    mode, location, candidate, kind, *args=sys.argv[1:];directory=Path(location);context(candidate)
    require(kind in ms.SOURCE_NAMES,'Cible invalide')
    if mode=='prepare':
        pack(Path(args[0]),directory,candidate,kind)
        chain=ms.authenticate_sources_chain(int(args[1]),args[2],directory/'receipts',ms.load_cycle())
        write(directory/'chain.json',chain);check_package(directory,candidate,kind)
    elif mode=='download-plan':
        info=ms.load_cycle().artifact(args[0],'multisport-sources-readiness',directory,ms.SOURCES_WORKFLOW)
        require(info['head_sha']==candidate,'Preflight sources hors main')
        plan=check_plan(directory,candidate,kind)
        require(str(plan['previousRun'])==args[1] and plan['previousKind']==args[2],'Preflight hors reference sources')
    elif mode=='check':require(package_digest(directory,candidate,kind,args[0])==args[1],'Empreinte package sources differente')
    elif mode=='hash':print(package_digest(directory,candidate,kind,args[0]))
    elif mode=='readiness':qualify(directory,candidate,kind,Google(kind))
    elif mode=='update':update(directory,candidate,kind,Google(kind))
    else:raise ValueError('Mode sources TEST interdit')


if __name__=='__main__':main()
