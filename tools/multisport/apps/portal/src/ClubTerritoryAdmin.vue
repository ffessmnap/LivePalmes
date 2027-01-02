<script setup lang="ts">
import { computed, onUnmounted, ref } from 'vue';
import { ClubTerritoryDetail, ClubTerritoryCorrection, ClubTerritoryReceipt, WorkflowClubSearch, type ClubTerritoryDetail as Detail, type WorkflowClub } from '@livepalmes/contracts';

const props = defineProps<{
  request: (path: string, signal?: AbortSignal) => Promise<unknown>;
  mutate: (path: string, command: unknown) => Promise<unknown>;
}>();
const search = ref('');
const matches = ref<WorkflowClub[]>([]);
const selected = ref<WorkflowClub|null>(null);
const detail = ref<Detail|null>(null);
const territoryId = ref('');
const reason = ref('');
const evidenceRef = ref('');
const searching = ref(false);
const searched = ref(false);
const loading = ref(false);
const saving = ref(false);
const error = ref('');
const feedback = ref('');
let lookupController: AbortController|null = null;
let detailController: AbortController|null = null;
let pending: {fingerprint:string;operationId:string}|null = null;

const endpoint = () => '/api/multisport/admin/club-territories/' + encodeURIComponent(selected.value?.id ?? '');
const changed = computed(() => Boolean(detail.value && territoryId.value !== (detail.value.territory?.id ?? '')));
const canSave = computed(() => Boolean(detail.value?.editable && changed.value && reason.value.trim() && evidenceRef.value.trim() && !loading.value && !saving.value && (territoryId.value || detail.value?.canClear)));
function displayError(cause:unknown) {
  error.value = cause instanceof Error ? cause.message : 'Le référentiel territorial est indisponible.';
}
async function findClub() {
  const value = search.value.trim();
  if (!value || searching.value || saving.value) return;
  lookupController?.abort();
  detailController?.abort();
  const controller = new AbortController();
  lookupController = controller;
  searching.value = true; searched.value = false; loading.value = false; error.value = ''; feedback.value = '';
  selected.value = null; detail.value = null; matches.value = []; pending = null;
  try {
    const query = new URLSearchParams({search:value});
    searched.value = true;
    matches.value = WorkflowClubSearch.parse(await props.request('/api/multisport/admin/workflows/clubs?'+query.toString(),controller.signal)).clubs;
  } catch(cause) {
    if (!controller.signal.aborted) displayError(cause);
  } finally {
    if (!controller.signal.aborted) searching.value = false;
  }
}
async function loadClub(club:WorkflowClub, retainFeedback=false) {
  detailController?.abort();
  const controller = new AbortController();
  detailController = controller;
  selected.value = club; detail.value = null; loading.value = true; error.value = '';
  if (!retainFeedback) feedback.value = '';
  pending = null;
  try {
    const record = ClubTerritoryDetail.parse(await props.request(endpoint(),controller.signal));
    if (controller.signal.aborted) return;
    if (record.clubId !== club.id) throw new Error('Fiche territoriale incohérente.');
    detail.value = record;
    territoryId.value = record.territory?.id ?? '';
    reason.value = ''; evidenceRef.value = '';
  } catch(cause) {
    if (!controller.signal.aborted) displayError(cause);
  } finally {
    if (!controller.signal.aborted) loading.value = false;
  }
}
async function submit() {
  const club=selected.value;const record=detail.value;
  if (!club || !record || !canSave.value) return;
  error.value = ''; feedback.value = '';
  const values={expectedVersion:record.version,territoryId:territoryId.value || null,reason:reason.value.trim(),evidenceRef:evidenceRef.value.trim()};
  const fingerprint=JSON.stringify([club.id,values]);
  if (!pending || pending.fingerprint !== fingerprint) pending={fingerprint,operationId:crypto.randomUUID()};
  const command=ClubTerritoryCorrection.safeParse({operationId:pending.operationId,...values});
  if (!command.success) {error.value='Vérifiez la région, le motif et la référence de la preuve.';return;}
  saving.value=true;
  try {
    const receipt=ClubTerritoryReceipt.parse(await props.mutate(endpoint(),command.data));
    if (receipt.clubId !== club.id || receipt.operationId !== command.data.operationId) throw new Error('Reçu territorial incohérent.');
    pending=null;feedback.value='Rattachement territorial enregistré.';
    await loadClub(club,true);
  } catch(cause) {
    displayError(cause);
  } finally {
    saving.value=false;
  }
}
onUnmounted(()=>{lookupController?.abort();detailController?.abort();});
</script>

