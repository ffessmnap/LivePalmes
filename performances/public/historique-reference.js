
'use strict';
const {rows,docs,teams,clubs:archiveClubs}=JSON.parse(document.querySelector('#data').textContent);
const clubs={
 ...archiveClubs,
 pan:{
  name:"Pays d'Aix Natation",code:'PAN',
  aliases:[...new Set(['PAN',"Pays d'Aix Natation",'AN','Aix Natation',...(archiveClubs.pan?.aliases??[]),...(archiveClubs.an?.aliases??[])])]
 }
};
const clubKey=key=>key==='an'?'pan':key;
const byId=new Map(docs.map(d=>[d.id,d]));
const $=id=>document.getElementById(id);
const h=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const norm=x=>String(x??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
const keyname=x=>norm(x).replace(/[^a-z0-9]/g,'');
const order=(a,b)=>String(a).localeCompare(String(b),'fr',{numeric:true,sensitivity:'base'});
const unique=a=>[...new Set(a)].sort(order);
const seconds=t=>String(t).split(':').reduce((s,v)=>s*60+Number(v),0);
const fmt=t=>t?String(t).replace('.',','):'Non indiqué';
const age=r=>r.b?r.y-r.b:null;
const person=r=>[r.s,keyname(nameOf(r)),r.b||[r.y,r.cl].join('-')].join('|');
const medal=['','Or','Argent','Bronze'];
const disciplines=['Piscine','Eau libre'];
const bothDisciplines='Piscine et eau libre';
const scopes=[bothDisciplines,...disciplines];
const savedFilters=new Map(scopes.map(d=>[d,{}]));
const athleteSearches=new Map();
const clubFilters={query:''};
const collectivePodiums=teams.map(t=>({...t,division:t.c,collective:t.f}));
const clubMedals=[...rows.filter(r=>r.club),...collectivePodiums.filter(t=>t.club)];
const isDirectory=v=>v==='Par nageur'||v==='Par club'||v==='Frise';
const canOpenView=(d,v)=>['Archives','Frise','Par nageur'].includes(v)||availableViews(d).includes(v);
let view='Frise',discipline=bothDisciplines,lastDiscipline='Piscine',state={},page=0,selected=null;
function availableViews(d){
 const pool=d==='Piscine'||d===bothDisciplines&&lastDiscipline==='Piscine';
 return pool?['Podiums','Par club','Courbes']:['Podiums','Par club'];
}
function medalsForTeam(t){
 return t.members.map(member=>({
  d:t.d, y:t.y, division:t.c, raw:t.raw, e:t.e, r:t.r, cl:t.cl, club:t.club, t:t.t, id:t.id, p:t.p,
  n:member.n, canonical:member.canonical, s:member.s, b:member.b, collective:t.f, leg:member.t, team:t.n, evidence:member.evidence
 }));
}
const collectiveResults=teams.flatMap(medalsForTeam);
const inScope=r=>discipline===bothDisciplines||r.d===discipline;
const discRows=()=>rows.filter(inScope);
const careerRows=()=>[...discRows(),...collectiveResults.filter(inScope)];
const quickSearch=()=>view==='Par nageur'?athleteSearches.get(discipline):undefined;
const preferences=()=>view==='Par club'?clubFilters:view==='Courbes'?chartFilters:view==='Archives'?coverageFilters.get(discipline):quickSearch()??savedFilters.get(discipline);
function changeView(next,athlete=null){
 historySection=sectionFor(next);
 if(next==='Frise')discipline=timelineDiscipline;
 if(next==='Courbes'&&view!=='Courbes')chartFilters.cat='Senior';
 if(next==='Par nageur'&&view!=='Par nageur'&&discipline!==bothDisciplines){
  const previous=savedFilters.get(discipline);
  const combined=savedFilters.get(bothDisciplines);
  const lookup=athleteSearches.get(bothDisciplines);
  for(const key of ['cat','sex','query']){
   if(!Object.hasOwn(previous,key))continue;
   combined[key]=previous[key];
   if(lookup&&key!=='query')lookup[key]=previous[key];
  }
  discipline=bothDisciplines;
  $('quick-name').value=lookup?.query??combined.query??'';
 }
 if(next==='Par club'&&view!=='Par club'&&athlete==null){
  discipline=bothDisciplines;
  $('quick-name').value=clubFilters.query;
 }
 if(!isDirectory(next)&&discipline===bothDisciplines)discipline=lastDiscipline;
 if(view==='Par club'&&next!=='Par club'){
  $('quick-name').value=athleteSearches.get(discipline)?.query??'';
 }
 view=next;
 page=0;
 selected=athlete;
 render();
}
function switches(id,values,current,onClick){
  const wrap=$(id);wrap.replaceChildren();
  for(const value of values){
   const button=document.createElement('button');
   button.type='button';
   button.textContent=value;
   if(id==='disc')formatDisciplineButton(button,value);
   button.setAttribute('aria-pressed',String(value===current));
   button.onclick=()=>{
    const restoreFocus=document.activeElement===button;
    onClick(value);
    if(restoreFocus&&!button.isConnected){
     wrap.querySelector('button[aria-pressed="true"]')?.focus({preventScroll:true});
    }
   };
   wrap.append(button);
  }
}
function applyFilter(key,value){
 preferences()[key]=value;
 page=0;
 selected=view==='Par club'?$('club-name')?.dataset.club??selected:null;
 render();
}
function filterButtons(caption,key,values,choices,preferred=''){
 const available=new Set(values);
 const enabled=choices.filter(([value])=>!value||available.has(value));
 if(!enabled.some(([value])=>value===state[key]))state[key]=enabled.find(([value])=>value===preferred)?.[0]??enabled[0]?.[0]??'';
 const field=document.createElement('fieldset');
 field.className='filter-buttons';
 field.id='f-'+key;
 const legend=document.createElement('legend');
 legend.textContent=caption;
 field.append(legend);
 const buttons=document.createElement('div');
 for(const [value,label] of choices){
  const button=document.createElement('button');
  button.type='button';
  button.textContent=label;
  button.disabled=Boolean(value)&&!available.has(value);
  button.setAttribute('aria-pressed',String(value===state[key]));
  button.onclick=()=>{
   if(value===state[key])return;
   const restoreFocus=document.activeElement===button;
   applyFilter(key,value);
   if(restoreFocus)$('f-'+key).querySelector('[aria-pressed="true"]')?.focus({preventScroll:true});
  };
  buttons.append(button);
 }
 field.append(buttons);
 $('filters').append(field);
}
function select(caption,key,values,all=null,preferred=null,container=$('filters')){
  const options=unique(values);if(key==='age')options.sort((a,b)=>bandOrder.indexOf(a)-bandOrder.indexOf(b));if(key==='year')options.reverse();if(all!==null)options.splice(key==='year'&&options.length?1:0,0,'');
  if(!options.includes(state[key]))state[key]=options.includes(preferred)?preferred:(options[0]??'');
  const l=document.createElement('label');l.textContent=caption;const el=document.createElement('select');el.id='f-'+key;
  for(const v of options)el.add(new Option(key==='event'&&v?courseLabel(v):String(v||all),v));
  el.disabled=!options.length;
  el.value=state[key];
  el.onchange=()=>{
   const restoreFocus=document.activeElement===el;
   applyFilter(key,el.value);
   if(restoreFocus)$('f-'+key).focus({preventScroll:true});
  };
  l.append(el);container.append(l);
}
function search(caption,container=$('filters')){
  const l=document.createElement('label');l.textContent=caption;const el=document.createElement('input');el.type='search';el.id='search';el.placeholder='Nom ou prénom';el.value=state.query;
  el.oninput=()=>{preferences().query=state.query=el.value;page=0;selected=null;renderBody();};l.append(el);container.append(l);
}
const source=r=>{const d=byId.get(r.id);if(!d)return '';const web=d.format==='web';const label=web?'Compte rendu':'p. '+r.p;return '<a target="_blank" rel="noopener" href="'+h(d.local?d.local+(web?'':'#page='+r.p):d.url+(!web&&/\.pdf$/i.test(d.url)?'#page='+r.p:''))+'\">'+label+'</a>';};
const poolTitle=r=>r.raw+(r.b?' · '+age(r)+' ans':'');
function table(head,body,layout=''){return '<div class="table"><table class="'+layout+'"><thead><tr>'+head.map(v=>'<th scope="col">'+h(v)+'</th>').join('')+'</tr></thead><tbody>'+body.map(tr=>'<tr>'+tr.map(v=>'<td>'+v+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>'}
function paged(a,fn,head,layout=''){
  let pages=Math.max(1,Math.ceil(a.length/35));page=Math.min(page,pages-1);
  if(!a.length)return '<p>Aucun résultat pour cette sélection.</p>';
  const nav=pages>1?'<div class="pager"><button id="prev" '+(page===0?'disabled':'')+'>Précédent</button><span>Page '+(page+1)+' sur '+pages+'</span><button id="next" '+(page===pages-1?'disabled':'')+'>Suivant</button></div>':'';
  return table(head,a.slice(page*35,page*35+35).map(fn),layout)+nav;
}
function bindPager(){for(const [id,delta] of [['prev',-1],['next',1]])if($(id))$(id).onclick=()=>{page+=delta;renderBody();};}
function showChart(rs){
 const gold=rs.filter(r=>r.r===1).sort((a,b)=>a.y-b.y||order(a.n,b.n));
 const pts=gold.filter(chartHasTime);
 if(!pts.length){$('plot').innerHTML='<p>Aucun temps de victoire renseigné pour cette sélection.</p>';return;}
 let lo=Math.min(...pts.map(r=>seconds(r.t))),hi=Math.max(...pts.map(r=>seconds(r.t)));const pad=Math.max((hi-lo)*.14,.5);lo=Math.max(0,lo-pad);hi+=pad;
 let first=pts[0].y,last=pts.at(-1).y;const W=window.innerWidth<620?420:800,H=255,X=58,Y=24,bottom=215;
 const x=y=>first===last?(W+X)/2:X+13+(y-first)/(last-first)*(W-X-41);
 const yp=t=>Y+(hi-t)/(hi-lo)*(bottom-Y);
 const tl=s=>{const ds=Math.round(s*10);const m=Math.floor(ds/600);return m+':'+String(Math.floor(ds%600/10)).padStart(2,'0')+','+ds%10};
 let svg='<svg viewBox="0 0 '+W+' 255" role="group" aria-label="'+h('Temps des vainqueurs, '+state.event+', '+state.cat)+'">';
 for(let i=0;i<4;i++){let v=lo+(hi-lo)*i/3,y=yp(v);svg+='<line x1="58" x2="'+(W-18)+'" y1="'+y+'" y2="'+y+'" stroke="#d0dbd7"/><text x="50" y="'+(y+4)+'" text-anchor="end">'+tl(v)+'</text>';}
 const ticks=unique(pts.map(r=>r.y)).map(Number);let lastX=-100;for(const yr of ticks){if(x(yr)-lastX<51&&yr!==last)continue;if(yr!==last&&x(last)-x(yr)<52)continue;lastX=x(yr);svg+='<text x="'+x(yr)+'" y="241" text-anchor="middle">'+yr+'</text>';}
 const colors=['#006b6e','#a64719','#575998','#855779','#626e1e','#1e5789']; const cats=unique(pts.map(r=>r.division)); const previous=new Map();for(const r of pts){const xx=x(r.y),yy=yp(seconds(r.t));
 const k=r.division,color=colors[cats.indexOf(k)%colors.length],prev=previous.get(k); if(prev&&r.y>prev.y)svg+='<line x1="'+x(prev.y)+'" y1="'+yp(seconds(prev.t))+'" x2="'+xx+'" y2="'+yy+'" stroke="'+color+'" stroke-width="3"/>';
 svg+='<circle cx="'+xx+'" cy="'+yy+'" r="5" fill="'+color+'" stroke="white" stroke-width="2" role="button" tabindex="-1" data-chart-year="'+r.y+'" data-chart-name="'+h(chartWinnerName(r))+'" data-chart-time="'+h(fmt(r.t))+'" aria-label="'+h([r.y,chartWinnerName(r),fmt(r.t)].join(' · '))+'"></circle>';previous.set(k,r);
 }
 $('plot').innerHTML=svg+'</svg>'+(cats.length>1?'<div class="metrics">'+cats.map((k,i)=>'<span style="color:'+colors[i%colors.length]+'">● '+h(k)+'</span>').join('')+'</div>':'')+'<p class="note">Survolez ou touchez un point pour voir le chrono. Le trait relie les années pour lesquelles un chrono est disponible.'+'</p>';
 bindChartPoints();
}
function eligible({fullPodiums=false}={}){
 let rs=view==='Par nageur'?careerRows():['Podiums','Courbes'].includes(view)?rowsForPodiumType(discRows()):discRows();
 if(state.cat)rs=rs.filter(r=>r.division===state.cat);
 if(state.sex)rs=rs.filter(r=>r.s===state.sex);
 if(view==='Courbes')rs=rs.filter(r=>!r.distanceAbsente&&r.e===state.event);
 if(view==='Podiums'&&state.event)rs=rs.filter(r=>r.e===state.event);
 if(view==='Podiums'&&state.year)rs=rs.filter(r=>r.y===Number(state.year));
 return rs;
}

const ageBands=[
 [9,'Poussin · 9 ans ou moins'],[11,'Benjamin · 10–11 ans'],[13,'Minime · 12–13 ans'],
 [15,'Cadet · 14–15 ans'],[17,'Junior · 16–17 ans'],[39,'Senior · 18–39 ans'],
 [49,'Master 40+ · 40–49 ans'],[59,'Master 50+ · 50–59 ans'],[69,'Master 60+ · 60–69 ans'],
 [79,'Master 70+ · 70–79 ans'],[Infinity,'Master 80+ · 80 ans ou plus']
];
const unknownAge='Naissance à établir';
const master30='Master 30+ · 30–39 ans';
const bandOrder=ageBands.map(pair=>pair[1]);bandOrder.splice(6,0,master30);bandOrder.push(unknownAge);
const yearRule='<a href="Reglement-NAP-2026.pdf#page=7" target="_blank" rel="noopener">Catégories FFESSM, règlement NAP d’octobre 2026, p. 7</a>';
function band(r){const a=age(r);if(a==null){if(r.ageRange){const [low,high]=r.ageRange;const category=v=>ageBands.find(([end])=>v<=end)[1];if(category(low)===category(high))return category(low);}return unknownAge;}if(r.f==='Championnat Masters'&&a>=30&&a<=39)return master30;return ageBands.find(([end])=>a<=end)[1];}
function birthCell(r){
 if(!r.b)return r.birthNote?'<details><summary>À vérifier</summary>'+h(r.birthNote)+'</details>':'—';
 const proof=r.birthProof;if(!proof)return String(r.b);
 const doc=byId.get(proof.id);
 const href=proof.local||(doc?.local?doc.local+'#page='+proof.p:proof.url||doc?.url);
 const label=proof.p?'p. '+proof.p:'source';
 const title=proof.why||proof.label||'Année de naissance publiée dans une autre édition';
 const printed=r.birthPrinted&&r.birthPrinted!==r.b?' <small>('+h(r.birthPrinted)+' dans ce protocole)</small>':'';
 const bridge=proof.bridge&&byId.get(proof.bridge.id);
 const idLink=bridge&&bridge.local?' · <a target="_blank" rel="noopener" title="'+h(proof.bridge.n)+'" href="'+h(bridge.local+'#page='+proof.bridge.p)+'">identité '+h(proof.bridge.year)+'</a>':'';
 return String(r.b)+printed+' · <a target="_blank" rel="noopener" title="'+h(title)+'" href="'+h(href)+'">'+h(label)+'</a>'+idLink;
}
function ageCell(r){return h(band(r))+(r.b?'<br><small>'+age(r)+' ans en '+r.y+'</small>':r.ageRange?'<br><small>'+h(r.c)+' selon le protocole</small>':'');}
const nameOf=r=>r.canonical||r.n;
function athleteDisplayName(result){
 const name=nameOf(result).trim();
 const parts=name.split(/\s+/);
 const given=parts.findIndex((part,i)=>i>0&&(/\p{Ll}/u.test(part)||/^(?:\p{Lu}\.)+$/u.test(part)));
 if(given<1||parts.slice(0,given).some(part=>/\p{Ll}/u.test(part)))return name;
 return [...parts.slice(given),...parts.slice(0,given)].join(' ');
}
function printedName(r){return h(nameOf(r))+(r.canonical&&r.canonical!==r.n?'<br><small>Protocole : '+h(r.n)+'</small>':'');}
function eventCell(r){return r.epreuveSource?'<span title="'+h(r.epreuveSource)+'">'+h(courseLabel(r.e))+'</span>':h(courseLabel(r.e));}
function clubLabel(result,label=result.cl){
 if(clubKey(result.club)!=='pan')return label;
 return (label||clubs.pan.name).replace(/^(?:Pays d['’]Aix Natation|Aix Natation|PAN|AN)(?=$|\s)/i,clubs.pan.name);
}
function clubLink(result,description=result.cl){
 const label=h(clubLabel(result,description));
 const key=clubKey(result.club);
 if(!key)return label;
 const route=new URLSearchParams({vue:'Par club',discipline:result.d,club:key});
 return '<a class="club-link" data-open-club="'+h(key)+'" href="#'+h(route.toString())+'">'+label+'</a>';
}
function podiumSources(group){
 const distinct=new Map(group.map(result=>[result.id+'|'+result.p,result]));
 const links=[...distinct.values()].map(source).filter(Boolean);
 return links.length?'<div class="podium-sources">'+links.join(' · ')+'</div>':'';
}
function athleteLink(result,label,style){
 const id=person(result);
 const name=athleteDisplayName(result);
 const route=new URLSearchParams({vue:'Par nageur',discipline:bothDisciplines,nageur:name,athlete:id});
 return '<a class="'+style+'" data-open-athlete="'+h(id)+'" data-athlete-query="'+h(name)+'" href="#'+h(route.toString())+'">'+label+'</a>';
}
function podiumMedal(result, matches){
 if(!result.length)return '<span class="muted" aria-label="Place non documentée">—</span>';
 return result.map(r=>{
  if(r.collective)return collectivePodiumMedal(r,result);
  const name=h(nameOf(r));
  const heading=state.query&&matches.has(r)?'<mark>'+name+'</mark>':name;
  const tied=r.exAequo?' <small>ex æquo</small>':'';
  const club=r.cl?' · '+clubLink(r):'';
  return '<div class="podium-medal"><strong>'+athleteLink(r,heading,'podium-athlete-link')+'</strong>'+tied
   +'<br><span class="podium-time">'+h(fmt(r.t))+'</span><span class="muted">'+club+'</span></div>';
 }).join('');
}
function podiumTable(results){
 const matches=new Set(results);
 const groups=new Map();
 for(const r of eligible({fullPodiums:true})){
  const key=JSON.stringify([r.y,r.e,r.division,r.s]);
  if(!groups.has(key))groups.set(key,[]);
  groups.get(key).push(r);
 }
 const visible=[...groups.values()].filter(group=>group.some(r=>matches.has(r)));
 visible.sort(([a],[b])=>b.y-a.y||order(a.e,b.e)||order(a.s,b.s)||order(a.division,b.division));
 function row(group){
  const [first]=group;
  const sex=first.s==='F'?'Femme':first.s==='H'?'Homme':first.s;
  const edition=state.year?'':'<br><small class="muted">'+first.y+'</small>';
  const race='<strong>'+podiumEvent(first)+'</strong><br><span class="podium-category">'
   +h(first.division)+' <span class="podium-sex sex-'+h(first.s)+'">· '+h(sex)+'</span></span>'+edition+podiumSources(group);
  return [race,...[1,2,3].map(rank=>podiumMedal(group.filter(r=>r.r===rank),matches))];
 }
 const count=visible.length;
 return '<p class="note">'+count+' '+(count===1?'podium recensé':'podiums recensés')+'.</p>'
  +paged(visible,row,['Épreuve et catégorie','Or','Argent','Bronze'],'podium-table');
}
function archives(){
 let ds=docsForCoverage();
 if(state.archive)ds=ds.filter(d=>d.stage===state.archive);
 if(state.year)ds=ds.filter(d=>String(d.year)===state.year);
 ds=ds.slice().sort((a,b)=>b.year-a.year||order(a.label,b.label));
 const info='';
 const yrCounts=new Map();
 for(const r of [...discRows(),...collectivePodiums.filter(inScope)])yrCounts.set(r.y,(yrCounts.get(r.y)||0)+1);
 let coverage='<details open><summary>Couverture année par année · '+discipline+'</summary><p class="note">Le nombre indique les places individuelles et collectives recensées. Un tiret indique une année sans résultat recensé dans cette discipline.</p><div class="years">';
 for(let y=Math.max(...docs.map(doc=>doc.year));y>=1961;y--){let n=yrCounts.get(y)||0;coverage+=(n?'<button data-year="'+y+'" title="Afficher les podiums de '+y+'">':'<span>')+'<b>'+y+'</b><small>'+(n||'—')+'</small>'+(n?'</button>':'</span>');}
 coverage+='</div></details>';
 return coverage+info+paged(ds,d=>[h(d.year),h(d.label||'Lien sans légende'),h(d.disc),h(d.stage),String(d.count||'—'),String(d.teamCount||'—'),'<a href="'+h(d.url)+'" target="_blank" rel="noopener">Pièce jointe</a> · <a href="'+h(d.page)+'" target="_blank" rel="noopener">'+(d.format==='web'?'Publication':'Notice')+'</a>'],['Année','Document','Milieu','État','Places individuelles','Places collectives','Source']);
}

function medalCounts(results){
 return [1,2,3].map(rank=>results.filter(r=>r.r===rank).length);
}
function careerEventSummary(results){
 const events=new Map();
 for(const r of results){
  const type=r.collective==='Relais'?'Relais':r.collective?'Équipe':'';
  const race=(type?type+' · ':'')+r.e;
  const label=discipline===bothDisciplines?r.d+' · '+race:race;
  if(!events.has(label))events.set(label,[]);
  events.get(label).push(r);
 }
 const lines=[...events].sort(([a],[b])=>order(a,b)).map(([label,medals])=>[
  h(label),...medalCounts(medals),medals.length
 ]);
 return '<details class="career-events"><summary>Totaux par épreuve</summary>'
  +table(['Épreuve','Or','Argent','Bronze','Total'],lines,'career-event-table')+'</details>';
}
function careerProfile({id, results, counts},embedded=false){
 const [first]=results;
 const breakdown=['Junior','Senior'].map(category=>[
  category,...medalCounts(results.filter(r=>r.division===category))
 ]);
 const totals=counts.map((count,i)=>'<div class="career-stat medal-'+(i+1)+'"><dt>'+medal[i+1]+'</dt><dd>'+count+'</dd></div>').join('');
 const races=results.slice().sort((a,b)=>b.y-a.y||order(a.e,b.e)||a.r-b.r).map(r=>{
  const type=r.collective==='Relais'?'Relais':r.collective?'Équipe':'';
  const teamLabel=type?'<span class="relay-label">'+type+'</span> ':'';
  const head=teamLabel+eventCell(r);
  const context=[r.division,clubLabel(r),discipline===bothDisciplines?r.d:''].filter(Boolean).join(' · ');
  const team=r.team?'<br>'+h(r.team):'';
  const leg=r.collective==='Relais'&&r.leg?'<br>Temps individuel '+h(fmt(r.leg)):'';
  const rank=medal[r.r]+(r.exAequo?' ex æquo':'');
  const proof=r.evidence?.url?'<br><a target="_blank" rel="noopener" href="'+h(r.evidence.url)+'">'+h(r.evidence.label||'Composition confirmée')+'</a>':'';
  return [String(r.y),'<strong>'+head+'</strong><br><small>'+h(context)+'</small>',
   '<span class="medal-pill medal-'+r.r+'">'+h(rank)+'</span>',
   '<span>'+h(fmt(r.t))+'</span>'+(team||leg||proof
    ?'<details class="career-source"><summary>Source</summary>'+h(r.raw)+team+leg+'<br>'+source(r)+proof+'</details>'
    :'<small class="row-protocol">'+source(r)+'</small>')];
 });
 const detail=table(['Catégorie','Or','Argent','Bronze'],breakdown,'career-breakdown')+careerEventSummary(results)+table(['Année','Épreuve','Médaille','Chrono'],races,'career-races');
 if(embedded)return detail;
 return '<section class="career-profile" aria-labelledby="athlete-name">'
  +'<button id="back-to-athletes" class="link" type="button">← Retour aux nageurs</button>'
  +'<div class="career-heading"><div><h3 id="athlete-name" data-athlete="'+h(id)+'" tabindex="-1">'+h(athleteDisplayName(first))+'</h3>'
  +'<p>'+h(discipline)+(first.b?' · Naissance '+first.b:'')+'</p></div>'
  +'<p class="career-total"><strong>'+results.length+'</strong> '+(results.length===1?'médaille recensée':'médailles recensées')+'</p></div>'
  +'<dl class="career-medals">'+totals+'</dl>'
  +table(['Catégorie','Or','Argent','Bronze'],breakdown,'career-breakdown')
  +careerEventSummary(results)
  +'<h4>Résultats détaillés</h4>'+table(['Année','Épreuve','Médaille','Chrono'],races,'career-races')+'</section>';
}
function athletesByMedals(results){
 const groups=new Map();
 for(const r of results){
  const id=person(r);
  if(!groups.has(id))groups.set(id,[]);
  groups.get(id).push(r);
 }
 return [...groups].map(([id,results])=>({id,results,counts:medalCounts(results)}))
  .sort((a,b)=>b.counts[0]-a.counts[0]||b.counts[1]-a.counts[1]||b.counts[2]-a.counts[2]||order(nameOf(a.results[0]),nameOf(b.results[0])));
}
function athleteCaption(result){
 return h(athleteDisplayName(result))+(result.b?' <span class="career-birth">· '+result.b+'</span>':'');
}
function careerTable(results){
 const athletes=athletesByMedals(results);
 const active=selected===null&&state.query.trim()&&athletes.length===1?athletes[0]:athletes.find(a=>a.id===selected);
 if(active)return careerProfile(active);
 return paged(athletes,({id,results,counts})=>{
  const [first]=results;
  const identity='<button class="athlete-link" type="button" data-person="'+h(id)+'">'
   +'<span>'+athleteCaption(first)+'</span><span class="athlete-chevron" aria-hidden="true">›</span></button>';
  return [identity,...counts,String(results.length)];
 },['Nageur','Or','Argent','Bronze','Total'],'career-list');
}
function clubCaption(club){
 const code=keyname(club.name)!==keyname(club.code)?' <span class="career-birth">· '+h(club.code)+'</span>':'';
 return h(club.name)+code;
}
function clubAthleteSummary(results){
 if(!results.length)return '';
 const athletes=athletesByMedals(results.flatMap(r=>r.members?medalsForTeam(r):[r]));
 const recap=athletes.map(({results,counts})=>{
  const [first]=results;
  const label='<span>'+athleteCaption(first)+'</span><span class="athlete-chevron" aria-hidden="true">›</span>';
  return [athleteLink(first,label,'athlete-link'),...counts,results.length];
 });
 return '<details class="career-events club-athletes"><summary>Médailles par nageur ('+athletes.length+')</summary>'
  +'<p class="note">Chaque membre identifié reçoit la médaille collective dans ce récapitulatif.</p>'
  +table(['Nageur','Or','Argent','Bronze','Total'],recap,'career-list club-athlete-list')+'</details>';
}
function clubProfile(key,results){
 const club=clubs[key];
 const names=discipline===bothDisciplines?disciplines:[discipline];
 const breakdown=names.map(d=>[d,...medalCounts(results.filter(r=>r.d===d))]);
 const medals=results.slice().sort((a,b)=>b.y-a.y||order(a.e,b.e)||a.r-b.r);
 const races=paged(medals,r=>{
  const type=r.collective==='Relais'?'Relais':r.collective?'Équipe':'';
  const context=[r.division,discipline===bothDisciplines?r.d:'',type].filter(Boolean).join(' · ');
  const people=r.collective?h(clubLabel(r,r.n)):h(athleteDisplayName(r));
  return [String(r.y),'<strong>'+eventCell(r)+'</strong><br><small>'+h(context)+'</small>',
   '<span class="medal-pill medal-'+r.r+'">'+h(medal[r.r]+(r.exAequo?' ex æquo':''))+'</span>',
   people+'<small class="row-protocol">'+h(fmt(r.t))+' · '+source(r)+'</small>'];
 },['Année','Épreuve','Médaille','Nageur ou équipe'],'club-results');
 return '<section class="career-profile" aria-labelledby="club-name">'
  +'<button id="back-to-clubs" class="link" type="button">← Retour aux clubs</button>'
  +'<div class="career-heading"><h3 id="club-name" data-club="'+h(key)+'" tabindex="-1">'+clubCaption(club)+'</h3>'
  +'<p class="career-total"><strong>'+results.length+'</strong> '+(results.length===1?'médaille recensée':'médailles recensées')+'</p></div>'
  +table(['Discipline','Or','Argent','Bronze'],breakdown,'career-breakdown')
  +clubAthleteSummary(results)
  +'<h4>Médailles par édition</h4>'+races+'</section>';
}
function clubTable(){
 const byClub=new Map();
 for(const r of clubMedals){
  if(!inScope(r)||state.cat&&r.division!==state.cat||state.year&&String(r.y)!==state.year)continue;
  const key=clubKey(r.club);
  if(!byClub.has(key))byClub.set(key,[]);
  byClub.get(key).push(r);
 }
 const words=norm(state.query).split(/\s+/).filter(Boolean);
 const listed=[...byClub].filter(([key])=>{
  const {aliases}=clubs[key];
  const names=aliases.join(' ');
  return words.every(word=>norm(names).includes(word))||Boolean(keyname(state.query))&&keyname(names).includes(keyname(state.query));
 }).map(([key,results])=>({key,results,counts:medalCounts(results)}))
 .sort((a,b)=>b.counts[0]-a.counts[0]||b.counts[1]-a.counts[1]||b.counts[2]-a.counts[2]||order(clubs[a.key].name,clubs[b.key].name));
 const active=selected===null&&words.length&&listed.length===1?listed[0].key:selected;
 const note='<p class="note career-coverage">Les médailles individuelles reviennent au club représenté lors de la course. Chaque place collective compte une fois. Les anciens résultats qui indiquent seulement un comité ou un club incertain restent dans les podiums.</p>';
 if(active&&Object.hasOwn(clubs,active))return clubProfile(active,byClub.get(active)??[])+note;
 return paged(listed,({key,results,counts})=>[
  '<button class="athlete-link" type="button" data-club="'+h(key)+'"><span>'+clubCaption(clubs[key])+'</span><span class="athlete-chevron" aria-hidden="true">›</span></button>',
  ...counts,String(results.length)
 ],['Club','Or','Argent','Bronze','Total'],'career-list club-list')+note;
}
function renderBody(){
 displayedAthlete=null;
 displayedInternationalProfile=null;
 const openClubRecap=document.querySelector('.club-athletes[open]')&&$('club-name')?.dataset.club;
 $('plot').replaceChildren();let markup='';
 if(view==='Archives')markup=archives();
 else if(view==='Par club')markup=clubTable();
 else if(view==='Frise')markup='';
 else{
 let rs=eligible();
 if(view==='Courbes'){
 showChart(rs);let g=rs.filter(r=>r.r===1).sort((a,b)=>b.y-a.y||order(a.n,b.n));
 markup=chartResultsTable(g);
 }else if(view==='Podiums'){
 markup=podiumTable(rs);
 }else{
 markup=sharedCareer();
 }}
 $('content').innerHTML=markup;bindPager();
 registerUnifiedActions();
 if(openClubRecap&&$('club-name')?.dataset.club===openClubRecap){
  const recap=document.querySelector('.club-athletes');
  if(recap)recap.open=true;
 }
 document.querySelectorAll('[data-year]').forEach(b=>b.onclick=()=>{
  const year=b.dataset.year;
  const filters=savedFilters.get(discipline);
  filters.year=year;
  filters.podiumType=discRows().some(r=>String(r.y)===year)?'Individuel':collectivePodiums.find(r=>inScope(r)&&String(r.y)===year)?.collective;
  filters.event=filters.cat=filters.sex='';
  changeView('Podiums');
 });
 document.querySelectorAll('[data-person]').forEach(button=>button.onclick=()=>{
  selected=button.dataset.person;
  renderBody();
  $('athlete-name')?.focus();
 });
 document.querySelectorAll('button[data-club]').forEach(button=>button.onclick=()=>{
  selected=button.dataset.club;
  page=0;
  renderBody();
  $('club-name')?.focus();
 });
 document.querySelectorAll('[data-open-club]').forEach(link=>link.onclick=event=>{
  if(event.ctrlKey||event.metaKey||event.shiftKey||event.altKey)return;
  event.preventDefault();
  Object.assign(clubFilters,{query:'',cat:'',year:''});
  $('quick-name').value='';
  changeView('Par club',link.dataset.openClub);
  $('club-name')?.focus();
 });
 document.querySelectorAll('[data-open-athlete]').forEach(link=>link.onclick=event=>{
  if(event.ctrlKey||event.metaKey||event.shiftKey||event.altKey)return;
  event.preventDefault();
  rememberHistory();
 profilePane='';
 const query=link.dataset.athleteQuery;
  discipline=bothDisciplines;
  athleteSearches.set(discipline,{query});
  changeView('Par nageur',link.dataset.openAthlete);
  $('quick-name').value=query;
  $('athlete-name')?.focus();
 });
 const back=$('back-to-clubs');
 if(back)back.onclick=()=>{
  selected='';
  page=0;
  renderBody();
  $('title').focus();
 };
}
function render(){
 hideAthleteSuggestions();
 state={query:'',...preferences()};
 switches('history-sections',[intLabel,natLabel,swimmersLabel],historySection,section=>{
  if(section===historySection)return;
  returnPoint=null;
  profilePane='';
  discipline=section===natLabel?lastDiscipline:section===intLabel?timelineDiscipline:bothDisciplines;
  const target=section===natLabel?'Podiums':section===intLabel?'Frise':'Par nageur';
  changeView(target);
  if(target==='Par nageur')$('quick-name').value=athleteSearches.get(discipline)?.query??savedFilters.get(discipline).query??'';
 });
 $('view-head').classList.toggle('career-toolbar',isDirectory(view));
 const rs=discRows();
 const lookup=athleteSearches.get(discipline);
 const clubMode=view==='Par club';
 $('stats').hidden=view!=='Archives';
 const archiveScope=discipline===bothDisciplines?lastDiscipline:discipline;
 $('archive-link').href='#'+new URLSearchParams({vue:'Archives',discipline:archiveScope});
 if(view==='Archives')$('archive-link').setAttribute('aria-current','page');
 else $('archive-link').removeAttribute('aria-current');
 const caption=clubMode?'Rechercher un club':'Rechercher un nageur';
 $('quick-caption').textContent=caption;
 $('quick-search').setAttribute('aria-label',caption);
 const searchInput=$('quick-name');
 searchInput.placeholder=clubMode?'Nom ou sigle':'Nom ou prénom';
 const combobox={role:'combobox','aria-autocomplete':'list','aria-controls':'history-suggestions','aria-expanded':'false'};
 for(const [attribute,value] of Object.entries(combobox)){
  if(view==='Par nageur')searchInput.setAttribute(attribute,value);
  else searchInput.removeAttribute(attribute);
 }
 $('clear-search').hidden=clubMode?!clubFilters.query:!lookup;
 switches('disc',isDirectory(view)?scopes:disciplines,discipline,v=>{
  if(v===discipline)return;
  const profile=$('athlete-name');
  const athlete=clubMode?$('club-name')?.dataset.club??selected:profile?.dataset.athlete??selected;
  const query=state.query;
  discipline=v;
  if(view==='Frise')timelineDiscipline=v;
  else if(view!=='Par nageur'&&disciplines.includes(v))lastDiscipline=v;
  if(view==='Par nageur'&&query&&athleteSearches.get(v)?.query!==query)athleteSearches.set(v,{query});
  $('quick-name').value=clubMode?clubFilters.query:athleteSearches.get(v)?.query??'';
  changeView(canOpenView(v,view)?view:'Podiums',isDirectory(view)?athlete:null);
 });
 switches('nav',availableViews(discipline),view,v=>{
  if(view!==v)changeView(v);
 });
 for(const button of $('nav').children){
  if(button.textContent==='Par club')button.textContent='Clubs';
  if(button.textContent==='Courbes')button.textContent='Courbes piscine';
 }
 $('title').textContent=({'Courbes':'Évolution du temps de victoire','Podiums':'Les podiums par édition','Par nageur':'Le palmarès par nageur','Frise':'Éditions internationales','Par club':'Le palmarès par club','Archives':'Couverture par année'})[view];
 const sub={'Courbes':'','Podiums':'','Par nageur':'Championnats nationaux et parcours en équipe de France.','Frise':'Ouvrez une édition pour consulter les résultats, les médailles et les sélections.','Par club':'','Archives':'Consultez les places recensées et les protocoles disponibles.'};
 $('intro').textContent=sub[view];$('stats').innerHTML='<span><b>'+discipline+'</b></span><span><b>'+rs.length+'</b> places individuelles</span><span><b>'+unique(rs.map(r=>r.y)).length+'</b> années avec résultats</span><span><b>'+rs.filter(r=>r.b).length+'</b> places avec naissance connue</span>';
 $('filters').replaceChildren();
 renderNationalFilters(rs);
 renderBody();
}
const intl=JSON.parse($('international-data').textContent);
const natLabel='Championnats de France';
const intLabel='Équipes de France';
const swimmersLabel='Nageurs';
const chartFilters={};
const categories=[['','Toutes'],['Junior','Junior'],['Senior','Senior']];
const chartCategories=[['Senior','Senior'],['Junior','Junior']];
const sexes=[['','Tous'],['F','Femmes'],['H','Hommes']];
const podiumTypes=[['Individuel','Individuel'],['Relais','Relais'],['Classement par équipes','Équipes']];
const courseLabel=name=>name.replace(/ · Multi$/,' · Surface–bipalmes (SB)');
const chartHasTime=r=>r.t&&!r.timeApproximate;
const chartKey=r=>JSON.stringify([r.collective||'Individuel',r.e,r.division,r.s]);
const chartWinnerKeys=new Set([...rows,...collectivePodiums]
 .filter(r=>r.d==='Piscine'&&r.r===1&&chartHasTime(r)&&!r.distanceAbsente).map(chartKey));
let historySection=intLabel, timelineDiscipline=bothDisciplines, profilePane='', displayedAthlete=null, displayedInternationalProfile=null, returnPoint=null;
const sectionFor=v=>v==='Frise'?intLabel:v==='Par nageur'?swimmersLabel:natLabel;
let sharedIndex;
const scopeMatches=(item,edition)=>discipline===bothDisciplines||item.water===discipline||
 item.water===bothDisciplines||(!item.water&&edition?.water===discipline);
const linkedId=id=>intl.people[id]?.national||id;
const internationalNameKey=name=>norm(name).split(/[^a-z0-9]+/).filter(Boolean).sort().join(' ');
const internationalYears=new Map();
for(const athlete of Object.values(intl.people)){
 if(!athlete.birth)continue;
 const key=internationalNameKey(athlete.name);
 if(!internationalYears.has(key))internationalYears.set(key,new Set());
 internationalYears.get(key).add(athlete.birth);
}
function allAthletes(){
 if(sharedIndex)return sharedIndex;
 const index=new Map();
 for(const r of [...rows,...collectiveResults]){
  const id=person(r);
  if(!index.has(id))index.set(id,{id,name:athleteDisplayName(r),birth:r.b,national:[],results:[],medals:[],proofs:[],aliases:new Set()});
  const profile=index.get(id);
  profile.national.push(r);
  for(const raw of [r.n,r.canonical,r.alias,r.sourceName])if(raw)profile.aliases.add(raw);
 }
 for(const [raw,person] of Object.entries(intl.people)){
  const id=linkedId(raw);
  if(!index.has(id))index.set(id,{id,name:person.name,birth:person.birth,national:[],results:[],medals:[],proofs:[],aliases:new Set()});
  const profile=index.get(id);
  for(const alias of person.aliases)profile.aliases.add(alias);
  profile.internationalName??=person.name;
 }
 for(const edition of intl.editions){
  for(const [records,field] of [[edition.results,'results'],[edition.medals,'medals']]){
   for(const row of records){
    for(const id of new Set(row.athletes.map(linkedId)))index.get(id)?.[field].push({row,edition});
   }
  }
  for(const row of edition.proofs)index.get(linkedId(row.athlete))?.proofs.push({row,edition});
 }
 sharedIndex=index;
 return index;
}
function profilePath(profile,pane){
 const params=new URLSearchParams({vue:'Par nageur',discipline:bothDisciplines,nageur:profile.name,athlete:profile.id});
 if(pane)params.set('volet',pane);
 return '#'+params;
}
function scopedProfile(profile){
 const national=profile.national.filter(inScope);
 const results=profile.results.filter(({row,edition})=>scopeMatches(row,edition));
 const medals=[...new Map(profile.medals.filter(({row,edition})=>scopeMatches(row,edition)).map(entry=>[entry.row.id,entry])).values()];
 const proofs=profile.proofs.filter(({row,edition})=>scopeMatches(row,edition));
 return {...profile,national,results,medals,proofs};
}
function profileMedals(pane,label,total,counts,active,selections=0){
 const flag=pane==='international'?'<span class="france-flag" aria-hidden="true"></span>':'';
 const metals=total?counts.map((count,i)=>'<span class="profile-medal medal-'+(i+1)+'"><span>'+medal[i+1]+'</span> <strong>'+count+'</strong></span>').join(''):'';
 const details=[selections?selections+' '+(selections===1?'sélection':'sélections'):'',total?total+' '+(total===1?'médaille':'médailles'):''].filter(Boolean).join(' · ');
 return '<button class="profile-medal-card" type="button" data-profile-pane="'+pane+'" aria-pressed="'+active+'">'
  +'<span class="profile-medal-head"><span class="profile-medal-label">'+flag+h(label)+'</span><span class="profile-medal-total">'+h(details)+'</span></span>'
  +(metals?'<span class="profile-medal-grid">'+metals+'</span>':'')+'</button>';
}
const foundChronos=new Map();
function rememberChronos(historical,napId){
 if(!foundChronos.has(historical)&&foundChronos.size>=24)foundChronos.delete(foundChronos.keys().next().value);
 foundChronos.set(historical,napId);
}
function profileChronos(profile){
 const reference=window.LivePalmesHistoryReference,names=window.LivePalmesHistoryNames;
 const verified=reference.byHistorical.get(profile.id);
 if(verified)return verified.napId;
 if(foundChronos.has(profile.id))return foundChronos.get(profile.id);
 const identity=names.key(profile.name,profile.birth);
 if(!identity||profile.name.length>80)return null;
 rememberChronos(profile.id,null);
 reference.search(profile.name).then(result=>{
  const match=names.linkRows(result).find(row=>row.napId&&names.key(row.name,row.birthYear)===identity&&
   reference.byDatabase.get(row.historyId)?.historical===profile.id);
  if(!match)return;
  rememberChronos(profile.id,match.napId);
  if(view==='Par nageur'&&displayedAthlete?.id===profile.id)renderBody();
 }).catch(()=>{foundChronos.delete(profile.id);});
 return null;
}
function renderSharedProfile(profile){
 displayedAthlete=profile;
 const isIntl=profilePane!=='national';
 const internationalCounts=medalCounts(profile.medals.map(({row})=>({r:row.rank})));
 const nationalCounts=medalCounts(profile.national);
 const reference=window.LivePalmesHistoryReference;
 const live=reference.byHistorical.get(profile.id);
 const napId=profileChronos(profile);
 const selections=discipline===bothDisciplines?live?.selections:0;
 const tabs=profileMedals('international',intLabel,profile.medals.length,internationalCounts,isIntl,selections)
  +profileMedals('national',natLabel,profile.national.length,nationalCounts,!isIntl);
 let details='';
 if(isIntl){
  if(internationalYears.get(internationalNameKey(profile.internationalName))?.size>1){
   details='<p class="note">Plusieurs années de naissance figurent sous ce nom dans les archives internationales. Consultez la frise pour vérifier les résultats par édition.</p>'
    +'<button id="athlete-archive" type="button">Ouvrir la frise</button>';
  }else if(profile.internationalName)displayedInternationalProfile=profile.internationalName;
  else details='<p>Aucun résultat international recensé pour cette identité.</p>';
 }else{
  details=profile.national.length?careerProfile({id:profile.id,results:profile.national,counts:nationalCounts},true)
    :'<p>Aucune médaille nationale recensée dans cette sélection.</p>';
 }
 return '<section class="history-card career-profile" aria-labelledby="athlete-name"><div class="profile-actions">'
  +(returnPoint?returnToHistoryButton():'<button id="back-to-athletes" class="link" type="button">← Retour aux nageurs</button>')
  +(napId?'<a class="profile-bookmark" href="'+h(reference.swimmerHref(napId))+'">Voir les chronos sur LivePalmes</a>':'')
  +'<a class="profile-bookmark" href="'+h(profilePath(profile,isIntl?'international':'national'))+'">Lien vers cette fiche</a></div>'
  +'<div class="profile-tabs" role="group" aria-label="Bilans de médailles du nageur">'+tabs+'</div>'+details+'</section>';
}

let liveProfileQuery={query:'',pending:false,rows:[],linked:[]},liveProfileTimer;
function liveOnlyProfiles(query){
 if(discipline!==bothDisciplines||query.length<2||query.length>80)return {pending:false,rows:[],linked:[]};
 if(liveProfileQuery.query!==query){
  clearTimeout(liveProfileTimer);
  const lookup={query,pending:true,rows:[],linked:[]};
  liveProfileQuery=lookup;
  liveProfileTimer=setTimeout(async()=>{
   try{
    const reference=window.LivePalmesHistoryReference;
    const response=await reference.search(query);
    const results=window.LivePalmesHistoryNames.linkRows(response);
    for(const row of results){
     const historical=reference.byDatabase.get(row.historyId)?.historical;
     if(historical&&row.napId)rememberChronos(historical,row.napId);
    }
    lookup.rows=results.filter(row=>row.napId&&!row.historyId);
    lookup.linked=results.map(row=>reference.byDatabase.get(row.historyId)?.historical).filter(Boolean);
   }catch{/* Les résultats issus des archives restent consultables. */}
   lookup.pending=false;
   if(view==='Par nageur'&&liveProfileQuery===lookup){
    if(document.activeElement===$('quick-name')&&$('quick-name').value.trim()===query&&suggestionsRequested)renderAthleteSuggestions(query);
    if(!selected&&state.query.trim()===query)renderBody();
   }
  },250);
 }
 return liveProfileQuery;
}
function liveOnlyRow(profile){
 const reference=window.LivePalmesHistoryReference;
 return ['<a class="archive-identity" href="'+h(reference.swimmerHref(profile.napId))+'">'+h(profile.name)+'</a>'
   +(profile.birthYear?' <small class="career-birth"> · '+h(profile.birthYear)+'</small>':'')+' <small>· Chronos</small>', '—','—','—'];
}
function matchingAthletes(raw,linked){
 const query=norm(raw).split(/[\s-]+/).filter(Boolean);
 const profiles=[];
 for(const profile of allAthletes().values()){
  const label=norm([profile.name,...profile.aliases].join(' '));
  if(!query.every(word=>label.includes(word))&&!linked.includes(profile.id))continue;
  const scoped=scopedProfile(profile);
  if(scoped.national.length||scoped.results.length||scoped.medals.length||scoped.proofs.length)profiles.push(scoped);
 }
 return profiles;
}
function sharedCareer(){
 const raw=state.query.trim(),index=allAthletes();
 if(selected&&index.has(linkedId(selected)))return renderSharedProfile(scopedProfile(index.get(linkedId(selected))));
 const live=liveOnlyProfiles(raw);
 const profiles=matchingAthletes(raw,live.linked);
 const active=selected===null&&raw&&profiles.length===1&&!live.pending&&!live.rows.length?profiles[0]:null;
 if(active)return renderSharedProfile(scopedProfile(active));
 profiles.sort((a,b)=>raw?order(a.name,b.name)||order(a.birth,b.birth):
  b.national.length+b.medals.length-a.national.length-a.medals.length||order(a.name,b.name));
 const rows=[...profiles,...live.rows.map(profile=>({liveOnly:profile,name:profile.name,birth:profile.birthYear}))];
 if(raw)rows.sort((a,b)=>order(a.name,b.name)||order(a.birth,b.birth));
 return (returnPoint?returnToHistoryButton():'')+paged(rows,p=>p.liveOnly?liveOnlyRow(p.liveOnly):[
   '<a class="archive-identity" data-shared-athlete="'+h(p.id)+'" href="'+h(profilePath(p))+'">'+h(p.name)+'</a>'
   +(p.birth?'<small class="career-birth"> · '+p.birth+'</small>':''),p.medals.length,p.national.length,p.results.length],
  ['Nageur','Médailles internationales','Médailles de France','Résultats internationaux'],'career-list shared-athletes')
  +'<p class="note">Les rapprochements entre les deux historiques s’appuient sur les graphies recoupées et l’année de naissance.</p>';
}
let suggestionsRequested=false,suggestionIndex=-1;
function hideAthleteSuggestions(){
 suggestionsRequested=false;
 suggestionIndex=-1;
 $('history-suggestions').hidden=true;
 $('history-suggestions').replaceChildren();
 const input=$('quick-name');
 input.removeAttribute('aria-activedescendant');
 if(view==='Par nageur')input.setAttribute('aria-expanded','false');
}
function renderAthleteSuggestions(query){
 const live=liveOnlyProfiles(query);
 const matches=[...matchingAthletes(query,live.linked),...live.rows.map(profile=>({
  napId:profile.napId,name:profile.name,birth:profile.birthYear
 }))];
 matches.sort((a,b)=>order(a.name,b.name)||order(a.birth,b.birth));
 const list=$('history-suggestions'),input=$('quick-name');
 const highlighted=list.children[suggestionIndex]?.dataset.athlete;
 const options=matches.slice(0,10).map((profile,index)=>{
  const item=document.createElement('li');
  item.id='history-suggestion-'+index;
  item.dataset.athlete=profile.id??'nap:'+profile.napId;
  item.setAttribute('role','option');
  item.setAttribute('aria-selected',String(item.dataset.athlete===highlighted));
  item.textContent=profile.name;
  if(profile.birth||profile.napId){
   const detail=document.createElement('small');
   detail.textContent=[profile.birth,profile.napId&&'Chronos'].filter(Boolean).join(' · ');
   item.append(detail);
  }
  item.onclick=()=>{
   hideAthleteSuggestions();
   if(profile.napId)location.assign(window.LivePalmesHistoryReference.swimmerHref(profile.napId));
   else showSharedAthlete(profile.id);
  };
  return item;
 });
 suggestionIndex=options.findIndex(option=>option.dataset.athlete===highlighted);
 if(suggestionIndex>=0)input.setAttribute('aria-activedescendant',options[suggestionIndex].id);
 else input.removeAttribute('aria-activedescendant');
 list.replaceChildren(...options);
 list.hidden=!options.length;
 input.setAttribute('aria-expanded',String(options.length>0));
}
function updateAthleteSuggestions(){
 const query=$('quick-name').value.trim();
 if(view!=='Par nageur'||query.length<2||query.length>80){hideAthleteSuggestions();return;}
 suggestionsRequested=true;
 suggestionIndex=-1;
 renderAthleteSuggestions(query);
}
function showSharedAthlete(id,pane=''){
 const profile=allAthletes().get(linkedId(id));
 if(!profile)return;
 displayAthleteSearch(profile.name,profile.id,pane);
}
function displayAthleteSearch(name,id,pane){
 discipline=bothDisciplines;
 profilePane=pane;
 athleteSearches.set(discipline,{query:name});
 changeView('Par nageur',id);
 $('quick-name').value=name;
 ($('athlete-name')??$('section-title')).focus();
}
function rememberHistory(){
 if(view==='Par nageur')return;
 returnPoint={view,discipline,page,selected:$('club-name')?.dataset.club??selected,scroll:window.scrollY};
}
function returnToHistoryButton(){
 const label=returnPoint.view==='Frise'?'Retour à la frise':
  returnPoint.view==='Par club'?'Retour au club':'Retour aux podiums';
 return '<button id="back-to-history" class="link" type="button">← '+label+'</button>';
}
function restoreHistory(){
 const previous=returnPoint;
 if(!previous)return;
 returnPoint=null;
 discipline=previous.discipline;
 changeView(previous.view,previous.selected);
 if(previous.page){
  page=previous.page;
  renderBody();
 }
 requestAnimationFrame(()=>{
  window.scrollTo(0,previous.scroll);
  if(previous.view==='Frise'){
   timelineFrame.contentWindow.postMessage({historyFrame:'restore-focus'},'*');
  }else $('title')?.focus({preventScroll:true});
 });
}
function fromInternational(name,edition){
 if(typeof name!=='string')return;
 const key=internationalNameKey(name);
 if(!key)return;
 const found=[...allAthletes().values()].filter(p=>p.internationalName&&(
  internationalNameKey(p.internationalName)===key||[...p.aliases].some(alias=>internationalNameKey(alias)===key)));
 const inEdition=edition?found.filter(profile=>[...profile.results,...profile.medals,...profile.proofs].some(e=>e.edition.id===edition)):[];
 const candidates=inEdition.length?inEdition:found;
 rememberHistory();
 if(candidates.length===1)showSharedAthlete(candidates[0].id,'international');
 else displayAthleteSearch(name,null,'international');
}
const timelineFrame=$('international-timeline');
const careerFrame=$('international-career');
const frameState=new Map([[timelineFrame,{}],[careerFrame,{}]]);
let internationalDocument='';
function deliverFrame(frame){
 const state=frameState.get(frame);
 if(state.ready&&!frame.hidden&&state.request){
  frame.contentWindow.postMessage({historyFrame:'display',...state.request},'*');
 }
}
window.addEventListener('message',event=>{
 const frame=[...frameState.keys()].find(candidate=>candidate.contentWindow===event.source);
 if(!frame)return;
 if(event.data?.historyFrame==='athlete'&&frame===timelineFrame&&view==='Frise'){
  fromInternational(event.data.name,event.data.edition);
 }else if(event.data?.historyFrame==='scope'&&frame===timelineFrame){
  const next=event.data.scope||bothDisciplines;
  if(scopes.includes(next)&&next!==timelineDiscipline){
   timelineDiscipline=next;
   frameState.get(frame).request={scope:next};
   if(view==='Frise'){
    discipline=next;
    for(const button of $('disc').children)button.setAttribute('aria-pressed',String(button.dataset.scope===next));
   }
  }
 }else if(event.data?.historyFrame==='ready'){
  frameState.get(frame).ready=true;
  deliverFrame(frame);
 }else if(event.data?.historyFrame==='size'&&!frame.hidden){
  const value=event.data.height;
  if(Number.isFinite(value)&&value>0&&value<1_000_000)frame.style.height=value+'px';
 }
});
function toggleFrame(frame,visible,request={}){
 const state=frameState.get(frame);
 const previous=state.request;
 const wasHidden=frame.hidden;
 frame.hidden=!visible;
 if(!visible)return;
 state.request=request;
 if(!state.loaded){
  if(!internationalDocument)internationalDocument=JSON.parse($('international-document').textContent);
  state.loaded=true;
  frame.srcdoc=internationalDocument;
 }
 else if(wasHidden||previous?.name!==request.name||previous?.scope!==request.scope)deliverFrame(frame);
}
function bindChartPoints(){
 const plot=$('plot');
 const svg=plot.querySelector('svg');
 const points=[...svg.querySelectorAll('[data-chart-time]')];
 const tooltip=document.createElement('div');
 tooltip.className='chart-tooltip';
 tooltip.setAttribute('aria-hidden','true');
 tooltip.hidden=true;
 const time=document.createElement('strong');
 const caption=document.createElement('span');
 tooltip.append(time,caption);
 plot.append(tooltip);
 let shown=null;
 function show(point){
  if(point===shown)return;
  shown=point;
  tooltip.hidden=!point;
  if(!point)return;
  time.textContent=point.dataset.chartTime;
  caption.textContent=point.dataset.chartYear+' · '+point.dataset.chartName;
  const {left,top,width}=plot.getBoundingClientRect();
  const bounds=point.getBoundingClientRect();
  const midpoint=bounds.left+bounds.width/2-left;
  const boxWidth=tooltip.offsetWidth;
  const above=bounds.top-top-tooltip.offsetHeight-8;
  tooltip.style.left=Math.max(4,Math.min(midpoint-boxWidth/2,width-boxWidth-4))+'px';
  tooltip.style.top=(above>=4?above:bounds.bottom-top+8)+'px';
 }
 function nearest(event){
  const matrix=svg.getScreenCTM();
  if(!matrix)return null;
  let closest=null;
  let nearestDistance=18**2;
  for(const point of points){
   const position=new DOMPoint(point.cx.baseVal.value,point.cy.baseVal.value).matrixTransform(matrix);
   const distance=(event.clientX-position.x)**2+(event.clientY-position.y)**2;
   if(distance<nearestDistance){
    closest=point;
    nearestDistance=distance;
   }
  }
  return closest;
 }
 svg.onpointermove=event=>{if(event.pointerType!=='touch')show(nearest(event));};
 svg.onpointerleave=()=>show(points.includes(document.activeElement)?document.activeElement:null);
 svg.onclick=event=>{
  const point=nearest(event);
  if(point)point.focus({preventScroll:true});
  show(point);
 };
 points[0].tabIndex=0;
 for(const [index,point] of points.entries()){
  point.onfocus=()=>{
   points.find(item=>item.tabIndex===0).tabIndex=-1;
   point.tabIndex=0;
   show(point);
  };
  point.onblur=()=>show(null);
  point.onkeydown=event=>{
   if(['Escape','Enter',' '].includes(event.key)){
    event.preventDefault();
    show(event.key==='Escape'?null:point);
    return;
   }
   const targets={ArrowLeft:index-1,ArrowRight:index+1,Home:0,End:points.length-1};
   if(!Object.hasOwn(targets,event.key))return;
   event.preventDefault();
   points[targets[event.key]]?.focus({preventScroll:true});
  };
 }
}
function formatDisciplineButton(button,value){
 button.dataset.scope=value;
 if(value===bothDisciplines){
  button.setAttribute('aria-label','Piscine et eau libre');
  button.innerHTML='<span>Piscine et</span><span>Eau libre</span>';
 }
}
function podiumEvent(result){
 const label=eventCell(result);
 if(result.d!=='Piscine'||result.distanceAbsente||!chartWinnerKeys.has(chartKey(result)))return label;
 const route=new URLSearchParams({
  vue:'Courbes',discipline:'Piscine',type:result.collective||'Individuel',epreuve:result.e,
  sexe:result.s
 });
 return '<a class="podium-chart-link" data-open-chart href="#'+h(route.toString())+'">'+label+'</a>';
}
function readChartRoute(route){
 chartFilters.podiumType=route.get('type')==='Relais'?'Relais':'Individuel';
 chartFilters.event=route.get('epreuve')?.replace(/ · Bipalme(?=$| \()/,' · Bipalmes');
 chartFilters.cat='Senior';
 chartFilters.sex=route.get('sexe');
}
function chartWinnerName(result){
 return result.collective?clubLabel(result,result.n||result.cl):athleteDisplayName(result);
}
function relayTime(team){
 if(!team.t)return h(fmt(team.t));
 const note=team.timeNote?' title="'+h(team.timeNote)+'"':'';
 return '<span class="podium-time"'+note+'>'+(team.timeApproximate?'≈ ':'')+h(fmt(team.t))+'</span>';
}
function chartResultsTable(results){
 const relay=state.podiumType==='Relais';
 const heads=['Année',relay?'Équipe victorieuse':'Vainqueur','Temps','Épreuve','Catégorie du palmarès','Classement d’époque'];
 if(!relay)heads.push('Naissance','Club ou comité');
 heads.push('Protocole');
 const detail=results.map(r=>{
  const line=[h(r.y),relay?clubLink(r,r.n||r.cl):printedName(r),
   relay?relayTime(r):h(fmt(r.t)),eventCell(r),h(r.division),h(r.raw)];
  if(!relay)line.push(birthCell(r),h(clubLabel(r)));
  return [...line,source(r)];
 });
 return table(heads,detail,'chart-results');
}
function rowsForPodiumType(rows){
 return state.podiumType==='Individuel'?rows:
  collectivePodiums.filter(result=>inScope(result)&&result.collective===state.podiumType);
}
function lineupNameMatches(printed,member){
 const words=name=>norm(name).replace(/[^a-z0-9]+/g,' ').trim();
 const label=words(printed);
 const parts=label.split(' ');
 const last=parts.at(-1);
 return [member.n,member.canonical].filter(Boolean).some(name=>{
  const full=words(name);
  return full===label||full.startsWith(label+' ')||
   (parts.length>1&&last.length===1&&full.startsWith(parts.slice(0,-1).join(' ')+' '+last));
 });
}
function collectivePodiumMedal(team,rankEntries){
 const club=clubLink(team,team.n||team.cl);
 const tied=team.exAequo||(team.t&&rankEntries.some(other=>other!==team&&other.t===team.t));
 const time=team.t?'<br>'+relayTime(team):'';
 const members=medalsForTeam(team);
 const printed=team.lineupSource??[];
 const linkedName=member=>athleteLink(member,h(athleteDisplayName(member)),'podium-athlete-link');
 const unmatched=new Set(members);
 const names=[];
 for(const name of printed){
  const matches=[...unmatched].filter(member=>lineupNameMatches(name,member));
  if(matches.length===1){
   unmatched.delete(matches[0]);
   names.push(linkedName(matches[0]));
  }else names.push(h(name));
 }
 names.push(...[...unmatched].map(linkedName));
 const lineup=names.length?'<details class="podium-lineup"><summary>Composition</summary><ul>'
  +names.map(name=>'<li>'+name+'</li>').join('')+'</ul></details>':'';
 return '<div class="podium-medal collective-podium-medal"><strong>'+club+'</strong>'
  +(tied?' <small>ex æquo</small>':'')+time+lineup+'</div>';
}
const coverageFilters=new Map(disciplines.map(disc=>[disc,{}]));
function docsForCoverage(){
 return docs.filter(d=>(d.disc===discipline||d.disc.startsWith('Mixte'))&&d.stage!=='Hors décompte');
}
function renderNationalFilters(rows){
 if(view==='Frise'||view==='Par nageur')return;
 if(view==='Archives'){
  const available=docsForCoverage();
  select('État du document','archive',available.map(d=>d.stage),'Tous les états');
  select('Année','year',available.map(d=>String(d.year)),'Toutes les années','');
  return;
 }
 if(view==='Par club'){
  const available=clubMedals.filter(inScope);
  select('Année','year',available.map(r=>String(r.y)),'Toutes les années','');
  filterButtons('Catégorie','cat',available.map(r=>r.division),categories);
  return;
 }
 const chart=view==='Courbes';
 const types=[...(rows.length?['Individuel']:[]),...collectivePodiums.filter(inScope).map(item=>item.collective)];
 filterButtons(chart?'Type de course':'Type de podium','podiumType',types,
  chart?podiumTypes.slice(0,2):podiumTypes,'Individuel');
 let available=rowsForPodiumType(rows);
 if(chart){
  available=available.filter(r=>!r.distanceAbsente&&r.r===1&&chartHasTime(r));
  select('Épreuve','event',available.map(r=>r.e),null,
   state.podiumType==='Relais'?'4 × 100 m · Surface':'100 m · Surface');
  if(state.event)available=available.filter(r=>r.e===state.event);
 }else{
  const years=unique(available.map(r=>String(r.y)));
  select('Année','year',years,'Toutes les années',years.at(-1));
  if(state.year)available=available.filter(r=>String(r.y)===state.year);
 }
 const eventSexes=available.map(r=>r.s);
 filterButtons('Catégorie','cat',chart?chartCategories.map(([value])=>value):available.map(r=>r.division),
  chart?chartCategories:categories,chart?'Senior':'');
 if(state.cat)available=available.filter(r=>r.division===state.cat);
 const knownSexes=chart&&!available.length?eventSexes:available.map(r=>r.s);
 const availableSexes=knownSexes.includes('Mixte')?[...sexes,['Mixte','Mixte']]:sexes;
 filterButtons('Sexe','sex',knownSexes,chart?availableSexes.slice(1):availableSexes,chart?'F':'');
 if(!chart){
  if(state.sex)available=available.filter(r=>r.s===state.sex);
  select('Épreuve','event',available.map(r=>r.e),'Toutes');
  $('f-year').parentElement.after($('f-event').parentElement);
 }
}
function registerUnifiedActions(){
 $('history-content').hidden=view==='Frise';
 $('nav').hidden=historySection!==natLabel;
 $('section-toolbar').dataset.section=historySection===intLabel?'international':historySection===natLabel?'national':'swimmers';
 const name=$('section-name');
 name.textContent=historySection;
 if(displayedAthlete){
  const athlete=document.createElement('span');
  athlete.id='athlete-name';
  athlete.tabIndex=-1;
  athlete.dataset.athlete=displayedAthlete.id;
  athlete.textContent=displayedAthlete.name;
  name.replaceChildren(athlete);
  if(displayedAthlete.birth){
   const birth=document.createElement('small');
   birth.className='profile-birth';
   birth.textContent=' · '+displayedAthlete.birth;
   name.append(birth);
  }
 }
 $('history-content').dataset.view=view;
 const clubMode=view==='Par club';
 const showSearch=view==='Par nageur'||clubMode;
 const searchTools=$('top-tools');
 const searchSlot=clubMode?$('club-search-slot'):document.querySelector('.history-nav-row');
 if(searchTools.parentElement!==searchSlot)searchSlot.append(searchTools);
 $('quick-search').hidden=!showSearch;
 searchTools.hidden=!showSearch;
 $('quick-name').placeholder=view==='Par club'?'Rechercher un club':'Rechercher un nageur';
 if($('back-to-history'))$('back-to-history').onclick=restoreHistory;
 document.querySelectorAll('[data-open-chart]').forEach(link=>link.onclick=event=>{
  if(event.ctrlKey||event.metaKey||event.shiftKey||event.altKey)return;
  event.preventDefault();
  discipline=lastDiscipline='Piscine';
  readChartRoute(new URLSearchParams(link.hash.slice(1)));
  changeView('Courbes');
  $('title').focus();
 });
 toggleFrame(timelineFrame,view==='Frise',{scope:discipline});
 toggleFrame(careerFrame,view==='Par nageur'&&Boolean(displayedInternationalProfile),
  {name:displayedInternationalProfile,scope:discipline});
 if($('athlete-archive'))$('athlete-archive').onclick=()=>{
  discipline=bothDisciplines;
  changeView('Frise');
 };
 document.querySelectorAll('[data-shared-athlete]').forEach(link=>link.onclick=event=>{
  if(event.ctrlKey||event.metaKey||event.shiftKey||event.altKey)return;
  event.preventDefault();
  selected=link.dataset.sharedAthlete;
  profilePane='';
  renderBody();
  $('athlete-name')?.focus();
 });
 if($('back-to-athletes'))$('back-to-athletes').onclick=()=>{
  const previous=selected||displayedAthlete?.id;
  selected='';
  renderBody();
  const row=[...document.querySelectorAll('[data-shared-athlete]')].find(link=>link.dataset.sharedAthlete===previous);
  (row??$('title')).focus();
 };
 document.querySelectorAll('[data-profile-pane]').forEach(button=>button.onclick=()=>{
  profilePane=button.dataset.profilePane;
  renderBody();
  document.querySelector('[data-profile-pane][aria-pressed=true]')?.focus();
 });
}


const initialLink=new URLSearchParams(location.hash.slice(1));
const requestedView=initialLink.get('vue');
const requestedDiscipline=initialLink.get('discipline');
if(requestedView==='Courbes')readChartRoute(initialLink);
if(requestedView==='Par nageur'&&['national','international'].includes(initialLink.get('volet')))profilePane=initialLink.get('volet');
if(disciplines.includes(requestedDiscipline))discipline=lastDiscipline=requestedDiscipline;
if(isDirectory(requestedView)&&!disciplines.includes(requestedDiscipline))discipline=bothDisciplines;
if(canOpenView(discipline,requestedView))view=requestedView;
if(requestedView==='Collectifs')view='Par nageur';
if(view==='Frise')timelineDiscipline=discipline;
else if(!isDirectory(view)&&discipline===bothDisciplines)discipline=lastDiscipline;
historySection=sectionFor(view);
if(view==='Par club'){
 const key=clubKey(initialLink.get('club'));
 if(key&&Object.hasOwn(clubs,key))selected=key;
 if(initialLink.has('annee'))clubFilters.year=initialLink.get('annee');
}
const initialFilters=savedFilters.get(discipline);
if(initialLink.has('annee'))initialFilters.year=initialLink.get('annee');
if(initialLink.has('nageur')){
 initialFilters.query=initialLink.get('nageur');
 $('quick-name').value=initialFilters.query;
}
if(view==='Par nageur'&&initialLink.has('athlete')){
 const key=initialLink.get('athlete');
 if(allAthletes().has(linkedId(key)))selected=linkedId(key);
}
$('quick-search').hidden=false;
$('quick-name').oninput=updateAthleteSuggestions;
$('quick-name').onkeydown=event=>{
 const list=$('history-suggestions');
 if(list.hidden)return;
 if(event.key==='Escape'||event.key==='Tab'){
  hideAthleteSuggestions();
  if(event.key==='Escape')event.preventDefault();
  return;
 }
 if(event.key==='Enter'&&suggestionIndex>=0){
  event.preventDefault();
  list.children[suggestionIndex].click();
  return;
 }
 if(event.key!=='ArrowDown'&&event.key!=='ArrowUp')return;
 event.preventDefault();
 list.children[suggestionIndex]?.setAttribute('aria-selected','false');
 const step=event.key==='ArrowDown'?1:-1;
 suggestionIndex=suggestionIndex<0?(step===1?0:list.children.length-1):
  (suggestionIndex+step+list.children.length)%list.children.length;
 const option=list.children[suggestionIndex];
 option.setAttribute('aria-selected','true');
 event.currentTarget.setAttribute('aria-activedescendant',option.id);
 option.scrollIntoView({block:'nearest'});
};
$('history-suggestions').addEventListener('mousedown',event=>event.preventDefault());
document.addEventListener('pointerdown',event=>{
 if(suggestionsRequested&&!$('quick-search').contains(event.target))hideAthleteSuggestions();
});
$('quick-search').onsubmit=event=>{
 event.preventDefault();
 returnPoint=null;
 const query=$('quick-name').value.trim();
 if(view==='Par club'){
  clubFilters.query=query;
  changeView(view);
  ($('club-name')??$('title')).focus();
  return;
 }
 if(query){
  discipline=bothDisciplines;
  profilePane='';
  athleteSearches.set(discipline,{query});
 }
 else{
  athleteSearches.delete(discipline);
  savedFilters.get(discipline).query='';
 }
 changeView('Par nageur');
 ($('athlete-name')??$('section-title')).focus();
};
$('clear-search').onclick=()=>{
 if(view==='Par club')clubFilters.query='';
 else athleteSearches.delete(discipline);
 $('quick-name').value='';
 changeView(view);
 $('quick-name').focus();
};
$('archive-link').onclick=event=>{
 if(event.ctrlKey||event.metaKey||event.shiftKey||event.altKey)return;
 event.preventDefault();
 if(view!=='Archives')changeView('Archives');
 $('title').focus();
};
render();

window.addEventListener('resize',()=>{if(view==='Courbes')showChart(eligible());});
