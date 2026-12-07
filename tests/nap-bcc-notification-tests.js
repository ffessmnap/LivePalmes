"use strict";
const assert=require('node:assert/strict');
const automation=require('../functions/nap-notification-automation');
const {page}=require('../functions/nap-notification-pages');
const delivery=require('../functions/nap-bcc-delivery');
const tasks=require('../functions/nap-notification-task');
const deleted=Symbol('delete');
function fixture(){
  const rows=new Map(),refs=new Map();let tail=Promise.resolve();
  const snapshot=ref=>({id:ref.id,ref,exists:rows.has(ref.path),data:()=>rows.has(ref.path)?structuredClone(rows.get(ref.path)):undefined});
  const reference=(collection,id)=>{
    const path=`${collection}/${id}`;
    if(!refs.has(path))refs.set(path,{id,path,get:async()=>snapshot(refs.get(path)),set:async(value,options)=>write(refs.get(path),value,options?.merge)});
    return refs.get(path);
  };
  function write(ref,value,merge){
    const next=merge?{...rows.get(ref.path)}:{};
    for(const [key,item]of Object.entries(value)){if(item===deleted)delete next[key];else next[key]=structuredClone(item);}
    rows.set(ref.path,next);
  }
  const db={rows,collection:name=>({doc:id=>reference(name,id)}),getAll:async(...items)=>items.map(snapshot),
    runTransaction:callback=>{
      const run=tail.then(async()=>{
        const writes=[],tx={get:async ref=>snapshot(ref),getAll:async(...items)=>items.map(snapshot),
          create:(ref,value)=>writes.push(()=>{assert.ok(!rows.has(ref.path));write(ref,value,false);}),
          set:(ref,value,options)=>writes.push(()=>write(ref,value,options?.merge)),update:(ref,value)=>writes.push(()=>write(ref,value,true))};
        const result=await callback(tx);writes.forEach(fn=>fn());return result;
      });tail=run.catch(()=>{});return run;
    }};
  return db;
}
const now='2026-10-25T10:00:00.000Z';
const recipients=Array.from({length:246},(_,i)=>({uid:`u${i}`,email:`club-admin-${i}@example.org`,clubId:String(i%129+1)}));
const competition={source:'nap',napSource:true,id:'5135',napFingerprint:'stable',clubDocuments:[{id:'nap-6122'},{id:'nap-6123'}]};
async function windows(){
  const db=fixture(),input={competitionId:'5135',operation:'a'.repeat(64),documentIds:['nap-6122']};
  const first=await automation.armDocuments(db,input,now);
  const [second,third]=await Promise.all([
    automation.armDocuments(db,{...input,operation:'b'.repeat(64),documentIds:['nap-6123']},'2026-10-25T10:04:59.000Z'),
    automation.armDocuments(db,{...input,operation:'c'.repeat(64),documentIds:['nap-6123']},'2026-10-25T10:04:59.001Z')]);
  assert.equal(first.eventId,second.eventId);assert.equal(first.eventId,third.eventId);
  assert.equal(second.runAt,'2026-10-25T10:05:00.000Z');
  const event=db.rows.get(`engagementClosureQueue/${first.eventId}`);
  assert.deepEqual(event.documentIds,['nap-6122','nap-6123']);
  const later=await automation.armDocuments(db,{...input,operation:'d'.repeat(64)},'2026-10-25T10:05:00.000Z');
  assert.notEqual(later.eventId,first.eventId);
  assert.equal((await automation.armDocuments(db,input,'2026-10-25T12:00:00.000Z')).eventId,first.eventId,'retry cannot create a new notification');
  assert.ok(!db.rows.get(`engagementClosureQueue/${first.eventId}`).lease);
  const revision=await automation.armDocuments(db,{...input,operation:'e'.repeat(64),controlRevision:2},'2026-10-25T10:05:01.000Z');
  assert.notEqual(revision.eventId,later.eventId,'a change to delivery settings starts a fresh window, with no catch-up');
  let enqueues=[];
  await tasks.enqueue(db,first.eventId,{enqueue:async(...args)=>enqueues.push(args)});
  assert.equal(enqueues.length,1);assert.equal(enqueues[0][1].dispatchDeadlineSeconds,540);
  return {db,event,ref:db.collection(automation.COLLECTION).doc(first.eventId)};
}
function pageServices(){return {simulation:true,recipients:async()=>recipients,select:(_kind,items)=>items,clubRecipients:items=>items,
  mail:(type,_competition,recipient,details)=>({type,toEmail:recipient.email,clubId:recipient.clubId,...details})};}
