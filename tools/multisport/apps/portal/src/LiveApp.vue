<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import DisciplineAdmin from './DisciplineAdmin.vue';
import ClubAdmin from './ClubAdmin.vue';
import AccessAdmin from './AccessAdmin.vue';
import RegionalAdministrators from './RegionalAdministrators.vue';
import AccessCases from './AccessCases.vue';
import ClubSpace from './ClubSpace.vue';
import ClubTerritoryAdmin from './ClubTerritoryAdmin.vue';
import { canValidateClubTerritory } from './access-presentation';
import { DirectoryCatalog, DirectoryPage, DisciplineIdentity, type DirectoryCatalog as Catalog, type DirectoryPage as Page, type DisciplineIdentity as Identity, type WorkflowContext } from '@livepalmes/contracts';

const props = defineProps<{ request?: (path: string, signal?: AbortSignal) => Promise<unknown>; remote?: boolean; accessManagement?: boolean; clubAccess?:boolean; adminMutate?: ((path: string, command: unknown) => Promise<unknown>) | undefined; workflow?:WorkflowContext|null; invitation?:{caseId:string;token:string}|null }>();
const emit=defineEmits<{workflowChanged:[];invitationConsumed:[]}>();
const adminEnabled = computed(() => Boolean(props.adminMutate));
const hasTerritories = computed(()=>Boolean(props.workflow&&canValidateClubTerritory(props.workflow.access)));
const selectedClubId = ref<string | null>(null);
const activeMutations = ref(0);
const clubDirectoryDirty=ref(false);
const catalog = ref<Catalog | null>(null);
const page = ref<Page>({ clubs: [], nextCursor: null });
type View='directory'|'disciplines'|'accounts'|'regional'|'workflows'|'club-space'|'territories';
const view = ref<View>(props.invitation&&props.workflow?'workflows':'directory');
const search = ref('');
const filter = ref('');
const cursors = ref<(string | null)[]>([null]);
const busy = ref(true);
const error = ref('');
const heading = ref<HTMLElement | null>(null);
const statusLabels = { active: 'Active', inactive: 'Inactive', dormant: 'En sommeil' };
const practiceLabels = { yes: 'Déclarée', no: 'Non déclarée', unknown: 'Non renseignée' };
const lifecycleLabels = { preparation: 'En préparation', pilote: 'Pilote', ouverte: 'Ouverte', suspendue: 'Suspendue' };
const number = (value: number) => value.toLocaleString('fr-FR');
const pendingCatalog = ref<Identity[]>([]);
const pendingClub = ref<{clubId: string; clubName: string; code: string; target: 'active' | 'dormant'}[]>([]);
const editingCode = ref<string | null>(null);
const formCode = ref('');
const formName = ref('');
const formStatus = ref<Identity['status']>('preparation');
const formError = ref('');
let request: AbortController | null = null;
let debounce: ReturnType<typeof setTimeout> | null = null;
let sequence = 0;
const disciplines = computed(() => catalog.value?.disciplines ?? []);
const firstResult = computed(() => (cursors.value.length - 1) * 25 + 1);
const lastResult = computed(() => firstResult.value + page.value.clubs.length - 1);

