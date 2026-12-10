(function(global){
  'use strict';
  const year=2026;
  const normalize=value=>String(value??'').normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase()
    .replaceAll('œ','oe').replaceAll('æ','ae').replace(/[^a-z0-9]+/g,' ').trim();
  const birth=value=>String(value??'').match(/(?:^|[-/])((?:19|20)\d{2})(?=$|[-/])/)?.[1]||'';
  const personName=row=>[row.lastName,row.firstName].filter(Boolean).join(' ');
  const nameKeys=row=>[personName(row),[row.firstName,row.lastName].filter(Boolean).join(' ')];
  const identity=(name,year)=>name&&year?normalize(name)+'|'+year:'';
  const sex=value=>({F:'F',H:'M',M:'M',X:'X'}[String(value??'').toUpperCase()]||'');
  function rowSex(row,event){
    if(event.sex!=='X'||row.kind==='relay')return event.sex;
    const prefix=String(row.category??'').toUpperCase().match(/^[FH](?=(?:[A-Z]{1,2}|\d+\+?)$)/)?.[0];
    return sex(prefix);
  }
  function category(value){
    const code=normalize(value).replace(/\s/g,'').toUpperCase();
    const master=String(value??'').toUpperCase().match(/^[FHM]?(30|40|50|60|70|80|90)\+$/);
    if(master)return 'M'+master[1]+'+';
    const short=code.match(/^[FHX]?(PO|BE|MI|CA|JU|SE|P|B|M|C|J|S)$/)?.[1];
    return ({PO:'P',POUSSIN:'P',POUSSINS:'P',BE:'B',BENJAMIN:'B',BENJAMINS:'B',MI:'M',MINIME:'M',MINIMES:'M',CA:'C',CADET:'C',CADETTE:'C',CADETS:'C',CADETTES:'C',JU:'J',JUNIOR:'J',JUNIORS:'J',SE:'S',SENIOR:'S',SENIORS:'S'}[short||code]||short||code);
  }
  const names={P:'Poussin',B:'Benjamin',M:'Minime',C:'Cadet',J:'Junior',S:'Senior'};
  const categoryName=value=>names[category(value)]||value;
  const raceCode=value=>String(value??'').toLowerCase().replace(/-mi$/,'').replace(/[\s×]/g,character=>character==='×'?'x':'');
  function protocolCourse(value){
    const label=normalize(String(value??'').replaceAll('×','x'));
    const distance=label.match(/^(\d+(?:\s*x\s*\d+)?)\s*m\b/)?.[1].replace(/\s/g,'');
    if(!distance)return '';
    const technique=label.replace(/^\d+(?:\s*x\s*\d+)?\s*m\s*/,'');
    const style=/^(?:sbi|sb|multi|surface bipalmes)\b/.test(technique)?'sbi':
      /^(?:bipalmes|bi|bf)\b/.test(technique)?'bi':/^(?:immersion|is)\b/.test(technique)?'is':
      /^(?:apnee|ap)\b/.test(technique)?'ap':/^(?:surface|sf)\b/.test(technique)?'sf':'';
    return style?distance+style:'';
  }
  function ageLabels(value){
    const text=normalize(value);
    return [...(/\bjuniors?\b/.test(text)?['Junior']:[]),...(/\bseniors?\b/.test(text)?['Senior']:[])];
  }
  function add(map,key,value){
    if(!key)return;
    const values=map.get(key)||new Set();values.add(value);map.set(key,values);
  }
  function history(core,frise){
    if(!core?.version||core.version!==frise?.version)throw Error('Le palmarès a changé pendant le chargement.');
    const national=core.data,international=core['international-data'],archive=frise.internationalArchive;
    if(!Array.isArray(national?.rows)||!international?.people||!Array.isArray(international.editions)||!Array.isArray(archive?.editions))throw Error('Palmarès NAP incomplet.');
    const profiles=new Map(),index=new Map(),linked=new Map(),aliases=new Map();
    const corrections=new Map((core.identityEdits?.profiles||[]).map(row=>[row.historical,row]));
    const redirects=new Map((core.identityEdits?.redirects||[]).map(row=>[row.from,row.to]));
    function resolved(id){
      for(let limit=0;limit<32&&redirects.has(id);limit++)id=redirects.get(id);
      return id;
    }
    function profile(id){
      if(!profiles.has(id))profiles.set(id,{teams:new Set(),awards:[],medals:[]});
      return profiles.get(id);
    }
    function indexPerson(id,name,year){
      const correction=corrections.get(id);
      add(index,identity(name,birth(correction?.birthYear??year)),id);
      if(correction)add(index,identity(correction.name,birth(correction.birthYear)),id);
    }
    for(const link of core.links||[])if(link.napId)add(linked,String(link.napId),resolved(link.historical));
    for(const row of national.rows){
      const yearOfBirth=birth(row.b),canonical=row.canonical||row.n;
      if(!canonical)continue;
      const source=[row.s,String(canonical).toLowerCase().normalize('NFD').replace(/[^a-z0-9]/g,''),yearOfBirth||[row.y,row.cl].join('-')].join('|');
      const id=resolved(source);
      for(const name of [canonical,row.n,row.alias,row.sourceName])indexPerson(id,name,yearOfBirth);
      if(Number(row.y)!==year||row.f!=='Championnat'||row.d!=='Piscine'||!['Junior','Senior'].includes(row.division))continue;
      const course=protocolCourse(row.e),rank=Number(row.r);
      if(course&&rank>=1&&rank<=3)profile(id).awards.push({course,rank,division:row.division,event:row.e,sex:sex(row.s),time:row.t});
    }
    for(const [raw,person] of Object.entries(international.people)){
      const id=resolved(person.national||raw);
      for(const name of [person.name,...(person.aliases||[])]){
        indexPerson(id,name,person.birth);
        add(aliases,normalize(name),id);
      }
    }
    const byEdition=new Map(international.editions.map(row=>[String(row.id),row]));
    const medalRows=new Map((archive.medailles||[]).filter(row=>Number(row.annee)===year).map(row=>[String(row.id),row]));
    for(const edition of archive.editions.filter(row=>Number(row.annee)===year&&['Mondiaux','Européens'].includes(row.famille)&&!/\bdemonstration\b/.test(normalize(row.titre)))){
      const summary=byEdition.get(String(edition.id));
      if(!summary)continue;
      const roster=new Set([...summary.results,...summary.medals].flatMap(row=>row.athletes).concat(summary.proofs.map(row=>row.athlete))
        .map(id=>resolved(international.people[id]?.national||id)));
      const titleAges=ageLabels(edition.titre);
      if(titleAges.length<2){
        const level=titleAges[0]||'Senior';
        for(const id of roster)profile(id).teams.add(level);
      }
      const addAges=(name,label)=>{
        const ids=[...(aliases.get(normalize(name))||[])].filter(id=>roster.has(id));
        if(ids.length===1)for(const level of ageLabels(label))profile(ids[0]).teams.add(level);
      };
      if(titleAges.length===2){
        for(const row of edition.resultats||[]){
          if(!row.source||row.ocr)continue;
          const members=[...(row.rel||[]),...(row.compositionEquipe||[]),...(row.contributionsEquipe||[]).map(person=>person.nom)];
          for(const name of members.length?members:[row.nom])addAges(name,row.categorie||row.epreuve);
        }
        for(const row of edition.preuvesCategories||[])for(const name of row.nageurs||[])addAges(name,row.categorie);
      }
      for(const medal of summary.medals){
        const detail=medalRows.get(String(medal.id)),rank=Number(medal.rank);
        if(!detail||rank<1||rank>3)continue;
        for(const personId of new Set(medal.athletes)){
          const id=resolved(international.people[personId]?.national||personId);
          const target=profile(id);
          for(const level of ageLabels(detail.categorie))target.teams.add(level);
          if(!target.medals.some(row=>row.id===String(medal.id)))target.medals.push({
            id:String(medal.id),rank,course:detail.milieu==='Piscine'?protocolCourse(detail.epreuve):'',
            event:detail.epreuveAffichee||detail.epreuve,time:detail.temps,meet:edition.famille+' · '+(detail.lieu||edition.lieu)
          });
        }
      }
    }
    return {profiles,index,linked};
  }
  function achievement(index,row){
    if(!index||row.kind==='relay'||!row.firstName||!row.lastName)return null;
    const ids=new Set(nameKeys(row).flatMap(name=>[...(index.index.get(identity(name,birth(row.birthYear)))||[])]));
    if(ids.size!==1)return null;
    const [id]=ids,verified=index.linked.get(String(row.swimmerId||''));
    return verified&&!verified.has(id)?null:index.profiles.get(id)||null;
  }
  function clubDirectory(result){
    if(!Array.isArray(result?.clubs))throw Error('Annuaire NAP indisponible.');
    const ids=new Map(),codes=new Map();
    for(const club of result.clubs){
      const name=String(club.clubName||'').trim();
      if(!name)continue;
      if(club.clubId)ids.set(String(club.clubId),name);
      add(codes,String(club.clubCode||'').trim().toUpperCase(),name);
    }
    return {ids,codes};
  }
  function clubName(directory,row){
    if(!directory)return row.club;
    const fromId=directory.ids.get(String(row.clubId||''));
    const label=String(row.club||'').trim(),code=label.toUpperCase();
    const matches=directory.codes.get(code);
    const team=!matches&&/^(.+)_(\d+)$/.exec(code);
    if(team){
      const clubs=directory.codes.get(team[1]);
      const name=fromId||(clubs?.size===1&&[...clubs][0]);
      return name?name+' · équipe '+team[2]:label;
    }
    if(fromId)return fromId;
    if(matches?.size===1)return [...matches][0];
    const relay=row.kind==='relay'&&/^(.*?)(?:\s+|-)(\d+)$/.exec(code);
    const base=relay&&directory.codes.get(relay[1]);
    return base?.size===1?[...base][0]+' '+relay[2]:label;
  }
  const france=record=>['RF','RFJ'].includes(record.recordType);
  const individual=row=>row.kind!=='relay';
  const recordCategory=record=>category(record.category);
  function references(competition,entries,event,records){
    if(!competition||!event||!records)return [];
    const pool=String(competition.poolLength),rf=pool==='50'&&competition.timingType==='electronic';
    if(pool!=='25'&&pool!=='50')return [];
    const groups=new Map();
    for(const row of entries){
      const group=rowSex(row,event);
      if(!group)continue;
      if(!groups.has(group))groups.set(group,{categories:new Set(),relay:row.kind==='relay'});
      groups.get(group).categories.add(category(row.category));
    }
    const seen=new Set(),course=raceCode(event.eventCode);
    return [...(records.franceRecords||[]),...(records.records||[])].filter(record=>{
      const group=groups.get(sex(record.sex)),type=record.recordType||'MPF',cat=recordCategory(record);
      if(!group||record.placeholderRecord||raceCode(record.course)!==course)return false;
      if(france(record)){
        if(!rf||record.bassin&&String(record.bassin)!=='50'||record.relayType==='france')return false;
        if(type==='RFJ'&&!group.categories.has('J'))return false;
      }else if(!group.categories.has(cat)||record.bassin&&String(record.bassin)!==pool)return false;
      if(Boolean(record.relayType||/^\d+x/.test(raceCode(record.course)))!==group.relay)return false;
      const key=[record.sex,type,cat,record.value,record.swimmer].join('|');
      if(seen.has(key))return false;
      seen.add(key);return true;
    }).sort((a,b)=>Number(france(b))-Number(france(a))||Number(b.recordType==='RF')-Number(a.recordType==='RF'));
  }
  function holds(row,event,record){
    if(!individual(row)||!row.firstName||!row.lastName||record.relayType||
      sex(record.sex)!==rowSex(row,event))return false;
    const a=identity(record.swimmer,birth(record.birthYear||record.birthDate));
    return Boolean(a&&nameKeys(row).some(name=>identity(name,birth(row.birthYear))===a)&&
      !(row.swimmerId&&record.swimmerId&&String(row.swimmerId)!==String(record.swimmerId)));
  }
  function gap(row,event,refs){
    if(!individual(row)||row.seed?.status!=='known'||!(row.seed.cs>0))return null;
    const distance=Number(raceCode(event.eventCode).match(/^(\d+)/)?.[1]);
    const threshold={50:30,100:50,200:100,400:200,800:300,1500:500}[distance];
    if(!threshold)return null;
    const runnerSex=rowSex(row,event),cat=category(row.category);
    let nearest=null;
    for(const record of refs){
      if(sex(record.sex)!==runnerSex||record.relayType||!(Number(record.value)>0))continue;
      if(record.recordType==='RFJ'&&cat!=='J'||!france(record)&&recordCategory(record)!==cat)continue;
      const delta=row.seed.cs-Number(record.value);
      if(delta>0&&delta<=threshold&&(!nearest||delta<nearest.delta))nearest={delta,record};
    }
    return nearest;
  }
  function title(row,event,profile){
    if(!profile)return [];
    return [...new Set(profile.awards.filter(award=>award.rank===1&&award.sex===rowSex(row,event)&&award.course===raceCode(event.eventCode)).map(award=>award.division))];
  }
  const api={year,normalize,birth,identity,category,categoryName,raceCode,protocolCourse,history,achievement,clubDirectory,clubName,references,rowSex,holds,gap,title};
  global.LivePalmesDirectSpeakerData=api;if(typeof module==='object'&&module.exports)module.exports=api;
})(typeof window==='undefined'?globalThis:window);
