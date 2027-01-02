"""One sources/labels-only update of the existing Multisport TEST reader."""
import importlib.util
import json
import os
import subprocess
import sys
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

ROOT=Path(__file__).resolve().parents[1]
def load(name):
    spec=importlib.util.spec_from_file_location(name,ROOT/'tools'/name)
    module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module);return module

ms=load('multisport-test-service.py')
configuration=load('standard-source-policy.py').configuration
PROJECT,TARGET,WORKFLOW=ms.PROJECT,ms.TARGET,'.github/workflows/livepalmes-multisport-reader-test-update.yml'
INSTALL_RUN=53226250089
PATCH=ms.API+TARGET+'?updateMask=build_config.source,labels'
CONFIRMATION='livepalmes-test-multisport-reader-sources'
require,read,write,sha,canonical=ms.require,ms.read,ms.write,ms.sha,ms.canonical


def context(candidate):
    require(os.environ.get('GITHUB_REPOSITORY')=='ffessmnap/LivePalmes' and os.environ.get('GITHUB_REF')=='refs/heads/main'
            and os.environ.get('GITHUB_WORKFLOW_REF')=='ffessmnap/LivePalmes/'+WORKFLOW+'@refs/heads/main'
            and os.environ.get('GITHUB_RUN_ATTEMPT')=='1' and os.environ.get('GITHUB_SHA')==candidate
            and os.environ.get('CONFIRMATION')==CONFIRMATION,'Workflow hors contrat lecteur TEST')


def runtime(row):
    require(row['name']==TARGET and row['environment']=='GEN_2' and row['state']=='ACTIVE' and not row.get('eventTrigger')
            and row['buildConfig']['runtime']=='nodejs22' and row['buildConfig']['entryPoint']==ms.NAME
            and row['serviceConfig']['serviceAccountEmail']==ms.contract()['runtimeAccount'], 'Lecteur TEST hors contrat')


class Google(ms.Google):
    def request(self,url,method='GET',body=None):
        if method=='PATCH':
            require(url==PATCH and set(body)=={'name','buildConfig','labels'} and body['name']==TARGET
                    and set(body['buildConfig'])=={'source'},'PATCH hors sources du lecteur TEST')
            req=urllib.request.Request(url,data=canonical(body),method=method,headers={'Authorization':'Bearer '+self.token,'Content-Type':'application/json'})
            with self.opener.open(req,timeout=60) as response:return json.load(response)
        require(not (method=='POST' and ('?functionId=' in url or url.endswith(':setIamPolicy'))),'Creation et IAM interdits pour la reprise du lecteur')
        return super().request(url,method,body)

    def qualify(self):
        perms=['cloudfunctions.functions.get','cloudfunctions.functions.list','cloudfunctions.functions.update',
               'cloudfunctions.functions.sourceCodeGet','cloudfunctions.functions.sourceCodeSet','cloudfunctions.operations.get','run.services.getIamPolicy']
        result=self.request('https://cloudresourcemanager.googleapis.com/v1/projects/'+PROJECT+':testIamPermissions','POST',{'permissions':perms})
        require(set(perms)<=set(result.get('permissions',[])),'Permissions update TEST manquantes')

    def policy(self,row):
        service=row['serviceConfig']['service'];require(service in (f'projects/{PROJECT}/locations/{ms.REGION}/services/{ms.NAME.lower()}',f'projects/{ms.PROJECT_NUMBER}/locations/{ms.REGION}/services/{ms.NAME.lower()}'),'Service Run hors lecteur TEST')
        return self.request('https://run.googleapis.com/v2/'+service+':getIamPolicy')

    def archive(self,row,expected):
        source=row['buildConfig']['source']['storageSource']
        require(source['bucket']==f'gcf-v2-sources-{ms.PROJECT_NUMBER}-{ms.REGION}' and source['object']==ms.NAME+'/function-source.zip'
                and str(source.get('generation','')).isdigit(),'Archive lecteur hors contrat')
        signed=self.request(ms.API+TARGET+':generateDownloadUrl','POST',{})['downloadUrl'];url=urllib.parse.urlsplit(signed)
        require(url.scheme=='https' and url.hostname=='storage.googleapis.com' and urllib.parse.unquote(url.path).lstrip('/')==source['bucket']+'/'+source['object'],'URL archive hors lecteur')
        with self.opener.open(signed,timeout=60) as response:
            require(response.headers.get('x-goog-generation')==str(source['generation']),'Generation archive differente')
            data=response.read(10*1024**2+1)
        require(len(data)<=10*1024**2 and ms.archive_files(data)==expected,'Archive source hors recu')
        return data,{'generation':str(source['generation']),'files':expected,'archiveSha256':sha(data)}


def original(directory):
    receipt=read(directory/'multisport-test-service-proof.json')
    ms.receipt_target(receipt,{'head_sha':receipt['candidate'],'id':INSTALL_RUN})
    return receipt


def reader_row(google, prior):
    rows,before=google.snapshot();require(before==prior['after'],'Derive fonctions TEST, Hosting commun ou Rules')
    row=next(r for r in rows if r['name']==TARGET);runtime(row)
    policy=google.policy(row);require(policy.get('bindings')==[prior['invocation']],'Droit invocation du lecteur modifie')
    return row,before,policy