async function get(path: string, signal?: AbortSignal): Promise<unknown> {
  if (props.request) return props.request(path, signal);
  const response = await fetch(path, { cache: 'no-store', ...(signal ? {signal} : {}) });
  if (!response.ok) {
    const body = await response.json().catch(() => null) as {error?: string} | null;
    throw new Error(body?.error ?? 'Le référentiel TEST est indisponible.');
  }
  return response.json();
}
async function load(reset = false, reloadCatalog = false) {
  if (reset) cursors.value = [null];
  request?.abort();
  const controller = new AbortController();
  request = controller;
  const stamp = ++sequence;
  busy.value = true; error.value = '';
  try {
    if (!catalog.value || reloadCatalog) {
      const result = DirectoryCatalog.parse(await get('/api/multisport/disciplines', controller.signal));
      if (stamp !== sequence) return;
      catalog.value = result;
    }
    const params = new URLSearchParams();
    if (search.value.trim()) params.set('search', search.value);
    const [discipline, state] = filter.value.split(':');
    if (discipline && state) { params.set('discipline', discipline); params.set('status', state); }
    const cursor = cursors.value.at(-1);
    if (cursor) params.set('cursor', cursor);
    const result = DirectoryPage.parse(await get('/api/multisport/directory?' + params, controller.signal));
    if (stamp === sequence) page.value = result;
  } catch (reason) {
    if (!controller.signal.aborted && stamp === sequence) {
      error.value = reason instanceof Error ? reason.message : 'Le référentiel TEST est indisponible.';
      page.value = { clubs: [], nextCursor: null };
    }
  } finally { if (stamp === sequence) busy.value = false; }
}
function searchChanged() {
  if (debounce) clearTimeout(debounce);
  debounce = setTimeout(() => { void load(true); }, 250);
}
function clearFilters() { search.value = ''; filter.value = ''; void load(true); }
function nextPage() { if (page.value.nextCursor) { cursors.value.push(page.value.nextCursor); void load(); heading.value?.scrollIntoView({block:'start'}); } }
function previousPage() { if (cursors.value.length > 1) { cursors.value.pop(); void load(); heading.value?.scrollIntoView({block:'start'}); } }
function stateOf(club: Page['clubs'][number], code: string) {
  return club.disciplines.find(d => d.disciplineCode === code) ?? { disciplineCode:code, federalPractice:'unknown' as const, operationalStatus:'inactive' as const };
}
function draftClub(club: Page['clubs'][number], code: string) {
  const current = stateOf(club, code);
  const target = current.operationalStatus === 'active' ? 'dormant' : 'active';
  pendingClub.value = [...pendingClub.value.filter(p => p.clubId !== club.clubId || p.code !== code),{clubId:club.clubId,clubName:club.officialName ?? 'Club sans nom',code,target}];
}
function clubDraft(id: string, code: string) { return pendingClub.value.find(p=>p.clubId===id && p.code===code); }
function newDiscipline() { editingCode.value=null; formCode.value=''; formName.value=''; formStatus.value='preparation'; formError.value=''; }
function editDiscipline(d: Identity) {
  editingCode.value=d.code; formCode.value=d.code; formName.value=d.name; formStatus.value=d.status; formError.value='';
}
function saveDraft() {
  formError.value='';
  const parsed = DisciplineIdentity.safeParse({code:formCode.value.trim().toUpperCase(),name:formName.value.trim(),status:formStatus.value});
  if (!parsed.success) { formError.value='Renseigne un code de discipline valide et un nom.'; return; }
  const item=parsed.data;
  if (!editingCode.value && (disciplines.value.some(d=>d.code===item.code)||pendingCatalog.value.some(d=>d.code===item.code))) {
    formError.value='Ce code est déjà utilisé.'; return;
  }
  pendingCatalog.value=[...pendingCatalog.value.filter(d=>d.code!==item.code),item];
  newDiscipline();
}
function selectView(next:View) {
  view.value=next; selectedClubId.value=null;
  if(clubDirectoryDirty.value&&(next==='directory'||next==='disciplines')){clubDirectoryDirty.value=false;void load(true,true);}
}
watch(()=>props.clubAccess,allowed=>{if(!allowed&&view.value==='club-space')selectView('directory');});
watch(hasTerritories,allowed=>{if(!allowed&&view.value==='territories')selectView('directory');});
async function submitMutation(path:string, command:unknown):Promise<unknown> {
  if (!props.adminMutate) throw new Error('Modification TEST indisponible.');
  activeMutations.value++;
  try { return await props.adminMutate(path, command); } finally { activeMutations.value--; }
}
function refreshAfterChange() { void load(true, true); }
function resetDrafts() { pendingCatalog.value=[]; pendingClub.value=[]; newDiscipline(); }
onMounted(() => { void load(true, true); });
onUnmounted(() => { request?.abort(); if (debounce) clearTimeout(debounce); });
</script>

