"""Install the single authorized Multisport administration TEST service after 004."""
import importlib.util
import json
import os
import subprocess
import sys
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

ROOT=Path(__file__).resolve().parents[1]
spec=importlib.util.spec_from_file_location('ms_reader',ROOT/'tools/multisport-test-reader-update.py');reader=importlib.util.module_from_spec(spec);spec.loader.exec_module(reader)
ms=reader.ms
PROJECT,NAME=ms.PROJECT,'multisportAdminTest'
TARGET=ms.PREFIX+NAME
ORIGIN='https://livepalmes-test-multisport.web.app'
WORKFLOW='.github/workflows/livepalmes-multisport-admin-test-service.yml'
CONFIRMATION='livepalmes-test-multisport-admin'
MIGRATION_FILE=ROOT/'tools/multisport-deployment/evidence/migration-004-test.json'
SQL=ROOT/'tools/multisport/migrations/004-r13-discipline-admin.up.sql'
require,read,write,sha,canonical=ms.require,ms.read,ms.write,ms.sha,ms.canonical


def contract():
    return ms.admin_contract()


def context(candidate):
    require(os.environ.get('GITHUB_REPOSITORY')=='ffessmnap/LivePalmes' and os.environ.get('GITHUB_REF')=='refs/heads/main'
            and os.environ.get('GITHUB_WORKFLOW_REF')=='ffessmnap/LivePalmes/'+WORKFLOW+'@refs/heads/main'
            and os.environ.get('GITHUB_RUN_ATTEMPT')=='1' and os.environ.get('GITHUB_SHA')==candidate
            and os.environ.get('CONFIRMATION')==CONFIRMATION,'Workflow administration hors TEST')


def validate_migration(proof,reader_run):
    require(proof['schema']==1 and proof['project']==PROJECT and proof['readerUpdateRun']==reader_run and proof['mode']=='apply'
            and proof['passed'] is True and proof['productionTouched'] is False
            and proof['targetDigest']==contract()['recipeTargetDigest'] and ms.SHA.fullmatch(proof['applicationProofSha256'])
            and proof['migrationSha256']==sha(SQL.read_bytes()) and proof['initialMigrations']==['001-r10','002-r11-preview']
            and proof['finalMigrations']==['001-r10','002-r11-preview',contract()['migration']]
            and proof['createdTables']==['ms_discipline_changes'] and proof['initialMsTables']==23 and proof['finalMsTables']==24
            and proof['nativeBefore']['tables']==88 and type(proof['nativeBefore']['rows']) is int and proof['nativeBefore']['rows']>0
            and ms.SHA.fullmatch(proof['nativeBefore']['sha256']) and proof['nativeComparison']=={'equal':True,'referenceTables':88,'candidateTables':88,'differences':[]}
            and proof['nativeUnchanged'] is True and proof['clubsBefore']==proof['clubsAfter']==1965
            and proof['schemaScopedRW'] is True and proof['tlsConfirmed'] is True and proof['completedAtUtc'], 'Recu migration 004 TEST non conforme')
    return sha(canonical(proof))


def pack(package,directory,candidate):
    # Reuse the deterministic source archive and exact locked dependencies. Bind the new manifest to the separate service.
    manifest=ms.pack(package,directory,candidate)
    manifest['service']=NAME;manifest['contractSha256']=sha(canonical(contract()))
    write(directory/'source-manifest.json',manifest);return manifest


def check_package(directory,candidate):
    manifest=read(directory/'source-manifest.json');data=(directory/'service.zip').read_bytes()
    require(set(manifest)=={'schema','candidate','project','service','contractSha256','sourceSha256','files'}
            and manifest['schema']==1 and manifest['candidate']==candidate and manifest['project']==PROJECT and manifest['service']==NAME
            and manifest['contractSha256']==sha(canonical(contract())) and manifest['sourceSha256']==sha(data)
            and manifest['files']==ms.archive_files(data),'Paquet administration TEST invalide')
    update=read(directory/'multisport-test-reader-update-proof.json');prior=reader.original(directory)
    ms.reader_update_target(update,{'head_sha':update['candidate'],'id':update['run']},prior)
    migration=read(directory/'migration-004-test.json');validate_migration(migration,update['run'])
    require(migration==read(MIGRATION_FILE),'Preuve migration hors main exact')
    completed=datetime.fromisoformat(migration['completedAtUtc'].replace('Z','+00:00'))
    updated=datetime.fromisoformat(update['target']['updateTime'].replace('Z','+00:00'))
    require(updated<=completed<=datetime.now(timezone.utc),'Chronologie lecteur puis migration non confirmee')
    return manifest,data,update,migration


def prepare(package,directory,candidate,reader_run):
    pack(package,directory,candidate)
    update,_=ms.authenticate_reader_update(reader_run,directory,ms.load_cycle())
    # The migration proof marker is the only allowed addition since code of the reader was tested.
    require(subprocess.run(['git','diff','--quiet',update['candidate'],candidate,'--','tools/multisport'],cwd=ROOT).returncode==0,
            'Sources Vague 2 differentes du lecteur atteste')
    prior=read(directory/'original-install/multisport-test-service-proof.json')
    write(directory/'multisport-test-service-proof.json',prior)
    # Keep the protected readiness artifact flat; the original receipt is now bound in the package.
    (directory/'original-install/multisport-test-service-proof.json').unlink();(directory/'original-install').rmdir()
    migration=read(MIGRATION_FILE);validate_migration(migration,reader_run);write(directory/'migration-004-test.json',migration)
    check_package(directory,candidate)


