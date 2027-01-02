import assert from 'node:assert/strict';
import test from 'node:test';
import { buildDirectoryStatement, createDirectoryService, DirectoryInputError, readDirectoryQuery } from '../apps/portal/directory-server.mjs';

test('normalizes search, parameterizes values and rejects invalid filters and mismatched cursors', () => {
  const params = new URLSearchParams({search:"École d'Aix",discipline:'PSP',status:'inactive'});
  const query = readDirectoryQuery(params);
  assert.equal(query.search,'ECOLE D AIX');
  const {sql,values}=buildDirectoryStatement(query);
  assert(sql.includes('UNION SELECT'));
  assert(sql.includes('NOT EXISTS'));
  assert(!sql.includes('ECOLE D AIX'));
  assert.deepEqual(values,['ECOLE D AIX%','ECOLE D AIX%','ECOLE D AIX%','ECOLEDAIX%','PSP']);
  assert.throws(()=>readDirectoryQuery(new URLSearchParams('status=active')),DirectoryInputError);
  const cursor=Buffer.from(JSON.stringify({name:'ABC',id:'9007199254740993',search:'AB',discipline:null,status:null})).toString('base64url');
  assert.equal(readDirectoryQuery(new URLSearchParams({search:'AB',cursor})).cursor.id,'9007199254740993');
  assert.throws(()=>readDirectoryQuery(new URLSearchParams({search:'different',cursor})),DirectoryInputError);
});

test('catalog and paginated directory read in transactions, retain missing discipline as inactive and release connection', async () => {
  const calls=[];
  const conn={
    async query(sql) {
      calls.push(sql);
      if(sql.includes('COUNT(*)')) return [[{count:'3'}]];
      if(sql.includes('GROUP BY d.id')) return [[{code:'NAP',name:'Nage avec palmes',status:'pilote',version:'1',active:'1',dormant:'1'},{code:'PSP',name:'PSP',status:'preparation',version:'1',active:'0',dormant:'0'}]];
      return [[]];
    },
    async execute(sql) {
      calls.push(sql);
      if(sql.includes('SELECT c.id')) return [[{id:'9007199254740993',version:'1',official_name:'A',short_name:'A',city:null,country_code:null,name_search:'A',federal_number:'00123456',nap_referenced:1}]];
      if(sql.includes('SELECT cd.club_id')) return [[{club_id:'9007199254740993',code:'NAP',federal_practice:'unknown',operational_status:'active'}]];
      throw new Error('Unexpected SQL');
    },
    async rollback(){calls.push('ROLLBACK');}, release(){calls.push('RELEASE');},
  };
  const service=createDirectoryService({async getConnection(){return conn;}});
  const catalog=await service.catalog();
  assert.equal(catalog.totalClubs,3);assert.equal(catalog.disciplines[0].inactive,1);assert.equal(catalog.disciplines[1].inactive,3);
  const page=await service.directory(new URLSearchParams());
  assert.equal(page.clubs[0].clubId,'9007199254740993');
  assert.equal(page.clubs[0].federalNumber,'00123456');
  assert.equal(page.clubs[0].disciplines.length,1);
  assert.equal(page.nextCursor,null);
  const none=await service.directory(new URLSearchParams('discipline=PSP&status=active'));
  assert.deepEqual(none,{clubs:[],nextCursor:null});
  assert.equal(calls.filter(s=>s.includes('COUNT(*)')).length,1);
  assert.equal(calls.filter(s=>s.includes('READ ONLY')).length,2);
  assert.equal(calls.filter(s=>s==='ROLLBACK').length,2);
  assert.equal(calls.filter(s=>s==='RELEASE').length,2);
  assert(calls.every(s=>!/^(INSERT|UPDATE|DELETE|ALTER|DROP|CREATE) /i.test(s)));
});


test('uncached admin directory does not aggregate catalogue on each page or search', async()=>{
  const calls=[];
  const conn={
    async query(sql){calls.push(sql);return [[]];},
    async execute(sql,args){calls.push(sql);if(sql.includes('SELECT d.id,EXISTS'))return [args[1]==='PSP'?[{id:'2',has_status:0}]:[]];if(sql.includes('SELECT c.id'))return [[]];throw new Error('Unexpected SQL');},
    async rollback(){},release(){},
  };
  const service=createDirectoryService({async getConnection(){return conn;}},{catalogTtlMs:0});
  assert.deepEqual(await service.directory(new URLSearchParams()),{clubs:[],nextCursor:null});
  assert.deepEqual(await service.directory(new URLSearchParams('search=ABC')),{clubs:[],nextCursor:null});
  assert.deepEqual(await service.directory(new URLSearchParams('discipline=PSP&status=active')),{clubs:[],nextCursor:null});
  await assert.rejects(service.directory(new URLSearchParams('discipline=UNKNOWN&status=active')),DirectoryInputError);
  assert.equal(calls.filter(s=>s.includes('COUNT(*)')||s.includes('GROUP BY d.id')).length,0);
  assert.equal(calls.filter(s=>s.includes('SELECT c.id')).length,2);
});