<template>
  <header class="site-header">
    <div class="header-inner">
      <a class="brand" :href="remote ? '/multisport-test/' : '/'" aria-label="LivePalmes Multisport">
        <span class="brand-mark" aria-hidden="true">LP</span><span>LivePalmes <strong>Multisport</strong></span>
      </a>
      <span class="test-tag">RECETTE · données réelles</span><slot name="session"/>
    </div>
  </header>
  <main>
    <div class="intro">
      <div>
        <h1>Administration Multisport</h1>
        <p class="subtitle">Référentiel des clubs et des disciplines de la base TEST.</p>
      </div>
      <button v-if="view==='directory'||view==='disciplines'" class="secondary" type="button" :disabled="busy || activeMutations>0" @click="load(true, true)">Actualiser</button>
    </div>
    <nav aria-label="Administration" class="live-nav">
      <button type="button" :class="{selected:view==='directory'}" :disabled="activeMutations>0" @click="selectView('directory')">Annuaire des clubs</button>
      <button type="button" :class="{selected:view==='disciplines'}" :disabled="activeMutations>0" @click="selectView('disciplines')">Gestion des disciplines</button>
      <button v-if="accessManagement" type="button" :class="{selected:view==='accounts'}" :disabled="activeMutations>0" @click="selectView('accounts')">Comptes et habilitations</button>
      <button v-if="clubAccess" type="button" :class="{selected:view==='club-space'}" :disabled="activeMutations>0" @click="selectView('club-space')">Mes clubs</button>
      <button v-if="hasTerritories" type="button" :class="{selected:view==='territories'}" :disabled="activeMutations>0" @click="selectView('territories')">Territoires des clubs</button>
      <button v-if="workflow?.canRoster" type="button" :class="{selected:view==='regional'}" :disabled="activeMutations>0" @click="selectView('regional')">Administrateurs par région</button>
      <button v-if="workflow" type="button" :class="{selected:view==='workflows'}" :disabled="activeMutations>0" @click="selectView('workflows')">Demandes et invitations</button>
    </nav>
    <p v-if="error && (view==='directory'||view==='disciplines')" class="feedback blocked" role="alert">{{ error }}</p>
    <p v-if="busy && !catalog" class="empty" role="status">Connexion à la base TEST…</p>
    <div v-if="catalog && (view==='directory'||view==='disciplines')" class="stats live-stats" aria-label="Indicateurs">
      <section class="stat"><span>Clubs référencés</span><strong>{{ number(catalog.totalClubs) }}</strong></section>
      <section v-for="d in disciplines" :key="d.code" class="stat"><span><span class="dot" :class="d.code.toLowerCase()"></span> {{ d.code }} actifs</span><strong>{{ number(d.active) }}</strong></section>
    </div>
    <AccessAdmin v-if="view==='accounts' && accessManagement" :request="get" :mutate="submitMutation" />
    <ClubSpace v-else-if="view==='club-space'&&clubAccess" :request="get" :mutate="submitMutation" :workflow-available="Boolean(workflow)" @show-workflow="selectView('workflows')" @changed="clubDirectoryDirty=true" />
    <ClubTerritoryAdmin v-else-if="view==='territories'&&hasTerritories" :request="get" :mutate="submitMutation" />
    <RegionalAdministrators v-else-if="view==='regional' && workflow?.canRoster" :request="get" />
    <AccessCases v-else-if="view==='workflows' && workflow" :request="get" :mutate="submitMutation" :context="workflow" :invitation="invitation??null" @changed="emit('workflowChanged')" @consumed="emit('invitationConsumed')" />
    <ClubAdmin v-else-if="adminEnabled && selectedClubId && view==='directory'" :key="selectedClubId" :club-id="selectedClubId" :request="get" :mutate="submitMutation" @close="selectedClubId=null" @changed="refreshAfterChange" />
    <section v-else-if="view==='directory' && catalog" class="directory" aria-label="Annuaire des clubs">
      <div class="directory-controls">
        <div class="search-group">
          <label for="club-search">Rechercher un club</label>
          <input id="club-search" v-model="search" type="search" placeholder="Début de nom, sigle, ville ou numéro fédéral" maxlength="200" @input="searchChanged">
        </div>
        <div class="filter-group">
          <label for="activity-filter">Activité disciplinaire</label>
          <select id="activity-filter" v-model="filter" @change="load(true)">
            <option value="">Tous les clubs</option>
            <optgroup v-for="d in disciplines" :key="d.code" :label="d.code">
              <option :value="d.code+':active'">{{ d.code }} active</option>
              <option :value="d.code+':inactive'">{{ d.code }} inactive</option>
              <option :value="d.code+':dormant'">{{ d.code }} en sommeil</option>
            </optgroup>
          </select>
        </div>
        <button v-if="search || filter" type="button" class="text-button" @click="clearFilters">Effacer les filtres</button>
      </div>
      <div ref="heading" class="directory-heading">
        <p v-if="busy" aria-live="polite">Chargement…</p>
        <p v-else-if="page.clubs.length" aria-live="polite">Clubs {{ firstResult }}–{{ lastResult }} <span v-if="!search && !filter">sur {{ number(catalog.totalClubs) }}</span></p>
        <p v-else aria-live="polite">Aucun résultat</p>
        <span class="hint">Pratique fédérale et activation LivePalmes distinctes</span>
      </div>
      <p v-if="!busy && !page.clubs.length" class="empty">Aucun club ne correspond à ces critères.</p>
      <article v-for="club in page.clubs" :key="club.clubId" class="club-row live-row" :data-club-id="club.clubId">
        <div class="club-identity">
          <h3>{{ club.officialName ?? 'Club sans nom' }}</h3>
          <p v-if="club.shortName || club.city">{{ [club.shortName,club.city].filter(Boolean).join(' · ') }}</p>
          <p class="club-number">N° fédéral <strong>{{ club.federalNumber ?? 'Non renseigné' }}</strong></p>
          <p v-if="club.napReferenced" class="native-note">Club historique NAP</p>
          <button v-if="adminEnabled" type="button" class="secondary" :aria-label="'Gérer '+(club.officialName??'ce club')" @click="selectedClubId=club.clubId">Gérer le club</button>
        </div>
        <div class="live-disciplines">
          <div v-for="d in disciplines" :key="d.code" class="discipline-card" :class="d.code.toLowerCase()">
            <div class="discipline-top"><strong class="discipline-code">{{ d.code }}</strong><span class="state" :class="stateOf(club,d.code).operationalStatus">{{ statusLabels[stateOf(club,d.code).operationalStatus] }}</span></div>
            <p class="practice">Pratique fédérale · {{ practiceLabels[stateOf(club,d.code).federalPractice] }}</p>
            <button v-if="!adminEnabled" type="button" class="secondary" :aria-label="'Préparer un changement '+d.code+' pour '+(club.officialName??'ce club')" @click="draftClub(club,d.code)">{{ stateOf(club,d.code).operationalStatus==='active'?'Préparer la mise en sommeil':'Préparer l’activation' }}</button>
            <p v-if="clubDraft(club.clubId,d.code)" class="draft-note" role="status">Brouillon · {{ clubDraft(club.clubId,d.code)?.target==='active'?'activation':'mise en sommeil' }}</p>
          </div>
        </div>
      </article>
      <nav class="pagination" aria-label="Pagination">
        <button type="button" class="secondary" :disabled="busy || cursors.length===1" @click="previousPage">← Précédent</button><span>Page {{ cursors.length }}</span>
        <button type="button" class="secondary" :disabled="busy || !page.nextCursor" @click="nextPage">Suivant →</button>
      </nav>
    </section>
    <DisciplineAdmin v-else-if="view==='disciplines' && catalog && adminEnabled" :disciplines="disciplines" :submit="command=>submitMutation('/api/multisport/admin/disciplines',command)" @saved="refreshAfterChange" />
    <section v-else-if="view==='disciplines' && catalog" class="management" aria-label="Gestion des disciplines">
      <div class="management-main">
        <div class="directory"><div class="management-title"><h2>Disciplines du référentiel</h2><button class="primary" type="button" @click="newDiscipline">Nouvelle discipline</button></div>
          <article v-for="d in disciplines" :key="d.code" class="catalog-row">
            <div><h3>{{ d.name }}</h3><p>{{ d.code }} · {{ lifecycleLabels[d.status] }}</p></div>
            <div class="catalog-numbers"><span><strong>{{ number(d.active) }}</strong> actifs</span><span><strong>{{ number(d.dormant) }}</strong> en sommeil</span><span><strong>{{ number(d.inactive) }}</strong> inactifs</span></div>
            <button class="secondary" type="button" :aria-label="'Préparer la modification de '+d.code" @click="editDiscipline(d)">Modifier</button>
          </article>
        </div>
        <form class="directory discipline-form" @submit.prevent="saveDraft">
          <h2>{{ editingCode ? 'Modifier '+editingCode : 'Proposer une discipline' }}</h2>
          <p class="hint">Préparation locale. Les changements seront validés via les droits Multisport avant enregistrement.</p>
          <div><label for="discipline-code">Code</label><input id="discipline-code" v-model="formCode" maxlength="32" :disabled="!!editingCode" placeholder="Ex. HOCKEY" required></div>
          <div><label for="discipline-name">Nom de la discipline</label><input id="discipline-name" v-model="formName" maxlength="120" placeholder="Ex. Hockey subaquatique" required></div>
          <div><label for="discipline-status">État du module</label><select id="discipline-status" v-model="formStatus"><option v-for="(label,key) in lifecycleLabels" :key="key" :value="key">{{ label }}</option></select></div>
          <p v-if="formError" class="feedback blocked" role="alert">{{ formError }}</p>
          <button type="submit" class="primary">Enregistrer le brouillon</button>
        </form>
      </div>
    </section>
    <section v-if="pendingCatalog.length || pendingClub.length" class="directory drafts" aria-label="Brouillons">
      <div class="management-title"><h2>Brouillons de modifications ({{ pendingCatalog.length + pendingClub.length }})</h2><button class="text-button" type="button" @click="resetDrafts">Effacer les brouillons</button></div>
      <p class="hint">Les états réels restent ceux de la base TEST. Les changements de clubs actifs devront vérifier les engagements.</p>
      <ul><li v-for="d in pendingCatalog" :key="d.code">{{ d.code }} · {{ d.name }} · {{ lifecycleLabels[d.status] }}</li><li v-for="d in pendingClub" :key="d.clubId+d.code">{{ d.clubName }} · {{ d.code }} · {{ d.target==='active'?'Activation':'Mise en sommeil' }}</li></ul>
    </section>
    <footer v-if="adminEnabled">Administration du référentiel RECETTE. Les comptes et engagements NAP restent dans leur environnement de référence.</footer>
    <footer v-else>{{ remote ? 'Référentiel RECETTE en lecture seule.' : 'Connexion locale au référentiel RECETTE en lecture seule.' }} Les brouillons restent dans cette session.</footer>
  </main>