class Google(ms.Google):
    def request(self,url,method='GET',body=None):
        runbase=f'https://run.googleapis.com/v2/projects/{PROJECT}/locations/{ms.REGION}/services/{NAME.lower()}'
        runnumber=f'https://run.googleapis.com/v2/projects/{ms.PROJECT_NUMBER}/locations/{ms.REGION}/services/{NAME.lower()}'
        admin=method=='POST' and url==ms.API+ms.PREFIX.rstrip('/')+'?functionId='+NAME or method=='GET' and url==ms.API+TARGET or method=='POST' and url==ms.API+TARGET+':generateDownloadUrl'
        admin=admin or any(url==r+':getIamPolicy' and method=='GET' or url==r+':setIamPolicy' and method=='POST' for r in (runbase,runnumber))
        if admin:
            if method=='POST' and url.endswith(':setIamPolicy'):
                require(body.get('updateMask')=='bindings,etag' and body['policy'].get('etag')
                        and body['policy'].get('bindings')==[{'role':'roles/run.invoker','members':['allUsers']}], 'Politique admin hors contrat')
            if method=='POST' and '?functionId=' in url:
                require(body.get('name')==TARGET and body.get('environment')=='GEN_2' and body['buildConfig'].get('entryPoint')==NAME
                        and body['serviceConfig']==ms.service_config(contract()['runtimeAccount']) and not body.get('eventTrigger'), 'Creation admin hors contrat')
            request=urllib.request.Request(url,data=canonical(body) if body is not None else None,method=method,headers={'Authorization':'Bearer '+self.token,'Content-Type':'application/json'})
            with self.opener.open(request,timeout=60) as response:return json.load(response)
        require(not (method=='PATCH' or method=='POST' and ('?functionId=' in url or url.endswith(':setIamPolicy'))),'Ecriture hors seul service administration TEST')
        return super().request(url,method,body)

    def archive_admin(self,row,expected):
        source=row['buildConfig']['source']['storageSource']
        require(source['bucket']==f'gcf-v2-sources-{ms.PROJECT_NUMBER}-{ms.REGION}' and source['object']==NAME+'/function-source.zip' and str(source.get('generation','')).isdigit(),'Archive admin hors TEST')
        signed=self.request(ms.API+TARGET+':generateDownloadUrl','POST',{})['downloadUrl'];url=urllib.parse.urlsplit(signed)
        require(url.scheme=='https' and url.hostname=='storage.googleapis.com' and urllib.parse.unquote(url.path).lstrip('/')==source['bucket']+'/'+source['object'],'URL archive admin interdite')
        with self.opener.open(signed,timeout=60) as response:
            require(response.headers.get('x-goog-generation')==str(source['generation']),'Generation archive differente');data=response.read(10*1024**2+1)
        require(len(data)<=10*1024**2 and ms.archive_files(data)==expected,'Archive admin installee hors candidat')
        return {'generation':str(source['generation']),'files':expected,'archiveSha256':sha(data)}

    def no_session_admin(self):
        url=f'https://{ms.REGION}-{PROJECT}.cloudfunctions.net/{NAME}/api/multisport/admin/catalog'
        cases=[({},401),({'Authorization':'Bearer invalid-fixture'},401),({'Origin':'https://example.invalid'},403)]
        results=[]
        for headers,wanted in cases:
            try:
                with self.opener.open(urllib.request.Request(url,headers=headers),timeout=30):raise ValueError('Acces administration sans session accepte')
            except urllib.error.HTTPError as error:
                require(error.code==wanted,'Refus lecteur admin hors contrat');results.append(error.code)
        return results


def state(google,update):
    rows,before=google.snapshot();require(before==update['after'] and len(rows)==124 and not any(r['name']==TARGET for r in rows),'Derive NAP, lecteur ou inventaire admin')
    row=next(r for r in rows if r['name']==ms.TARGET)
    account=row['serviceConfig']['serviceAccountEmail'];require(account==contract()['runtimeAccount'],'Identite runtime hors contrat')
    google.permissions(account);return before,account


def readiness(directory,candidate,google):
    manifest,_,update,migration=check_package(directory,candidate);before,account=state(google,update)
    plan={'schema':1,'ready':True,'candidate':candidate,'project':PROJECT,'service':NAME,'manifest':manifest,'before':before,
          'readerRun':update['run'],'migrationSha256':validate_migration(migration,update['run']),'runtimeAccount':account,'observedAtUtc':datetime.now(timezone.utc).isoformat()}
    write(directory/'plan.json',plan);return plan


