
'use strict';
const assert=require('node:assert/strict');
const api=require('../functions/nap-direct-club-standings');
const {hash}=require('../functions/nap-direct-model');
const marker=hash(['direct-club-standings-v1']);
const input={name:'Engagements-equipes.xlsx',teams:[{
  club:'PAN',label:'Hommes A',members:['DUPONT Jean','LUIS André','MEYER Luc','GARNIER Tom'].map(name=>({name})),
  reserve:{name:'MARTIN Paul'},relays:[],individuals:[{name:'DUPONT Jean',eventCode:'100sf'}]
}]};
const calcEvent={id:'race',eventCode:'100sf',eventLabel:'100 m Surface',sex:'M',phase:'series',date:'2026-12-12',sessionKey:'1',order:1,expectedSeries:1,publication:{series:true,results:true}};
const row={event_id:'race',participant_key:'one',first_name:'Jean',last_name:'DUPONT',club_label:'PAN',birth_year:1988,entry_kind:'individual',series_number:1,lane:1,has_series:1,has_result:1,result_time_raw:'00:42.54',result_time_cs:4254,result_status:''};
let saved={},version=1,receipts=[],rows=[row];
const store={
  scope:id=>['test',id],clock:()=>Date.parse('2026-12-12T10:14:00Z'),
  config:async()=>({version,state:'active'}),
  effectiveState:current=>current.state,
  events:async()=>[{id:'race',publication_state_json:{series:true,results:true}}],
  eventView:event=>({...calcEvent,progress:event.progress}),
  q:async(sql,values)=>{
    if(sql.includes('direct_entries'))return rows;
    assert.equal(values[2],marker);
    if(sql.includes('JSON_UNQUOTE')){
      const full=!sql.includes('THEN 1 END');
      return [Object.fromEntries(['clubs','masters'].map(mode=>{
        const state=saved[mode];
        const content=state?.enabled&&(state.publication?(state.visible&&state.publication):(state.rosterVisible!==false&&state.roster?.teams));
        return [mode,content?(full?content:1):null];
      }))];
    }
    return [{after_json:saved}];
  },
  transaction:async(id,actor,expected,fn)=>{
    assert.equal(expected,version);
    const connection={execute:async(options,values)=>{
      if(options.sql.startsWith('INSERT')){
        assert.equal(values[2],marker);saved=JSON.parse(values[4]);return [{affectedRows:1}];
      }
      return [await store.q(options.sql,values)];
    }};
    const result=await fn(connection,{version});version++;return result;
  },
  journal:async(connection,id,actor,record)=>{receipts.push(record);}
};
const event={level:'national',date:'2026-12-12'},actor={uid:'national-fixture'};
const call=(command,fields={})=>api.command(store,5148,event,actor,{mode:'clubs',command,version,operationKey:'test-operation-'+version,...fields});
(async()=>{
  assert.equal(api.roster(input,'clubs').teams[0].members.length,4);
  assert.throws(()=>api.roster(input,'masters'),/catégorie/);
  assert.throws(()=>api.roster({...input,teams:[...input.teams,...input.teams]},'clubs'),/double/);
  await assert.rejects(api.command(store,1,{level:'regional'},actor,{mode:'clubs',command:'read'}),/nationales/);
  assert.equal((await call('read')).visible,false);
  await call('configure',{enabled:true});
  assert.deepEqual(await api.publicView(store,5148),[]);
  await call('roster',{roster:input});
  assert.deepEqual(await api.publicView(store,5148),['clubs']);
  const engaged=(await api.publicView(store,5148,true)).clubs;
  assert.equal(engaged.kind,'roster');
  assert.deepEqual(engaged.teams[0],{club:'PAN',label:'Hommes A',sex:'M',members:input.teams[0].members,reserve:input.teams[0].reserve});
  await call('visibility',{visible:false});
  assert.deepEqual(await api.publicView(store,5148),[]);
  await call('roster',{roster:input});
  assert.deepEqual(await api.publicView(store,5148,true),{},'Une correction respecte un masquage explicite');
  rows=[{...row,has_result:0}];await assert.rejects(call('publish'),/première épreuve/);
  rows=[row];
  const calculation=(await call('read')).calculation;
  assert.equal(calculation.completeEvents,1);
  assert.equal(calculation.teams[0].points,50);
  await call('publish');assert.deepEqual(await api.publicView(store,5148),[],'Le premier classement respecte aussi le masquage');
  await call('visibility',{visible:true});assert.deepEqual(await api.publicView(store,5148),['clubs']);
  const published=(await api.publicView(store,5148,true)).clubs;
  assert.equal(published.updatedAt,'2026-12-12T10:14:00.000Z');
  assert.equal(published.teams[0].reserve.name,'MARTIN Paul');
  assert.equal(published.teams[0].members[0].results[0].points,50);
  assert.equal(published.general[0].men.members,undefined);
  assert.equal(published.teams[0].members[0].birthYear,undefined);
  await call('visibility',{visible:false});
  assert.deepEqual(await api.publicView(store,5148,true),{});
  await call('publish');assert.deepEqual(await api.publicView(store,5148),[]);
  await call('visibility',{visible:true});assert.deepEqual(await api.publicView(store,5148),['clubs']);
  assert.ok(receipts.every(receipt=>!JSON.stringify(receipt).includes('MARTIN')));
  console.log('Direct classements : export validé, pagination bornée, publication explicite, visibilité et projection publique.');
})().catch(error=>{console.error(error);process.exitCode=1;});
