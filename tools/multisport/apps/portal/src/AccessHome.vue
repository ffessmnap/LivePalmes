<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import { AccessSelf, WorkflowContext, type AccessSelf as AccessContext, type WorkflowContext as Workflow } from '@livepalmes/contracts';
import { accountStatusLabel, canValidateClubTerritory, displayDate, grantStatus, roleLabels } from './access-presentation';
import RegionalAdministrators from './RegionalAdministrators.vue';
import AccessCases from './AccessCases.vue';
import ClubSpace from './ClubSpace.vue';
import ClubTerritoryAdmin from './ClubTerritoryAdmin.vue';

const props = defineProps<{
  request: (path: string, signal?: AbortSignal) => Promise<unknown>;
  context?: AccessContext | null | undefined;
  workflow?:Workflow|null;
  mutate?:((path:string,command:unknown)=>Promise<unknown>)|undefined;
  invitation?:{caseId:string;token:string}|null;
}>();
const emit=defineEmits<{workflowChanged:[];rightsRefreshed:[context:AccessContext,workflow:Workflow|null];invitationConsumed:[]}>();
const view=ref<'rights'|'regional'|'workflows'|'clubs'|'territories'>(props.invitation||props.workflow&&props.workflow.access.msStatus==='unregistered'?'workflows':'rights');
const current = ref<AccessContext | null>(null);
const busy = ref(false);
const error = ref('');
let controller: AbortController | null = null;
let sequence = 0;
const effectiveCount = computed(() => current.value?.grants.filter(grant => grant.effective).length ?? 0);
const visibleGrants = computed(() => current.value?.grants.filter(grant => grant.effective) ?? []);
const hasClub = computed(() => visibleGrants.value.some(grant=>grant.roleCode==='club'&&grant.scope.type==='club'));
const hasTerritories = computed(()=>Boolean(props.workflow&&canValidateClubTerritory(current.value)));

function receiveContext(context: AccessContext) {
  controller?.abort(); sequence++;
  current.value = AccessSelf.parse(context);
  error.value = ''; busy.value = false;
}
async function load() {
  controller?.abort(); controller = new AbortController();
  const active = controller;
  const stamp = ++sequence;
  busy.value = true; error.value = '';
  try {
    const nextWorkflow = props.workflow ? WorkflowContext.parse(await props.request('/api/multisport/admin/workflows/context',active.signal)) : null;
    const result = nextWorkflow?.access ?? AccessSelf.parse(await props.request('/api/multisport/admin/access/me', active.signal));
    if (stamp === sequence) {
      current.value = result;
      emit('rightsRefreshed',result,nextWorkflow);
    }
  } catch (reason) {
    if (stamp === sequence && !active.signal.aborted) {
      current.value = null;
      error.value = reason instanceof Error ? reason.message : 'Vos habilitations sont momentanément indisponibles.';
    }
  } finally { if (stamp === sequence) busy.value = false; }
}
onMounted(() => { if (props.context) receiveContext(props.context); else void load(); });
watch(() => props.context, context => { if (context) receiveContext(context); else if (context === null) void load(); });
watch(hasClub,allowed=>{if(!allowed&&view.value==='clubs')view.value='rights';});
watch(hasTerritories,allowed=>{if(!allowed&&view.value==='territories')view.value='rights';});
onUnmounted(() => { sequence++; controller?.abort(); });
</script>