def install(directory,candidate,google):
    manifest,data,update,migration=check_package(directory,candidate);plan=read(directory/'plan.json')
    require(plan['ready'] is True and plan['candidate']==candidate and plan['service']==NAME and plan['project']==PROJECT
            and plan['manifest']==manifest and plan['readerRun']==update['run'] and plan['migrationSha256']==validate_migration(migration,update['run']),'Preflight admin hors candidat')
    age=(datetime.now(timezone.utc)-datetime.fromisoformat(plan['observedAtUtc'])).total_seconds();require(0<=age<=3600,'Preflight admin perime')
    before,account=state(google,update);require(before==plan['before'] and account==plan['runtimeAccount'],'Derive admin avant creation')
    config=ms.service_config(account);build={'runtime':'nodejs22','entryPoint':NAME,'source':{'storageSource':google.upload(data)}}
    labels={'livepalmes-commit':candidate,'firebase-functions-codebase':contract()['codebase'],'multisport-test-only':'true'}
    op=google.request(ms.API+ms.PREFIX.rstrip('/')+'?functionId='+NAME,'POST',{'name':TARGET,'environment':'GEN_2','buildConfig':build,'serviceConfig':config,'labels':labels})
    write(directory/'progress.json',{'candidate':candidate,'service':TARGET,'stage':'create-requested'});google.wait(op)
    row=google.request(ms.API+TARGET);write(directory/'progress.json',{'candidate':candidate,'target':ms.identity(row),'stage':'created-private'})
    actual=row['serviceConfig'];require(row['name']==TARGET and row['environment']=='GEN_2' and row['state']=='ACTIVE' and not row.get('eventTrigger')
         and all(row['labels'].get(k)==v for k,v in labels.items()) and all(row['buildConfig'].get(k)==build[k] for k in ('runtime','entryPoint'))
         and all(actual.get(k)==v for k,v in config.items() if k not in ('secretEnvironmentVariables','environmentVariables'))
         and all(actual['environmentVariables'].get(k)==v for k,v in config['environmentVariables'].items())
         and len(actual['secretEnvironmentVariables'])==1 and all(actual['secretEnvironmentVariables'][0].get(k)==v for k,v in config['secretEnvironmentVariables'][0].items() if k!='projectId')
         and actual['secretEnvironmentVariables'][0].get('projectId') in (PROJECT,ms.PROJECT_NUMBER) and not actual.get('secretVolumes') and not actual.get('vpcConnector') and not actual.get('directVpcNetworkInterface'),'Admin cree hors contrat')
    archive=google.archive_admin(row,manifest['files']);_,after_private=google.snapshot()
    def check_after(after):
        old={r['name']:r for r in before['functions']};new={r['name']:r for r in after['functions']}
        require(len(old)==124 and len(new)==125 and set(new)==set(old)|{TARGET} and all(new[n]==v for n,v in old.items())
                and after['hosting']==before['hosting'] and after['rules']==before['rules'],'Derive NAP, lecteur, Hosting commun ou Rules');return new[TARGET]
    check_after(after_private)
    url='https://run.googleapis.com/v2/'+actual['service'];policy=google.request(url+':getIamPolicy');require(not policy.get('bindings') and policy.get('etag'),'Politique initiale admin inattendue')
    binding={'role':'roles/run.invoker','members':['allUsers']};google.request(url+':setIamPolicy','POST',{'policy':{**policy,'bindings':[binding]},'updateMask':'bindings,etag'})
    require(google.request(url+':getIamPolicy').get('bindings')==[binding],'Invocation admin hors contrat')
    write(directory/'progress.json',{'candidate':candidate,'target':ms.identity(row),'stage':'invocation-bound'})
    denied=google.no_session_admin();_,after=google.snapshot();target=check_after(after);require(target==ms.function_record(row),'Revision admin modifiee')
    proof={'schema':1,'project':PROJECT,'service':NAME,'candidate':candidate,'run':int(os.environ['GITHUB_RUN_ID']),'sourceSha256':manifest['sourceSha256'],'contractSha256':manifest['contractSha256'],
           'readerUpdateRun':update['run'],'readerCandidate':update['candidate'],'migrationSha256':plan['migrationSha256'],'before':before,'after':after,'target':target,'archive':archive,
           'invocation':binding,'refusals':denied,'productionTouched':False,'dataMutationByWorkflow':False}
    write(directory/'multisport-test-admin-service-proof.json',proof);return proof


def main():
    mode,location,candidate,*args=sys.argv[1:];directory=Path(location);context(candidate)
    if mode=='prepare':prepare(Path(args[0]),directory,candidate,int(args[1]))
    elif mode=='download-plan':
        info=ms.load_cycle().artifact(args[0],'multisport-admin-readiness',directory,WORKFLOW);require(info['head_sha']==candidate,'Preflight admin hors main');check_package(directory,candidate)
    elif mode=='check':check_package(directory,candidate)
    elif mode=='readiness':readiness(directory,candidate,Google())
    elif mode=='install':
        require(os.environ.get('INVOCATION_CONFIRMED')=='true','Invocation du seul admin TEST non autorisee');install(directory,candidate,Google())
    else:raise ValueError('Mode administration TEST interdit')


if __name__=='__main__':main()
