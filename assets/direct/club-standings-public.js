
(function(global){
  'use strict';
  const esc=global.LivePalmesDirectPresentation.esc,ui=global.LivePalmesDirectPresentation;
  const tabs={clubs:'Clubs',general:'Général clubs',men:'Hommes',women:'Femmes',masters:'Masters'};
  let dialog=null,button=null,editions={},selected='general',request=0,revision=null,previewing=false;
  let highlightedClub='';
  const table=(results,relay=false)=>{
    if(!results.length)return '<p class="direct-note">Aucune contribution comptabilisée.</p>';
    return '<div class="direct-table-wrap"><table class="direct-contributions"><thead><tr><th>Épreuve</th><th>Temps</th><th>Place</th><th>Points</th></tr></thead><tbody>'+
      results.map(row=>`<tr>
        <td class="contribution-event">${esc(row.eventLabel||row.event||row.eventCode)}${relay&&row.members?.length?'<details><summary>Relayeurs</summary>'+row.members.map(esc).join(' · ')+'</details>':''}</td>
        <td class="contribution-time"><span class="contribution-label" aria-hidden="true">Temps </span>${esc(row.time||row.timing||row.status||'—')}</td>
        <td class="contribution-rank"><span class="contribution-label" aria-hidden="true">Place </span>${esc(row.rank||'—')}</td>
        <td class="contribution-points"><span class="contribution-label">${row.points>0?'+':''}</span>${esc(row.points??0)}<span class="contribution-label"> pts</span></td>
      </tr>`).join('')+'</tbody></table></div>';
  };
  function teamHeading(row,label,composition=false){
    const mine=!previewing&&highlightedClub&&global.LivePalmesDirectEventView.baseClub(row.club).toUpperCase()===highlightedClub;
    const heading=composition?`<strong>${esc(label)}</strong>`:`<span>${esc(row.rank)}</span><strong>${esc(label)}</strong><b>${esc(row.points)} pts</b>`;
    return `<details class="direct-standings-team${composition?' direct-roster-team':''}${mine?' direct-standings-mine':''}"><summary${mine?' aria-description="Mon club"':''}>${heading}</summary>`;
  }
  const person=person=>'<details class="direct-standings-person"><summary><strong>'+esc(person.name)+'</strong><span>'+esc(person.points??0)+' pts</span></summary>'+table(person.results||[])+'</details>';
  function teamView(row){
    return teamHeading(row,row.club+' · '+row.label)+
    '<div><h4>Titulaires</h4>'+(row.members||[]).map(person).join('')+
    (row.reserve?'<h4>Remplaçant</h4>'+person(row.reserve):'')+
    (row.relays?.length?'<h4>Relais</h4>'+table(row.relays,true):'')+'</div></details>';
  }
  function generalView(row){
    return teamHeading(row,row.club)+
    '<div><p>Hommes · '+esc(row.men?.label||'Équipe absente')+' · '+esc(row.men?.points||0)+' pts</p>'+
    '<p>Femmes · '+esc(row.women?.label||'Équipe absente')+' · '+esc(row.women?.points||0)+' pts</p></div></details>';
  }
  function rosterView(teams){
    return '<p class="direct-note">Équipes engagées</p><div class="direct-standings-list">'+teams.map(team=>
      teamHeading(team,team.club+' · '+team.label,true)+'<div><h4>Titulaires</h4><ul>'+
      team.members.map(member=>'<li>'+esc(member.name)+'</li>').join('')+'</ul>'+
      (team.reserve?'<h4>Remplaçant</h4><p>'+esc(team.reserve.name)+'</p>':'')+'</div></details>').join('')+'</div>';
  }
  function render(status=''){
    const available=Object.keys(editions).flatMap(mode=>mode==='clubs'&&editions.clubs.kind!=='roster'?['general','men','women']:[mode]);
    if(!available.includes(selected))selected=available[0];
    const edition=editions[selected==='masters'?'masters':'clubs'];
    const rows=selected==='general'?edition?.general||[]:(edition?.teams||[]).filter(team=>team.sex===({masters:'X',men:'M',women:'F'})[selected]);
    const published=ui.publicationTime(edition?.updatedAt);
    dialog.innerHTML='<header class="direct-dialog-head"><h2 id="directClubStandingsPublicTitle">'+(previewing?'Aperçu du calcul':'Classements équipes')+'</h2><button type="button" class="secondary" data-standings-close>Fermer</button></header>'+
      (available.length?'<nav class="direct-nav" aria-label="Classement affiché">'+available.map(tab=>'<button type="button" data-standings-category="'+tab+'" aria-pressed="'+(selected===tab)+'">'+tabs[tab]+'</button>').join('')+'</nav>':'')+
      (edition?.kind==='roster'?rosterView(edition.teams):edition?'<p class="direct-note">'+(published?'Mis à jour à <time datetime="'+esc(published.iso)+'">'+esc(published.time)+'</time> · ':'')+
      esc(edition.completeEvents)+' / '+esc(edition.totalEvents)+' épreuves · '+(edition.completeEvents===edition.totalEvents?'Programme complet':'Classement provisoire')+'</p>'+
      '<div class="direct-standings-list">'+rows.map(selected==='general'?generalView:teamView).join('')+'</div>':'<p class="direct-note" role="status">'+esc(status||'Aucun classement publié.')+'</p>');
  }
  async function load(){
    const token=++request;
    editions={};render('Chargement du classement…');
    try{
      const url=new URL(global.LivePalmesEnvironment.napReaderUrl);
      url.searchParams.set('action','direct');url.searchParams.set('id',new URLSearchParams(location.search).get('id'));url.searchParams.set('view','standings');
      const response=await fetch(url,{cache:'no-store',signal:AbortSignal.timeout(15000)});
      if(!response.ok)throw Error('Classement indisponible. Réessayer.');
      const data=await response.json();
      if(data.source!=='nap'||!data.standings)throw Error('Classement indisponible. Réessayer.');
      if(token!==request||!dialog.open)return;
      editions=Object.fromEntries(['clubs','masters'].filter(kind=>data.standings[kind]).map(kind=>[kind,data.standings[kind]]));render();
    }catch(error){if(token===request&&dialog.open)render(error.message);}
  }
  function setup(){
    if(dialog)return;
    button=document.getElementById('directClubStandingsButton');
    dialog=document.createElement('dialog');dialog.id='directClubStandingsPublic';dialog.className='direct-dialog direct-standings-dialog';
    dialog.setAttribute('aria-labelledby','directClubStandingsPublicTitle');document.body.append(dialog);
    if(button)button.onclick=()=>{previewing=false;dialog.showModal();void load();};
    dialog.onclose=()=>{request++;editions={};};
    dialog.onclick=event=>{
      if(event.target.closest('[data-standings-close]')){dialog.close();return;}
      const tab=event.target.closest('[data-standings-category]');
      if(tab){selected=tab.dataset.standingsCategory;render();dialog.querySelector('[data-standings-category="'+selected+'"]')?.focus();}
    };
  }
  function update(data,club=''){
    setup();
    if(!button)return;
    highlightedClub=club.toUpperCase();
    button.hidden=!data.standingsAvailable?.length;
    document.getElementById('calendarLink').hidden=!button.hidden;
    const current=data.config?.revision;
    if(current!==revision){revision=current;if(dialog.open&&!previewing){if(button.hidden)dialog.close();else void load();}}
  }
  function preview(mode,calculation){
    if(!calculation?.completeEvents)return;
    setup();previewing=true;editions={[mode]:calculation};selected=mode==='masters'?'masters':'general';render();dialog.showModal();
  }
  global.LivePalmesDirectClubStandingsPublic={update,preview};
})(window);