<template>
  <header class="site-header"><div class="header-inner"><span class="brand"><span class="brand-mark" aria-hidden="true">LP</span><span>LivePalmes <strong>Multisport</strong></span></span><span class="test-tag">TEST</span><slot name="session"/></div></header>
  <main class="access-home">
    <div class="intro"><div><h1>Mes habilitations</h1><p class="subtitle">Retrouvez vos rôles et les périmètres qui vous sont attribués.</p></div><button class="secondary" type="button" :disabled="busy" @click="load">Actualiser mes droits</button></div>
    <nav v-if="workflow||hasClub" class="access-home-nav" aria-label="Espace Multisport"><button class="secondary" @click="view='rights'">Mes droits</button><button v-if="hasClub" class="secondary" @click="view='clubs'">Mes clubs</button><button v-if="hasTerritories" class="secondary" @click="view='territories'">Territoires des clubs</button><button v-if="workflow?.canRoster" class="secondary" @click="view='regional'">Administrateurs par région</button><button v-if="workflow" class="secondary" @click="view='workflows'">Demandes et invitations</button></nav>
    <ClubSpace v-if="view==='clubs'&&hasClub" :request="request" :mutate="mutate" :workflow-available="Boolean(workflow)" @show-workflow="view='workflows'" />
    <ClubTerritoryAdmin v-else-if="view==='territories'&&hasTerritories&&mutate" :request="request" :mutate="mutate" />
    <RegionalAdministrators v-else-if="view==='regional'&&workflow?.canRoster" :request="request" />
    <AccessCases v-else-if="view==='workflows'&&workflow&&mutate" :request="request" :mutate="mutate" :context="workflow" :invitation="invitation??null" @changed="emit('workflowChanged')" @consumed="emit('invitationConsumed')" />
    <section v-else-if="error" class="directory access-home-message" aria-label="Erreur de chargement"><p class="feedback blocked" role="alert">{{ error }}</p><button class="secondary" type="button" @click="load">Réessayer</button></section>
    <p v-else-if="busy" class="directory empty" role="status">Vérification de vos habilitations…</p>
    <template v-else-if="current">
      <section class="directory access-home-panel" aria-label="Votre compte Multisport">
        <div class="account-state"><h2>Mon compte Multisport</h2><span class="state" :class="current.msStatus === 'active' ? 'active' : 'inactive'">{{ accountStatusLabel(current.msStatus) }}</span></div>
        <p v-if="current.msStatus === 'unregistered'">Votre compte de connexion est reconnu. Vos responsabilités Multisport apparaîtront ici lorsqu’elles auront été attribuées.</p>
        <p v-else-if="current.msStatus === 'suspended'">Les habilitations Multisport de votre compte sont suspendues. Contactez un administrateur général.</p>
        <p v-else>{{ effectiveCount }} habilitation{{ effectiveCount > 1 ? 's' : '' }} effective{{ effectiveCount > 1 ? 's' : '' }}.</p>
      </section>
      <section class="directory access-home-panel" aria-label="Habilitations effectives">
        <h2>Mes périmètres autorisés</h2>
        <p v-if="!visibleGrants.length" class="hint">Aucune habilitation Multisport effective.</p>
        <div v-else class="access-home-grid">
          <article v-for="grant in visibleGrants" :key="grant.id" class="access-home-grant">
            <div class="account-state"><h3>{{ roleLabels[grant.roleCode] }}</h3><span class="state" :class="grantStatus(grant).style">{{ grantStatus(grant).label }}</span></div>
            <p class="scope-label">{{ grant.scopeLabel }}</p>
            <p v-if="grant.scope.type === 'club'" class="hint">Toutes les disciplines actives du club ({{ grant.activeDisciplineIds.length }}).</p>
            <p v-if="grant.expiresAt" class="hint">Valable jusqu’au {{ displayDate(grant.expiresAt) }}.</p>
          </article>
        </div>
      </section>
      <p class="hint access-home-note">Les espaces sportifs Multisport seront accessibles selon leur mise en service. Vous retrouvez vos éventuels droits historiques dans le portail NAP.</p>
    </template>
  </main>
</template>

<style src="./demo.css"></style>
<style scoped>
.access-home-nav{display:flex;flex-wrap:wrap;gap:.5rem}
.access-home{display:grid;gap:1rem}
.access-home .intro{padding-bottom:.3rem}
.access-home-message,.access-home-panel{padding:1rem;display:grid;gap:.8rem;min-width:0}
.access-home-message>.feedback{margin:0}
.access-home-message button{justify-self:start}
.account-state{display:flex;align-items:flex-start;justify-content:space-between;gap:.5rem;flex-wrap:wrap}
.access-home-panel h2{font-size:1.05rem}
.access-home-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(240px,100%),1fr));gap:.75rem}
.access-home-grant{border:1px solid #d6e0e6;border-radius:.55rem;padding:.85rem;display:grid;gap:.45rem;min-width:0}
.access-home-grant h3{font-size:.98rem;overflow-wrap:anywhere;min-width:0}
.scope-label{font-weight:650;overflow-wrap:anywhere}
.access-home-note{padding:0 .2rem}
</style>