<template>
  <section class="territory-admin" aria-label="Territoires des clubs">
    <div class="directory territory-panel">
      <h2>Territoires des clubs</h2>
      <form class="territory-search" @submit.prevent="findClub">
        <div><label for="territory-club-search">Rechercher un club</label><input id="territory-club-search" v-model="search" maxlength="200" type="search" placeholder="Nom, sigle ou numéro fédéral"></div>
        <button class="secondary" :disabled="searching||saving||!search.trim()">Rechercher</button>
      </form>
      <ul v-if="matches.length" class="territory-results">
        <li v-for="club in matches" :key="club.id">
          <div><strong>{{ club.name }}</strong><p class="hint">{{ [club.shortName,club.city,club.federalNumber].filter(Boolean).join(' · ') }}</p></div>
          <button type="button" class="secondary" :disabled="saving||selected?.id===club.id" @click="loadClub(club)">{{ selected?.id===club.id?'Sélectionné':'Choisir' }}</button>
        </li>
      </ul>
      <p v-else-if="searching" class="hint" role="status">Recherche en cours…</p>
      <p v-else-if="searched&&!error" class="hint">Aucun club ne correspond à cette recherche.</p>
    </div>
    <p v-if="error" class="feedback blocked" role="alert">{{ error }}</p>
    <p v-if="feedback" class="feedback" role="status">{{ feedback }}</p>
    <p v-if="loading" class="empty" role="status">Chargement du rattachement…</p>
    <form v-else-if="selected && detail" class="directory territory-panel" @submit.prevent="submit">
      <h3>{{ selected.name }}</h3>
      <p>Région utilisée pour les demandes <strong>{{ detail.effectiveRegion?.name ?? 'À qualifier' }}</strong></p>
      <p v-if="detail.legacyFallback" class="hint">Référence géographique NAP : {{ detail.legacyFallback.name }}</p>
      <p v-if="!detail.territory && detail.legacyFallback" class="hint">Cette référence est actuellement utilisée en attendant la confirmation du rattachement commun.</p>
      <div>
        <label for="territory-region">Région du référentiel</label>
        <select id="territory-region" v-model="territoryId" :disabled="saving||!detail.editable">
          <option value="" :disabled="!detail.canClear">Aucune région enregistrée</option>
          <option v-for="region in detail.regions" :key="region.id" :value="region.id">{{ region.name }}</option>
        </select>
      </div>
      <template v-if="detail.editable">
        <div><label for="territory-reason">Motif de la correction</label><textarea id="territory-reason" v-model="reason" maxlength="600" rows="2" required></textarea></div>
        <div><label for="territory-proof">Référence de la preuve</label><input id="territory-proof" v-model="evidenceRef" maxlength="255" placeholder="Référence fédérale ou décision validée" required></div>
        <button class="primary" :disabled="!canSave">Enregistrer le rattachement</button>
      </template>
    </form>
  </section>
</template>

<style scoped>
.territory-admin{display:grid;gap:1rem}
.territory-panel{padding:1rem;display:grid;gap:.8rem}
.territory-panel h2,.territory-panel h3{margin:0}
.territory-search{display:flex;align-items:end;gap:.6rem;flex-wrap:wrap}
.territory-search>div{flex:1;min-width:200px}
.territory-results{list-style:none;padding:0;margin:0;display:grid;gap:.5rem;max-height:20rem;overflow:auto}
.territory-results li{border:1px solid #d6e0e6;border-radius:.35rem;padding:.6rem;display:flex;align-items:center;justify-content:space-between;gap:.6rem}
.territory-panel button{justify-self:start}
.territory-panel textarea{width:100%;font:inherit;border:1px solid #aebfcd;border-radius:.35rem;padding:.55rem;resize:vertical}
@media(max-width:500px){.territory-panel button{justify-self:stretch;width:100%}.territory-results li{align-items:flex-start;flex-direction:column}}
</style>