def qualify(directory,candidate,google):
    manifest,_=ms.check_package(directory,candidate);prior=original(directory)
    row,before,policy=reader_row(google,prior);google.qualify()
    backup,archive=google.archive(row,prior['archive']['files'])
    require(archive['generation']==prior['archive']['generation'],'Generation du lecteur initial differente')
    (directory/'reader-before.zip').write_bytes(backup)
    plan={'schema':1,'ready':True,'project':PROJECT,'service':ms.NAME,'candidate':candidate,'manifest':manifest,
          'originalInstallRun':INSTALL_RUN,'before':before,'beforeArchive':archive,'configurationSha256':sha(canonical(configuration(row))),
          'invocationSha256':sha(canonical(policy)),'observedAtUtc':datetime.now(timezone.utc).isoformat()}
    write(directory/'reader-plan.json',plan);return plan


def check_plan(directory,candidate):
    manifest,data=ms.check_package(directory,candidate);prior=original(directory);plan=read(directory/'reader-plan.json');backup=(directory/'reader-before.zip').read_bytes()
    require(plan['ready'] is True and plan['project']==PROJECT and plan['service']==ms.NAME and plan['candidate']==candidate
            and plan['originalInstallRun']==INSTALL_RUN and plan['manifest']==manifest and plan['before']==prior['after']
            and plan['beforeArchive']['generation']==prior['archive']['generation'] and plan['beforeArchive']['files']==prior['archive']['files']
            and ms.archive_files(backup)==prior['archive']['files'] and sha(backup)==plan['beforeArchive']['archiveSha256'],'Preflight ou sauvegarde lecteur hors contrat')
    return manifest,data,prior,plan


def update(directory,candidate,google):
    manifest,data,prior,plan=check_plan(directory,candidate)
    age=(datetime.now(timezone.utc)-datetime.fromisoformat(plan['observedAtUtc'])).total_seconds();require(0<=age<=3600,'Preflight lecteur expire')
    row,before,policy=reader_row(google,prior);google.qualify()
    require(sha(canonical(configuration(row)))==plan['configurationSha256'] and sha(canonical(policy))==plan['invocationSha256'],'Configuration ou invocation lecteur a derive')
    _,old_archive=google.archive(row,prior['archive']['files']);require(old_archive==plan['beforeArchive'],'Archive source a derive')
    source=google.upload(data)
    body={'name':TARGET,'buildConfig':{'source':{'storageSource':source}},'labels':row['labels']|{'livepalmes-commit':candidate}}
    write(directory/'reader-progress.json',{'candidate':candidate,'service':TARGET,'stage':'patch-requested','previous':ms.identity(row)})
    google.wait(google.request(PATCH,'PATCH',body))
    updated=google.request(ms.API+TARGET);runtime(updated)
    require(configuration(updated)==configuration(row) and updated['labels']==body['labels'] and updated['updateTime']!=row['updateTime']
            and updated['serviceConfig']['revision']!=row['serviceConfig']['revision'],'Configuration ou revision du lecteur hors perimetre')
    _,archive=google.archive(updated,manifest['files']);require(google.policy(updated)==policy,'Invocation modifiee')
    _,after=google.snapshot();target=ms.function_record(updated)
    original_rows={f['name']:f for f in before['functions']};new_rows={f['name']:f for f in after['functions']}
    require(len(original_rows)==len(new_rows)==124 and set(original_rows)==set(new_rows) and all(new_rows[n]==v for n,v in original_rows.items() if n!=TARGET)
            and new_rows[TARGET]==target and before['hosting']==after['hosting'] and before['rules']==after['rules'],'Derive NAP, Hosting commun ou Rules')
    require(google.no_session()==401,'Refus sans session non confirme')
    proof={'schema':1,'operation':'reader-sources-labels','project':PROJECT,'service':ms.NAME,'candidate':candidate,'run':int(os.environ['GITHUB_RUN_ID']),
           'originalInstallRun':INSTALL_RUN,'sourceSha256':manifest['sourceSha256'],'contractSha256':manifest['contractSha256'],
           'before':before,'after':after,'target':target,'previousTarget':prior['target'],'archive':archive,'beforeArchive':old_archive,
           'configurationSha256':plan['configurationSha256'],'invocationSha256':plan['invocationSha256'],
           'noSessionStatus':401,'readOnly':True,'productionTouched':False}
    write(directory/'multisport-test-reader-update-proof.json',proof);return proof


def main():
    mode,location,candidate,*args=sys.argv[1:];directory=Path(location);context(candidate)
    if mode=='prepare':
        ms.pack(Path(args[0]),directory,candidate)
        ms.authenticate_receipt(INSTALL_RUN,directory,ms.load_cycle())
    elif mode=='download-plan':
        info=ms.load_cycle().artifact(args[0],'multisport-reader-update-readiness',directory,WORKFLOW)
        require(info['head_sha']==candidate,'Preflight hors main exact');check_plan(directory,candidate)
    elif mode=='check':
        ms.check_package(directory,candidate);original(directory)
        if args and args[0]=='update':check_plan(directory,candidate)
    elif mode=='readiness':qualify(directory,candidate,Google())
    elif mode=='update':update(directory,candidate,Google())
    else:raise ValueError('Mode lecteur TEST interdit')


if __name__=='__main__':main()
