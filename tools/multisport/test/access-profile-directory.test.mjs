import test from 'node:test';
import assert from 'node:assert/strict';
import { createAccessProfileDirectory, AccessDirectoryError } from '../apps/server/access-profile-directory.mjs';

function fixture(allowMultisportOnly=async()=>false){
  const profiles=new Map(Array.from({length:28},(_,index)=>{
    const uid='fixture-'+String(index).padStart(2,'0');
    return [uid,{email:uid+'@example.invalid',firstName:'Compte',lastName:String(index),status:index===0?'active':'inactive',capabilities:{'admin.full':index===0,'engagements.club.manage':index===1,unknown:false}}];
  }));
  const authUsers=new Map([...profiles].map(([uid,p])=>[uid,{uid,email:p.email,displayName:'Firebase '+uid,disabled:uid==='fixture-01'}]));
  const calls=[];
  const snapshot=(uid)=>({id:uid,exists:profiles.has(uid),data:()=>profiles.get(uid)});
  const db={collection(name){assert.equal(name,'users');return {doc(uid){return {async get(){calls.push(['profile',uid]);return snapshot(uid);}};},orderBy(key){assert.equal(key,'fixture-document-id');let after=null,max=0;return {startAfter(uid){after=uid;return this;},limit(n){max=n;return this;},async get(){calls.push(['page',after,max]);return {docs:[...profiles.keys()].filter(uid=>after===null||uid>after).slice(0,max).map(snapshot)};}};}};}};
  const auth={async getUser(uid){calls.push(['auth-uid',uid]);if(!authUsers.has(uid))throw Object.assign(Error(),{code:'auth/user-not-found'});return authUsers.get(uid);},async getUserByEmail(email){calls.push(['auth-email',email]);const user=[...authUsers.values()].find(user=>user.email===email);if(!user)throw Object.assign(Error(),{code:'auth/user-not-found'});return user;}};
  return {service:createAccessProfileDirectory({db,auth,documentId:()=> 'fixture-document-id',allowMultisportOnly}),profiles,authUsers,calls};
}

test('account directory is bounded, uses existing profile documents and exact Firebase UID',async()=>{
 const x=fixture();
 const first=await x.service.list(new URLSearchParams());assert.equal(first.accounts.length,25);assert.equal(first.accounts[0].legacyGeneral,true);assert.equal(first.accounts[1].legacyGeneral,false);assert(first.nextCursor);
 const second=await x.service.list(new URLSearchParams({cursor:first.nextCursor}));assert.equal(second.accounts.length,3);assert.equal(second.nextCursor,null);assert.equal(new Set([...first.accounts,...second.accounts].map(a=>a.uid)).size,28);
 assert.deepEqual(x.calls,[['page',null,26],['page','fixture-24',26]]);
 for(const invalid of ['cursor=bad!','search=a&cursor=abc','search=a&search=b','sort=email'])await assert.rejects(x.service.list(new URLSearchParams(invalid)),AccessDirectoryError);
 const byUid=await x.service.list(new URLSearchParams({search:'fixture-01'}));assert.equal(byUid.accounts[0].uid,'fixture-01');assert.equal(byUid.accounts[0].firebaseStatus,'inactive');
 const byEmail=await x.service.list(new URLSearchParams({search:'fixture-00@example.invalid'}));assert.equal(byEmail.accounts[0].uid,'fixture-00');assert.equal(byEmail.accounts[0].displayName,'Firebase fixture-00');
 assert.equal((await x.service.list(new URLSearchParams({search:'nope@example.invalid'}))).accounts.length,0);
});

test('target grant requires both an active NAP profile and an existing enabled Firebase account',async()=>{
 const x=fixture();
 const active=await x.service.target('fixture-00');assert.equal(active.targetActive,true);assert.deepEqual(active.legacyCapabilities,['admin.full']);
 const disabled=await x.service.target('fixture-01');assert.equal(disabled.targetActive,false);assert.equal(disabled.account.firebaseStatus,'inactive');assert.deepEqual(disabled.legacyCapabilities,['engagements.club.manage']);
 x.profiles.set('fixture-02',{email:'fixture-02@example.invalid',status:'active'});x.authUsers.delete('fixture-02');
 const stale=await x.service.target('fixture-02');assert.equal(stale.targetActive,false);assert.equal(stale.account.firebaseStatus,'unknown');
 x.profiles.delete('fixture-03');const orphan=await x.service.target('fixture-03');assert.equal(orphan.targetActive,false);
 await assert.rejects(x.service.target('unknown'),e=>e.code==='ACCOUNT_NOT_FOUND');
 await assert.rejects(x.service.target('bad/uid'),e=>e.code==='INVALID_UID');
 const detailed=await x.service.detail('fixture-00',{detail:async uid=>({uid,msStatus:'unregistered',revision:null,grants:[]})});assert.equal(detailed.msStatus,'unregistered');assert.equal(detailed.legacyGeneral,true);assert.deepEqual(detailed.grants,[]);
});

test('a deleted Firebase identity can be found by exact UID to revoke stored Multisport rights only', async()=>{
 const x=fixture();
 const uid='fixture-00';x.profiles.delete(uid);x.authUsers.delete(uid);
 const access={summaries:async uids=>uids.map(value=>({uid:value,msStatus:value===uid?'active':'unregistered'})),detail:async value=>({uid:value,msStatus:'active',revision:'1',grants:[]})};
 const page=await x.service.list(new URLSearchParams({search:uid}),access);
 assert.deepEqual(page.accounts,[{uid,email:null,displayName:null,firebaseStatus:'unknown',legacyGeneral:false}]);
 assert.equal((await x.service.list(new URLSearchParams({search:'absent'}),access)).accounts.length,0);
 const target=await x.service.target(uid,access);assert.equal(target.targetActive,false);
 const detail=await x.service.detail(uid,access);assert.equal(detail.msStatus,'active');assert.equal(detail.firebaseStatus,'unknown');assert.deepEqual(detail.legacyCapabilities,[]);
 await assert.rejects(x.service.target('absent',access),error=>error.code==='ACCOUNT_NOT_FOUND');
});

test('a verified Firebase identity without NAP profile is assignable only after workflow schema readiness',async()=>{
 let ready=false;const x=fixture(async()=>ready),uid='fixture-03';x.profiles.delete(uid);x.authUsers.get(uid).emailVerified=true;
 assert.equal((await x.service.target(uid)).targetActive,false);
 ready=true;assert.equal((await x.service.target(uid)).targetActive,true);
 assert.equal((await x.service.list(new URLSearchParams({search:uid}))).accounts[0].firebaseStatus,'active');
 x.authUsers.get(uid).disabled=true;assert.equal((await x.service.target(uid)).targetActive,false);
});