</template>

<style src="./demo.css"></style>
<style>
.live-nav{display:flex;gap:.45rem;flex-wrap:wrap;margin:0 0 1rem;border-bottom:1px solid #d6e0e6}
.live-nav button{background:transparent;color:#36546a;border:0;border-bottom:3px solid transparent;border-radius:0;padding:.6rem 1rem}
.live-nav button.selected{border-color:#145579;color:#145579}
.live-stats{grid-template-columns:repeat(auto-fit,minmax(135px,1fr))}
.live-row{grid-template-columns:minmax(0,1fr)}
.live-disciplines{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(150px,100%),1fr));gap:.6rem;min-width:0}
.live-row .club-identity{grid-column:auto}
.management-main{display:grid;gap:1rem}
.management-title{display:flex;align-items:center;justify-content:space-between;gap:.6rem;flex-wrap:wrap;padding:1rem}
.catalog-row{padding:1rem;border-top:1px solid #e3eaee;display:grid;gap:.6rem}
.catalog-row h3{font-size:1rem}
.catalog-row p,.catalog-numbers{font-size:.86rem;color:#526d7d}
.catalog-numbers{display:flex;gap:.9rem;flex-wrap:wrap}
.catalog-numbers strong{color:#16344a}
.discipline-form{padding:1rem;display:grid;gap:.8rem;align-self:start}
.draft-note{font-size:.78rem;color:#855013;font-weight:650}
.drafts{margin-top:1rem;padding:0 1rem 1rem}
.drafts .management-title{padding:1rem 0}
.drafts ul{font-size:.9rem;padding-left:1.2rem;margin:.5rem 0}
@media(min-width:760px){.live-row{grid-template-columns:minmax(0,1fr) minmax(0,1.8fr)}.management-main{grid-template-columns:minmax(0,1.4fr) minmax(0,1fr)}.catalog-row{grid-template-columns:1.3fr 1fr auto;align-items:center}}
</style>
