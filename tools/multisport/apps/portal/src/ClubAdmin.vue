<script setup lang="ts">
import { computed, onUnmounted, ref, watch } from 'vue';
import { ClubAdminDetail, ClubAdminFields, ClubAdminReceipt, type ClubAdminDetail as Detail, type ClubAdminDiscipline, type ClubAdminMutation } from '@livepalmes/contracts';

const props = defineProps<{
  clubId: string;
  clubSpace?: boolean;
  request: (path: string, signal?: AbortSignal) => Promise<unknown>;
  mutate?: ((path: string, body: ClubAdminMutation) => Promise<unknown>) | undefined;
}>();
const emit = defineEmits<{ close: []; changed: [] }>();
const textFields = [
  { key:'city', label:'Ville', max:120, inputmode:'text' },
  { key:'streetAddress', label:'Adresse', max:255, inputmode:'text' },
  { key:'postalCode', label:'Code postal', max:20, inputmode:'text' },
  { key:'generalEmail', label:'Courriel général', max:254, inputmode:'email' },
  { key:'phone', label:'Téléphone', max:50, inputmode:'tel' },
  { key:'website', label:'Site Internet', max:512, inputmode:'url' },
] as const;
const visibilityFields = [
  { key:'publicAddress', label:'Adresse' }, { key:'publicPostalCode', label:'Code postal' },
  { key:'publicEmail', label:'Courriel général' }, { key:'publicPhone', label:'Téléphone' }, { key:'publicWebsite', label:'Site Internet' },
] as const;
type TextField = typeof textFields[number]['key'];
type VisibilityField = typeof visibilityFields[number]['key'];
const blankText = (): Record<TextField,string> => ({city:'',streetAddress:'',postalCode:'',generalEmail:'',phone:'',website:''});
const blankVisibility = (): Record<VisibilityField,boolean> => ({publicAddress:false,publicPostalCode:false,publicEmail:false,publicPhone:false,publicWebsite:false});
const statusLabels = {active:'Active',inactive:'Inactive',dormant:'En sommeil'};
const practiceLabels = {yes:'Déclarée',no:'Non déclarée',unknown:'Non renseignée'};
const lifecycleLabels = {preparation:'En préparation',pilote:'Pilote',ouverte:'Ouverte',suspendue:'Suspendue'};
const detail = ref<Detail|null>(null);
const text = ref(blankText());
const visibility = ref(blankVisibility());
const busy = ref(false);
const detailFresh = ref(false);
const saving = ref(false);
const feedback = ref('');
const error = ref('');
const blockers = ref<{competitionId:string;name:string}[]>([]);
const pendingDiscipline = ref<{code:string;name:string;target:'active'|'dormant'}|null>(null);
let pendingOperation: {fingerprint:string;operationId:string}|null = null;
let controller: AbortController|null = null;
let sequence = 0;
const path = () => '/api/multisport/admin/' + (props.clubSpace?'club-space/':'clubs/') + encodeURIComponent(props.clubId);
const canWrite = computed(() => Boolean(props.mutate && detail.value?.coordinatesEditable && detailFresh.value && !busy.value && !saving.value));
function currentText(record: Detail, field: TextField) { return field === 'city' ? record.city : record.contacts[field]; }
function patch() {
  const fields: Record<string,string|boolean|null> = {};
  const record = detail.value;
  if (!record) return fields;
  for (const {key} of textFields) {
    if (text.value[key] === (currentText(record,key) ?? '')) continue;
    const value = text.value[key].trim() || null;
    if (value !== currentText(record,key)) fields[key] = value;
  }
  for (const {key} of visibilityFields) if (visibility.value[key] !== record.visibility[key]) fields[key] = visibility.value[key];
  return fields;
}
const contactsChanged = computed(() => Object.keys(patch()).length > 0);
function display(record: Detail) {
  detail.value = record;
  text.value = Object.fromEntries(textFields.map(({key}) => [key,currentText(record,key) ?? ''])) as Record<TextField,string>;
  visibility.value = {...record.visibility};
}
function showError(reason: unknown) {
  error.value = reason instanceof Error ? reason.message : 'La modification n’a pas pu être confirmée.';
  blockers.value = [];
  if (typeof reason === 'object' && reason !== null && 'blockers' in reason && Array.isArray(reason.blockers)) {
    blockers.value = reason.blockers.filter(item => item && typeof item.competitionId === 'string' && typeof item.name === 'string').slice(0,20);
  }
}
async function load(reset = true) {
  controller?.abort();
  const current = new AbortController(); controller = current;
  const stamp = ++sequence;
  busy.value = true; detailFresh.value = false;
  if (reset) {
    detail.value = null; feedback.value = ''; pendingDiscipline.value = null;
    pendingOperation = null; error.value = ''; blockers.value = [];
  }
  try {
    const record = ClubAdminDetail.parse(await props.request(path(),current.signal));
    if (record.clubId !== props.clubId) throw new Error('La fiche reçue ne correspond pas au club sélectionné.');
    if (stamp === sequence) { display(record); detailFresh.value = true; }
  } catch (reason) {
    if (stamp === sequence && !current.signal.aborted) {
      if (props.clubSpace && typeof reason === 'object' && reason !== null && 'status' in reason && reason.status === 403) detail.value = null;
      showError(reason);
    }
  } finally { if (stamp === sequence) busy.value = false; }
}
function cancelContacts() {
  if (detail.value) display(detail.value);
  error.value = ''; blockers.value = []; pendingOperation = null;
}
function operationId(fingerprint: string) {
  if (pendingOperation?.fingerprint !== fingerprint) pendingOperation = {fingerprint,operationId:crypto.randomUUID()};
  return pendingOperation.operationId;
}
async function submit(input: ClubAdminMutation) {
  if (!props.mutate || saving.value) return;
  const clubId = props.clubId;
  const stamp = sequence;
  saving.value = true; error.value = ''; feedback.value = ''; blockers.value = [];
  try {
    const result = ClubAdminReceipt.parse(await props.mutate(path(),input));
    if (result.clubId !== clubId || result.operationId !== input.operationId || result.action !== input.action) throw new Error('La confirmation du serveur est incohérente.');
    if (clubId === props.clubId && stamp === sequence) {
      pendingOperation = null; pendingDiscipline.value = null;
      feedback.value = result.changed ? 'Modifications enregistrées dans le référentiel Multisport.' : 'Opération confirmée. Aucune valeur à modifier.';
      emit('changed');
      await load(false);
    }
  } catch (reason) { if (clubId === props.clubId && stamp === sequence) {
      if (props.clubSpace && typeof reason === 'object' && reason !== null && 'status' in reason && reason.status === 403) { detail.value = null; detailFresh.value = false; }
      showError(reason);
    } }
  finally { saving.value = false; }
}
function saveContacts() {
  if (!canWrite.value || !detail.value || pendingDiscipline.value) return;
  const parsed = ClubAdminFields.safeParse(patch());
  if (!parsed.success) { error.value = 'Vérifiez les coordonnées saisies, notamment le courriel et l’adresse du site Internet.'; return; }
  const body = {action:'update' as const, expectedVersion:detail.value.version, fields:parsed.data};
  void submit({...body,operationId:operationId(JSON.stringify(body))});
}
function prepareDiscipline(discipline: ClubAdminDiscipline) {
  if (!canWrite.value || contactsChanged.value) return;
  const active = discipline.operationalStatus === 'active';
  if (active ? !discipline.deactivationAllowed : !discipline.activationAllowed) return;
  error.value = ''; feedback.value = ''; blockers.value = []; pendingOperation = null;
  pendingDiscipline.value = {code:discipline.code,name:discipline.name,target:active?'dormant':'active'};
}
function cancelDiscipline() { pendingDiscipline.value = null; pendingOperation = null; error.value = ''; blockers.value = []; }
function saveDiscipline() {
  if (!canWrite.value || !detail.value || !pendingDiscipline.value) return;
  const choice = pendingDiscipline.value;
  const body = {action:'discipline' as const,expectedVersion:detail.value.version,disciplineCode:choice.code,target:choice.target};
  void submit({...body,operationId:operationId(JSON.stringify(body))});
}
watch(() => props.clubId,() => { void load(); },{immediate:true});
onUnmounted(() => { controller?.abort(); sequence++; });
</script>

