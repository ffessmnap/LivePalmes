"use strict";
// One reviewed WinPalme export. No interpretation of ???, FE seed times
// or team categories outside this exact pair of original documents.
const {createHash}=require("node:crypto");
const TXT="7dea1a04dfddcbef470b05f471f549284a457b36718fe822910ca2084b2eb380";
const PDF="e75e3cacb9b5af622e98f6b5ed3981afe90c9781d7e9c42b7b1746b86f76318d";
// Ordered [source line, hints 5 & 6, fifth cumulative time] from the protocol.
const RELAYS="ce51cfd5684f7759d720392ce61c7fcd1cdc0288e55c794b0f57b898109890ae";
const clubs=5148,masters=5241;
const firstCourses=new Map([["6X50SF","50SF"],["6X50SBA","50BI"],["6X100SBI","100BI"]]);
function apply(decoded,input){
  if(decoded.fileHash!==TXT && !input.dijonRelays && decoded.metadata.wid!=="CNNP202612129472")return;
  const extra=input.dijonRelays;
  if(input.sourceType!=="winpalme-zip-preview"||decoded.fileHash!==TXT||input.textManifest?.hash!==TXT||
      input.protocolManifest?.hash!==PDF||!Array.isArray(extra)||extra.length!==63||
      createHash("sha256").update(JSON.stringify(extra)).digest("hex")!==RELAYS)
    throw new TypeError("Dijon requiert le ZIP contrôlé du 13 décembre 2026 avec son protocole complet et les six relayeurs. Rechargez le portail ou vérifiez le fichier.");
  if(input.courseBindings?.length)throw new TypeError("Les épreuves du protocole de Dijon ne peuvent pas être remplacées.");
  partition(decoded,Number(input.competitionId),extra);
}
function partition(decoded,id,extra){
  if(id!==clubs&&id!==masters)throw new TypeError("Sélectionnez Clubs ou Clubs Masters de Dijon.");
  const team=r=>r.kind==="REL"?r.course==="4X100SB":r.cells[20]==="X40+";
  const mine=r=>team(r)===(id===masters);
  const ignored=r=>r.status==="???"||r.exclusionReason==="no-result";
  const all=[...decoded.rows,...decoded.excluded];
  if(decoded.excluded.some(r=>!ignored(r)&&!mine(r)))throw new TypeError("Exclusion hors de la fiche sélectionnée.");
  const people=new Map(all.filter(r=>r.kind==="NAG"&&!ignored(r)).map(r=>[r.swimmerHint,r]));
  const supplements=new Map(extra.map(([line,...fields])=>[line,fields]));
  const retained=r=>mine(r)&&!ignored(r);
  decoded.rows=decoded.rows.filter(retained);
  decoded.excluded=decoded.excluded.filter(retained);
  const active=new Set(decoded.rows.map(r=>r.sourceLine));
  decoded.issues=decoded.issues.filter(i=>!i.sourceLine||active.has(i.sourceLine));
  for(const r of decoded.rows){
    if(r.kind==="NAG"){
      if(id===clubs&&/^59:59\.[1-8]0$/.test(r.entryTime))r.clash=true;
    }else if(id===masters){
      const age=r.memberHints.reduce((sum,h)=>sum+2027-Number(people.get(h).birthDate.slice(0,4)),0);
      if(age<180||age>=260)throw new TypeError("Catégorie Masters différente du protocole.");
      r.category=age<220?"X180":"X220";
    }else{
      const [fifth,sixth,time]=supplements.get(r.sourceLine);
      r.memberHints.push(fifth,sixth);
      r.splits.push(time);
    }
  }
  const rows=decoded.rows,individual=rows.filter(r=>r.kind==="NAG"),relays=rows.filter(r=>r.kind==="REL");
  const timed=a=>a.filter(r=>r.eligible).length;
  decoded.dijon={id,otherId:id===clubs?masters:clubs,individual:timed(individual.filter(r=>!r.clash)),clash:timed(individual.filter(r=>r.clash)),relays:timed(relays),ignored:all.filter(ignored).length};
  decoded.summary={rows:rows.length+decoded.excluded.length,individual:individual.length,relays:relays.length,eligible:timed(rows),statusOnly:rows.length-timed(rows),retained:rows.length,excluded:decoded.excluded.length,automaticExcluded:0,issues:decoded.issues.length};
  decoded.confirmable=!!rows.length&&!decoded.issues.length;
}
module.exports={apply,partition,firstCourses};
