<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { RegionalRoster, type RegionalRoster as Roster } from '@livepalmes/contracts';
const props=defineProps<{request:(path:string,signal?:AbortSignal)=>Promise<unknown>}>();
const data=ref<Roster|null>(null),busy=ref(false),error=ref(''),discipline=ref(''),region=ref('');
const selectedDisciplines=computed(()=>data.value?.disciplines.filter(d=>!discipline.value||d.id===discipline.value)??[]);
const selectedRegions=computed(()=>data.value?.regions.filter(r=>!region.value||r.id===region.value)??[]);
const cells=computed(()=>new Map(data.value?.cells.map(c=>[c.disciplineId+':'+c.territoryId,c.members])??[]));
function members(d:string,r:string){return cells.value.get(d+':'+r);}
const visibleRegions=computed(()=>selectedRegions.value.filter(r=>selectedDisciplines.value.some(d=>members(d.id,r.id)!==undefined)));
async function load(){busy.value=true;error.value='';try{data.value=RegionalRoster.parse(await props.request('/api/multisport/admin/workflows/roster'));if(!data.value.disciplines.some(d=>d.id===discipline.value))discipline.value='';if(!data.value.regions.some(r=>r.id===region.value))region.value='';}catch(reason){error.value=reason instanceof Error?reason.message:'Annuaire indisponible.';}finally{busy.value=false;}}
onMounted(load);
</script>
<template>
  <section class="directory roster" aria-label="Administrateurs par région">
    <div class="roster-heading"><div><h2>Administrateurs par région</h2><p class="hint">Sélectionnez une région ou une discipline pour retrouver ses responsables.</p></div><button class="secondary" :disabled="busy" @click="load">Actualiser</button></div>
    <p v-if="error" class="feedback blocked" role="alert">{{ error }}</p>
    <p v-else-if="busy" class="empty" role="status">Chargement des responsables…</p>
    <template v-else-if="data">
      <div class="roster-filters"><div><label for="roster-discipline">Discipline</label><select id="roster-discipline" v-model="discipline"><option value="">Toutes les disciplines</option><option v-for="d in data.disciplines" :key="d.id" :value="d.id">{{ d.code }}</option></select></div><div><label for="roster-region">Région</label><select id="roster-region" v-model="region"><option value="">Toutes les régions</option><option v-for="r in data.regions" :key="r.id" :value="r.id">{{ r.name }}</option></select></div></div>
      <p v-if="!visibleRegions.length" class="empty">Aucune région dans ce périmètre.</p>
      <article v-for="r in visibleRegions" :key="r.id" class="region-row"><h3>{{ r.name }}</h3><div class="region-cells"><template v-for="d in selectedDisciplines" :key="d.id"><details v-if="members(d.id,r.id)!==undefined" class="region-cell"><summary><strong>{{ d.code }}</strong><span :class="members(d.id,r.id)?.length?'has-admin':'no-admin'">{{ members(d.id,r.id)?.length ? `${members(d.id,r.id)?.length} responsable(s)` : 'Aucun administrateur' }}</span></summary><ul v-if="members(d.id,r.id)?.length"><li v-for="person in members(d.id,r.id)" :key="person.uid"><strong>{{ person.name || person.email || 'Compte sans nom' }}</strong><a v-if="person.email" :href="'mailto:'+person.email">{{ person.email }}</a><small v-if="person.source!=='multisport'">{{ person.source==='both'?'NAP historique et Multisport':'NAP historique' }}</small></li></ul></details></template></div></article>
      <p v-if="data.unresolvedNap" class="hint roster-note">{{ data.unresolvedNap }} habilitation(s) NAP historique(s) restent à rapprocher d’une région.</p>
    </template>
  </section>
</template>
<style scoped>
.roster-heading,.roster-filters{display:flex;justify-content:space-between;align-items:flex-start;gap:1rem;flex-wrap:wrap;padding:1rem}.roster-filters{justify-content:flex-start;background:#f7fafb}.roster-filters>div{flex:1;min-width:170px}.region-row{display:grid;grid-template-columns:minmax(150px,1fr) minmax(0,3fr);gap:1rem;padding:1rem;border-top:1px solid #e1e9ee}.region-row h3{font-size:1rem}.region-cells{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(210px,100%),1fr));gap:.5rem}.region-cell{border:1px solid #d6e0e6;border-radius:.45rem;padding:.65rem;min-width:0}.region-cell summary{cursor:pointer;display:flex;justify-content:space-between;gap:.5rem;flex-wrap:wrap;list-style-position:inside}.region-cell ul{list-style:none;padding:0;margin:.6rem 0 0}.region-cell li{display:grid;gap:.2rem;border-top:1px solid #e2e9ed;padding:.5rem 0;overflow-wrap:anywhere}.region-cell small{color:#4b677a}.region-cell a{color:#145579}.has-admin{color:#176550;font-size:.85rem}.no-admin{color:#87551b;font-size:.85rem}.roster-note{padding:1rem}@media(max-width:600px){.region-row{grid-template-columns:1fr;gap:.5rem}.region-cells{grid-template-columns:1fr 1fr}.region-cell{padding:.5rem}}
</style>