<template>
  <section class="directory club-admin" aria-label="Fiche d'administration du club">
    <div class="club-editor-heading">
      <div>
        <p class="hint">Référentiel Multisport · TEST</p>
        <h2>{{ detail?.officialName || 'Fiche du club' }}</h2>
      </div>
      <button class="secondary" type="button" :disabled="saving" @click="emit('close')">{{ props.clubSpace ? '← Retour à mes clubs' : '← Retour à l’annuaire' }}</button>
    </div>
    <p v-if="busy && !detail" class="empty" role="status">Chargement du club…</p>
    <p v-if="error" class="feedback blocked" role="alert">{{ error }}</p>
    <ul v-if="blockers.length" class="blocking-list" aria-label="Compétitions bloquantes"><li v-for="(item,index) in blockers" :key="item.competitionId + '-' + index">{{ item.name }}</li></ul>
    <p v-if="feedback" class="feedback" role="status">{{ feedback }}</p>
    <div v-if="!busy && !detail" class="club-editor-heading"><button class="secondary" type="button" @click="load()">Réessayer</button></div>
    <template v-if="detail">
      <div class="club-editor-body">
        <section class="club-editor-card" aria-label="Identité fédérale protégée">
          <h3>Identité fédérale</h3>
          <dl class="identity-fields">
            <div><dt>Nom officiel</dt><dd>{{ detail.officialName || 'Non renseigné' }}</dd></div>
            <div><dt>Sigle</dt><dd>{{ detail.shortName || 'Non renseigné' }}</dd></div>
            <div><dt>Numéro fédéral</dt><dd>{{ detail.federalNumber || 'Non renseigné' }}</dd></div>
            <div><dt>Pays</dt><dd>{{ detail.countryCode || 'Non renseigné' }}</dd></div>
          </dl>
          <p class="hint">Les informations d’identité fédérale suivent le circuit de correction nationale.</p>
          <p v-if="detail.napReferenced" class="hint">Club historique NAP. Les modifications de cette fiche commune restent distinctes du portail NAP actuel.</p>
        </section>
        <form class="club-editor-card" aria-label="Coordonnées du club" @submit.prevent="saveContacts">
          <h3>Coordonnées communes</h3>
          <p v-if="detail.coordinatesReason" class="hint">{{ detail.coordinatesReason }}</p>
          <p v-else-if="!mutate" class="hint">Consultation uniquement dans cet espace.</p>
          <fieldset :disabled="!canWrite || Boolean(pendingDiscipline)" class="editor-fieldset">
            <div class="contacts-grid">
              <div v-for="field in textFields" :key="field.key">
                <label :for="'club-editor-' + field.key">{{ field.label }}</label>
                <input :id="'club-editor-' + field.key" v-model="text[field.key]" :maxlength="field.max" :inputmode="field.inputmode" type="text">
              </div>
            </div>
            <fieldset class="visibility-fieldset">
              <legend>Coordonnées rendues publiques</legend>
              <p class="hint">Seules les coordonnées choisies sont destinées à l’annuaire public.</p>
              <div class="visibility-grid"><label v-for="field in visibilityFields" :key="field.key"><input v-model="visibility[field.key]" type="checkbox">{{ field.label }}</label></div>
            </fieldset>
            <div class="club-editor-actions">
              <button class="primary" type="submit" :disabled="!contactsChanged || saving">{{ saving ? 'Enregistrement…' : 'Enregistrer les coordonnées' }}</button>
              <button class="secondary" type="button" :disabled="!contactsChanged || saving" @click="cancelContacts">Annuler les modifications</button>
            </div>
          </fieldset>
        </form>
        <section class="club-editor-card" aria-label="Disciplines du club">
          <h3>Disciplines du club</h3>
          <p v-if="contactsChanged" class="hint">Enregistrez ou annulez les coordonnées avant de modifier une discipline.</p>
          <div class="club-discipline-grid">
            <article v-for="discipline in detail.disciplines" :key="discipline.code" class="discipline-card" :class="discipline.code.toLowerCase()">
              <div class="discipline-top"><strong>{{ discipline.code }}</strong><span class="state" :class="discipline.operationalStatus">{{ statusLabels[discipline.operationalStatus] }}</span></div>
              <p>{{ discipline.name }}</p>
              <p class="practice">Module · {{ lifecycleLabels[discipline.status] }}<br>Pratique fédérale · {{ practiceLabels[discipline.federalPractice] }}</p>
              <p v-if="discipline.operationalStatus === 'active' ? !discipline.deactivationAllowed : !discipline.activationAllowed" class="hint">{{ discipline.operationalStatus === 'active' ? discipline.deactivationReason : discipline.activationReason }}</p>
              <button class="secondary" type="button" :disabled="!canWrite || contactsChanged || Boolean(pendingDiscipline) || (discipline.operationalStatus === 'active' ? !discipline.deactivationAllowed : !discipline.activationAllowed)" @click="prepareDiscipline(discipline)">
                {{ discipline.operationalStatus === 'active' ? 'Mettre en sommeil' : 'Activer' }}
              </button>
            </article>
          </div>
          <div v-if="pendingDiscipline" class="discipline-confirm" aria-label="Confirmation du changement de discipline">
            <strong>{{ pendingDiscipline.target === 'active' ? 'Activer' : 'Mettre en sommeil' }} {{ pendingDiscipline.name }} ?</strong>
            <p class="hint">{{ pendingDiscipline.target === 'active' ? 'Le rattachement sera actif dans le référentiel Multisport.' : 'Le serveur vérifie les engagements à venir et en cours avant de confirmer.' }}</p>
            <div class="club-editor-actions"><button class="primary" type="button" :disabled="saving" @click="saveDiscipline">Confirmer</button><button class="secondary" type="button" :disabled="saving" @click="cancelDiscipline">Annuler</button></div>
          </div>
        </section>
        <div v-if="error" class="club-editor-actions"><button class="secondary" type="button" :disabled="saving" @click="load()">Actualiser la fiche</button></div>
      </div>
    </template>
  </section>