async function groups(){
  const {event}=await windows(),services=pageServices();
  const result=await page(event,competition,services);
  assert.equal(result.jobs.length,5,'246 recipients and two deposits => five SMTP submissions');
  assert.deepEqual(result.jobs.map(job=>job.recipients.length),[50,50,50,50,46]);
  assert.ok(result.jobs.every(job=>job.documents.length===2&&!job.toEmail&&!job.recipientUid));
  const seen=result.jobs.flatMap(job=>job.recipients.map(item=>item.email));assert.equal(new Set(seen).size,246);
  const noDocs=await page(event,{...competition,clubDocuments:[]},services);assert.equal(noDocs.cancelled,true);
  const byClub=Array.from({length:103},(_,i)=>({uid:`u${i}`,email:`p${i}@example.org`,clubId:i<102?'1':'2'}));
  const closed=await page({deliveryMode:'bcc-v1',kind:'closure',phase:'clubs',cursor:''},competition,{
    ...services,recipients:async()=>byClub,entries:async()=>({source:'nap',entries:[{clubId:'1',teamLeaderComplete:true},{clubId:'2',teamLeaderComplete:true}],clubsById:new Map()}),
    hasParticipants:()=>true,clubPdf:async(_c,entry)=>({buffer:Buffer.from(entry.clubId),fileName:`club-${entry.clubId}.pdf`})});
  assert.equal(closed.jobs.length,4);
  for(const job of closed.jobs){assert.ok(job.recipients.every(recipient=>recipient.clubId===job.clubId));assert.equal(job.attachments[0].fileName,`club-${job.clubId}.pdf`);}
}
async function smtp(){
  const db=fixture(),ref=db.collection('engagementMailJobs').doc('group');
  db.rows.set('engagementConfigurations/notificationDelivery',{enabled:true,scope:'all',enabledSince:'2026-10-01'});
  const base={source:'nap',deliveryMode:'bcc-v1',status:'ready',competitionId:'5135',type:'club_recap_pdf',clubId:'1',
    notificationEvent:{kind:'documents'},notificationDueAt:now,subject:'Simulation',textBody:'Simulation',attachments:[],
    recipients:[{uid:'u1',email:'first@example.org',clubId:'1'},{uid:'u2',email:'second@example.org',clubId:'1'}]};
  db.rows.set('users/u1',{status:'active',clubId:'1',enabled:true});db.rows.set('users/u2',{status:'active',clubId:'1',enabled:true});
  let sends=0,attachments=0;
  const services={projectId:'livepalmes',fromEmail:'sender@example.org',content:()=>({text:'Simulation — /portail.html#mon-compte'}),
    attachments:async()=>{attachments++;return [];},eligible:(job,item,snapshot)=>snapshot.data()?.enabled&&snapshot.data()?.status==='active'&&snapshot.data()?.clubId===job.clubId,
    send:async message=>{sends++;assert.equal(message.to,'sender@example.org');assert.deepEqual(message.envelope.to,message.bcc);return {accepted:message.bcc,rejected:[],messageId:'mock'};}};
  db.rows.set(ref.path,structuredClone(base));
  await delivery.deliver(db,ref,{...services,projectId:'livepalmes-test'});assert.equal(sends,0);assert.equal(attachments,0);
  await Promise.all([delivery.deliver(db,ref,services),delivery.deliver(db,ref,services)]);assert.equal(sends,1);
  assert.equal(db.rows.get(ref.path).sentCount,2);
  db.rows.set(ref.path,structuredClone(base));
  await delivery.deliver(db,ref,{...services,attachments:async()=>{db.rows.get('users/u2').enabled=false;return [];}});
  assert.deepEqual(db.rows.get(ref.path).recipients.map(item=>item.status),['sent','cancelled'],'opt-out during file retrieval is applied before SMTP');
  db.rows.get('users/u2').enabled=true;db.rows.get('users/u2').clubId='2';db.rows.set(ref.path,structuredClone(base));
  await delivery.deliver(db,ref,services);assert.equal(db.rows.get(ref.path).cancelledCount,1,'changed club cannot receive the previous club PDF');
  db.rows.get('users/u2').clubId='1';db.rows.set(ref.path,structuredClone(base));
  await delivery.deliver(db,ref,{...services,send:async()=>({accepted:['first@example.org'],rejected:['second@example.org']})});
  assert.equal(db.rows.get(ref.path).status,'partial');assert.equal(db.rows.get(ref.path).sentCount,1);assert.equal(db.rows.get(ref.path).failedCount,1);
  const before=sends;await delivery.deliver(db,ref,services);assert.equal(sends,before,'partial group is never replayed');
  db.rows.set(ref.path,structuredClone(base));
  const limited=await delivery.deliver(db,ref,{...services,send:async()=>({accepted:['first@example.org'],rejected:['second@example.org'],rejectedErrors:[{responseCode:451}]})});
  assert.equal(limited.stopDelivery,true,'temporary refusal in a partially accepted group pauses subsequent groups');
  db.rows.set(ref.path,structuredClone(base));
  const set=ref.set;ref.set=async(value,options)=>{if(value.status==='sent')throw Error('write interrupted');return set(value,options);};
  await delivery.deliver(db,ref,{...services,send:async()=>({accepted:['first@example.org','second@example.org']})});
  assert.equal(db.rows.get(ref.path).status,'uncertain','SMTP acceptance followed by a failed status write must never be retryable');ref.set=set;
  db.rows.set(ref.path,structuredClone(base));
  await delivery.deliver(db,ref,{...services,send:async()=>{throw Error('SMTP timeout');}});
  assert.equal(db.rows.get(ref.path).status,'uncertain');await delivery.deliver(db,ref,services);assert.equal(sends,before);
  db.rows.set(ref.path,structuredClone(base));db.rows.get('engagementConfigurations/notificationDelivery').enabled=false;
  await delivery.deliver(db,ref,services);assert.equal(sends,before);assert.equal(db.rows.get(ref.path).status,'cancelled');
  // MIME is built in memory by the real library, without any network transport.
  const nodemailer=require('../functions/node_modules/nodemailer');
  const mime=await nodemailer.createTransport({name:'memory-smtp',version:'1',send:(mail,callback)=>
    mail.message.build((error,message)=>callback(error,{message,envelope:mail.message.getEnvelope()}))}).sendMail({from:services.fromEmail,to:services.fromEmail,
    bcc:['secret-one@example.org','secret-two@example.org'],envelope:{from:services.fromEmail,to:['secret-one@example.org','secret-two@example.org']},subject:'Simulation',text:'Texte commun'});
  assert.ok(!mime.message.toString().includes('secret-'));assert.ok(!/^Bcc:/im.test(mime.message.toString()));
  assert.equal(mime.envelope.to.length,2);
}
async function worker(){
  const {db,ref,event}=await windows();let prepared=0,delivered=0,scheduled=0;
  const services={projectId:'livepalmes',clock:()=>Date.parse('2026-10-25T10:06:00Z'),deleteField:()=>deleted,
    competition:async()=>competition,page:async()=>{prepared++;return {jobs:[{id:'group'}],done:true};},job:(_e,_c,job)=>({...job,status:'ready'}),
    deliver:async()=>{delivered++;return {done:true,sent:246};},enqueue:async()=>{scheduled++;}};
  await tasks.run(db,ref.id,services);await tasks.run(db,ref.id,services);
  assert.equal(prepared,1);assert.equal(delivered,1);assert.equal(scheduled,0);
  assert.deepEqual(db.rows.get(ref.path).jobIds,['group']);assert.ok(!db.rows.get(ref.path).runAt);
  db.rows.set(ref.path,structuredClone(event));
  await tasks.run(db,ref.id,{...services,projectId:'livepalmes-test'});assert.equal(prepared,1);assert.equal(delivered,1);assert.equal(db.rows.get(ref.path).reason,'test-emails-disabled');
}
async function copies(){
  const db=fixture(),ref=db.collection('engagementMailJobs').doc('copy-fixture');
  db.rows.set('engagementConfigurations/notificationDelivery',{enabled:true,scope:'all',enabledSince:'2026-10-01'});
  const base={source:'nap',deliveryMode:'bcc-v1',status:'ready',competitionId:'5135',type:'opening_notification',notificationEvent:{kind:'documents'},
    notificationDueAt:now,subject:'Fixture',textBody:'Corps',attachments:[],cc:['org@example.org','info@example.org','removed@example.org'],
    replyTo:['org@example.org','info@example.org','removed@example.org'],contactNotice:'Contactez les personnes en copie.',
    recipients:[{email:'hidden@example.org',clubId:'1'},{email:'org@example.org',clubId:'2'}]};
  const nodemailer=require('../functions/node_modules/nodemailer');let mime,sends=0;
  const services={projectId:'livepalmes',fromEmail:'sender@example.org',attachments:async()=>[],eligible:()=>true,
    copyEligible:address=>['org@example.org','info@example.org'].includes(address),
    content:job=>({text:job.textBody+(job.deliveredCc.length?' '+job.contactNotice:'')}),
    send:async message=>{sends++;mime=await nodemailer.createTransport({name:'memory-smtp',version:'1',send:(mail,callback)=>mail.message.build((error,buffer)=>callback(error,{message:buffer,envelope:mail.message.getEnvelope()}))}).sendMail(message);return {accepted:message.envelope.to,rejected:[]};}};
  db.rows.set(ref.path,structuredClone(base));await delivery.deliver(db,ref,services);
  const text=mime.message.toString();
  assert.match(text,/Cc: org@example.org, info@example.org/);assert.match(text,/Reply-To: org@example.org, info@example.org/);
  assert.ok(!text.includes('hidden@example.org'));assert.ok(!text.includes('removed@example.org'));assert.ok(!/^Bcc:/im.test(text));
  assert.deepEqual([...mime.envelope.to].sort(),['hidden@example.org','info@example.org','org@example.org']);
  assert.equal(db.rows.get(ref.path).sentCount,2);assert.equal(db.rows.get(ref.path).copyResults.length,2);
  await delivery.deliver(db,ref,services);assert.equal(sends,1);
  for (const type of ['deadline_reminder','club_recap_pdf']) {
    // Include a group prepared before the change, with the old CC and notice.
    for (const cc of [[],base.cc]) {
      db.rows.set(ref.path,{...structuredClone(base),type,cc});
      await delivery.deliver(db,ref,{...services,content:job=>({text:job.contactNotice})});
      const message=mime.message.toString();
      assert.doesNotMatch(message,/^Cc:|^Bcc:/im);
      assert.match(message,/Reply-To: org@example.org, info@example.org/);
      assert.ok(!message.includes('removed@example.org'));
      assert.deepEqual([...mime.envelope.to].sort(),['hidden@example.org','org@example.org']);
      assert.deepEqual(db.rows.get(ref.path).copyResults,[]);
    }
  }
  db.rows.set(ref.path,structuredClone(base));
  await delivery.deliver(db,ref,{...services,send:async()=>({accepted:['hidden@example.org','org@example.org'],rejected:['info@example.org']})});
  assert.equal(db.rows.get(ref.path).status,'partial');assert.equal(db.rows.get(ref.path).copyFailedCount,1);
  // Old prepared jobs do not acquire contacts from the current competition.
  db.rows.set(ref.path,{...structuredClone(base),cc:[],replyTo:[]});await delivery.deliver(db,ref,services);
  assert.ok(!/^Cc:|^Reply-To:/im.test(mime.message.toString()));
  db.rows.set(ref.path,structuredClone(base));const before=sends;
  await delivery.deliver(db,ref,{...services,projectId:'livepalmes-test'});assert.equal(sends,before);
}
async function batches(){
  const db=fixture(),ref=db.collection(automation.COLLECTION).doc('batch');let tick=Date.parse(now),sends=0;
  db.rows.set('engagementConfigurations/notificationDelivery',{enabled:true,scope:'all'});
  const ids=Array.from({length:55},(_,i)=>String(i));
  db.rows.set(ref.path,{jobIds:ids});
  for(const id of ids)db.rows.set(`engagementMailJobs/${id}`,{source:'nap',deliveryMode:'bcc-v1',status:'ready',competitionId:'5135',notificationDueAt:now,
    notificationEvent:{kind:'documents'},recipients:[{email:`p${id}@example.org`,clubId:'1'}],attachments:[]});
  const services={projectId:'livepalmes',clock:()=>tick,sleep:async ms=>{tick+=ms;},fromEmail:'from@example.org',eligible:()=>true,
    attachments:async()=>[],content:()=>({text:'Fixture'}),send:async message=>{sends++;return {accepted:message.bcc};}};
  const result=await delivery.drain(db,ref,services);assert.equal(result.done,false);assert.equal(sends,50);
  assert.equal(db.rows.get(ref.path).deliveryCursor,50);
  assert.equal((await delivery.drain(db,ref,services)).done,true);assert.equal(sends,55);
  await delivery.drain(db,ref,services);assert.equal(sends,55,'continuation does not resend completed groups');
  db.rows.set('engagementConfigurations/napMailDeliveryWorker',{owner:'another',leaseUntil:tick+60000});
  assert.equal((await delivery.drain(db,ref,services)).reason,'worker-busy-or-paused','one shared SMTP lease across formats');
}
async function adapter(){
  const fs=require("./helpers/source-files"),vm=require('node:vm'),source=fs.readFileSync('functions/index.js','utf8');
  const start=source.indexOf('function nativeNotificationTaskServices('),end=source.indexOf('async function enqueueNativeNotificationTask(',start);
  let captured,transports=0;
  const adapterDb=fixture();let freshCompetition={...competition,entryStatus:'open',entryDeadlineAt:'2050-11-12T21:00:00.000Z'};
  const sandbox={ENVIRONMENT:{projectId:'livepalmes',hostingOrigin:'https://example.org'},db:adapterDb,
    nativeNotificationAutomationServices:()=>({competition:async()=>competition,currentReminderCompetition:async()=>freshCompetition,select:(_kind,rows)=>rows}),engagementMailSmtpConfig:()=>({ready:true,transport:{},fromEmail:'from@example.org'}),
    nodemailer:{createTransport:()=>{transports++;return {close:()=>{},sendMail:()=>{throw Error('No SMTP allowed in fixture');}};}},
    engagementMailAttachments:async()=>[],livePalmesMailHtml:text=>text,normalizeEmail:text=>String(text||'').toLowerCase(),
    engagementMailRecipientFromUserDoc:snapshot=>snapshot.data(),engagementRecipientHasCapability:recipient=>recipient.capabilities.includes('engagements.club.manage'),
    require:name=>{if(name==='./nap-notification-automation')return automation;assert.equal(name,'./nap-bcc-delivery');return {drain:async(_db,_ref,services)=>{captured=services;return {done:true};}};}};
  vm.runInNewContext(source.slice(start,end),sandbox);
  const services=sandbox.nativeNotificationTaskServices();
  await services.deliver({get:async()=>({data:()=>({competitionId:'5135'})})});
  const content=captured.content({type:'club_recap_pdf',recipientUid:'personal-secret',textBody:'Fixture'});
  assert.match(content.text,/https:\/\/example.org\/portail.html#mon-compte/);assert.ok(!content.text.includes('personal-secret'));
  const item={email:'member@example.org',clubId:'1',recipientRegionId:''};
  const good={status:'active',email:item.email,clubId:'1',competitionNotificationsEnabled:true,capabilities:['engagements.club.manage']};
  assert.equal(captured.eligible({type:'club_recap_pdf',clubId:'1'},item,{data:()=>good}),true);
  for(const change of [{status:'disabled'},{clubId:'2'},{email:'changed@example.org'},{competitionNotificationsEnabled:false},{capabilities:[]}])
    assert.equal(captured.eligible({type:'club_recap_pdf',clubId:'1'},item,{data:()=>({...good,...change})}),false);
  const notificationEvent={kind:'deadline_reminder',cycleKey:'cycle',reminderKey:'reminder',deadline:freshCompetition.entryDeadlineAt,reminderDueAt:'2000-01-01T00:00:00.000Z'};
  const pointer=automation.stateRef(adapterDb,'5135');adapterDb.rows.set(pointer.path,{...notificationEvent,lifecycle:'open'});
  const reminderJob={type:'deadline_reminder',competitionId:'5135',notificationEvent};
  assert.equal(await captured.beforeSend(reminderJob),true);
  for(const change of [{entryStatus:'closed'},{canceled:true},{entryDeadlineAt:'2050-11-13T21:00:00.000Z'}]){
    freshCompetition={...competition,entryStatus:'open',entryDeadlineAt:notificationEvent.deadline,...change};
    assert.equal(await captured.beforeSend(reminderJob),false,'real adapter blocks a new closure/cancellation/deadline after claim');
  }
  freshCompetition={...competition,entryStatus:'open',entryDeadlineAt:notificationEvent.deadline};adapterDb.rows.get(pointer.path).reminderKey='changed';
  assert.equal(await captured.beforeSend(reminderJob),false);
  assert.equal(captured.eligible({type:'deadline_reminder',clubId:'2'},item,{data:()=>good}),false,'another club cannot receive this PDF');
  sandbox.ENVIRONMENT.projectId='livepalmes-test';await services.deliver({get:()=>{throw Error('No business read on TEST');}});assert.equal(transports,1);
}
(async()=>{await groups();await smtp();await copies();await worker();await batches();await adapter();console.log('BCC notifications: fixed five-minute window, concurrent deposits/tasks, 246 => 5, club PDF isolation, fresh preferences, partial SMTP/copies, MIME privacy/Reply-To, continuations and TEST hard stop verified without network.');})().catch(error=>{console.error(error);process.exitCode=1;});