</template>

<style scoped>
.club-admin h2 { font-size:clamp(1.05rem,3vw,1.35rem); overflow-wrap:anywhere; }
.club-admin h3 { font-size:1.04rem; }
.club-editor-heading { padding:1rem; display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:.75rem; }
.club-editor-body { display:grid; gap:.85rem; padding:0 1rem 1rem; }
.club-editor-card { padding:.9rem; border:1px solid #d6e0e6; border-radius:.55rem; display:grid; min-width:0; gap:.85rem; }
.identity-fields { display:grid; gap:.65rem; margin:0; grid-template-columns:repeat(auto-fit,minmax(min(150px,100%),1fr)); }
.identity-fields dt { font-size:.8rem; color:#526d7d; }
.identity-fields dd { margin:0; font-weight:650; overflow-wrap:anywhere; }
.editor-fieldset,.visibility-fieldset { display:grid; min-width:0; gap:.85rem; border:0; padding:0; margin:0; }
.contacts-grid { display:grid; grid-template-columns:repeat(auto-fit,minmax(min(220px,100%),1fr)); gap:.8rem; }
.visibility-fieldset legend { font-weight:700; font-size:.9rem; padding:0; margin-bottom:.35rem; }
.visibility-grid { display:flex; flex-wrap:wrap; gap:.3rem 1.15rem; }
.visibility-grid label { display:flex; align-items:center; gap:.6rem; min-height:44px; margin:0; }
.visibility-grid input { width:20px; min-height:20px; height:20px; accent-color:#145579; }
.club-editor-actions { display:flex; flex-wrap:wrap; gap:.5rem; }
.club-discipline-grid { display:grid; grid-template-columns:repeat(auto-fit,minmax(min(205px,100%),1fr)); gap:.65rem; }
.club-discipline-grid p { overflow-wrap:anywhere; }
.discipline-confirm { border:1px solid #c9dfe9; background:#e7f2f8; padding:.75rem; border-radius:.4rem; display:grid; gap:.5rem; }
.blocking-list { margin:.25rem 1rem .75rem; padding-left:1.5rem; font-size:.85rem; }
@media (max-width:500px) { .club-editor-heading{padding:.75rem}.club-editor-body{padding:0 .7rem .75rem}.club-editor-card{padding:.7rem}.club-editor-actions button{width:100%} }
</style>
