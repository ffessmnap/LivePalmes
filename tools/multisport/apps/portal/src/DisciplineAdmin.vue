<script setup lang="ts">
import { ref } from 'vue';
import { DisciplineAdminCommand, DisciplineAdminResult, type DirectoryCatalog, type DisciplineIdentity } from '@livepalmes/contracts';

type CatalogDiscipline = DirectoryCatalog['disciplines'][number];
const props = defineProps<{
  disciplines: readonly CatalogDiscipline[];
  submit?: ((command: DisciplineAdminCommand) => Promise<unknown>) | undefined;
}>();
const emit = defineEmits<{ saved: [result: DisciplineAdminResult] }>();
const lifecycleLabels = { preparation: 'En préparation', pilote: 'Pilote', ouverte: 'Ouverte', suspendue: 'Suspendue' };
const number = (value: number) => value.toLocaleString('fr-FR');

const editing = ref<CatalogDiscipline | null>(null);
const code = ref('');
const name = ref('');
const status = ref<DisciplineIdentity['status']>('preparation');
const draft = ref<DisciplineAdminCommand | null>(null);
const busy = ref(false);
const error = ref('');
const success = ref('');

function clearForm() {
  editing.value = null;
  code.value = '';
  name.value = '';
  status.value = 'preparation';
  error.value = '';
}
function startNew() { clearForm(); success.value = ''; }
function edit(discipline: CatalogDiscipline) {
  editing.value = { ...discipline };
  code.value = discipline.code;
  name.value = discipline.name;
  status.value = discipline.status;
  success.value = '';
  error.value = '';
}
function prepareDraft() {
  error.value = ''; success.value = '';
  if (draft.value || busy.value) return;
  const normalizedCode = code.value.trim().toUpperCase();
  if (!editing.value && props.disciplines.some(discipline => discipline.code === normalizedCode)) {
    error.value = 'Ce code de discipline est déjà utilisé.'; return;
  }
  if (editing.value && editing.value.name === name.value.trim() && editing.value.status === status.value) {
    error.value = 'Aucune modification à préparer.'; return;
  }
  const input = {
    operationId: crypto.randomUUID(), code: normalizedCode, name: name.value.trim(), status: status.value,
  };
  const parsed = DisciplineAdminCommand.safeParse(editing.value
    ? { ...input, action: 'update', expectedVersion: editing.value.version }
    : { ...input, action: 'create' });
  if (!parsed.success) { error.value = 'Renseignez un code de discipline valide et un nom.'; return; }
  draft.value = parsed.data;
}
function changeDraft() { draft.value = null; error.value = ''; }
function cancelDraft() { draft.value = null; clearForm(); }
async function save() {
  const command = draft.value;
  if (!command || !props.submit || busy.value) return;
  busy.value = true; error.value = '';
  try {
    const response = DisciplineAdminResult.parse(await props.submit(command));
    if (response.operationId !== command.operationId || response.discipline.code !== command.code
      || response.discipline.name !== command.name || response.discipline.status !== command.status) {
      throw new Error('La confirmation reçue ne correspond pas au brouillon.');
    }
    draft.value = null;
    clearForm();
    success.value = response.changed ? `${response.discipline.name} a été enregistrée.` : 'Aucune modification nécessaire.';
    emit('saved', response);
  } catch (reason) {
    // Keep the command (including its operation id) for a safe retry even when
    // the browser did not receive confirmation of a committed transaction.
    error.value = reason instanceof Error ? reason.message : 'La modification n’a pas pu être confirmée.';
  } finally { busy.value = false; }
}
</script>

<template>
  <section class="management" aria-label="Gestion des disciplines">
    <div class="management-main">
      <div class="directory">
        <div class="management-title"><h2>Disciplines du référentiel</h2><button class="primary" type="button" :disabled="draft !== null || busy" @click="startNew">Nouvelle discipline</button></div>
        <article v-for="discipline in disciplines" :key="discipline.code" class="catalog-row">
          <div class="catalog-identity"><h3>{{ discipline.name }}</h3><p>{{ discipline.code }} · {{ lifecycleLabels[discipline.status] }}</p></div>
          <div class="catalog-numbers"><span><strong>{{ number(discipline.active) }}</strong> actifs</span><span><strong>{{ number(discipline.dormant) }}</strong> en sommeil</span><span><strong>{{ number(discipline.inactive) }}</strong> inactifs</span></div>
          <button class="secondary" type="button" :disabled="draft !== null || busy" :aria-label="'Préparer la modification de '+discipline.code" @click="edit(discipline)">Modifier</button>
        </article>
      </div>
      <form class="directory discipline-form" @submit.prevent="prepareDraft">
        <h2>{{ editing ? 'Modifier '+editing.code : 'Proposer une discipline' }}</h2>
        <p class="hint">Préparez la modification, puis vérifiez les informations avant validation.</p>
        <div><label for="discipline-admin-code">Code</label><input id="discipline-admin-code" v-model="code" maxlength="32" :disabled="!!editing || !!draft || busy" placeholder="Ex. HOCKEY" required></div>
        <div><label for="discipline-admin-name">Nom de la discipline</label><input id="discipline-admin-name" v-model="name" maxlength="120" :disabled="!!draft || busy" placeholder="Ex. Hockey subaquatique" required></div>
        <div><label for="discipline-admin-status">État du module</label><select id="discipline-admin-status" v-model="status" :disabled="!!draft || busy"><option v-for="(label,key) in lifecycleLabels" :key="key" :value="key">{{ label }}</option></select><p class="hint module-hint">Cet état concerne le module Multisport. L’administration des clubs se fait séparément.</p></div>
        <button v-if="!draft" type="submit" class="primary" :disabled="busy">Préparer le brouillon</button>
        <section v-if="draft" class="draft-preview" aria-label="Brouillon de discipline">
          <h3>{{ draft.action === 'create' ? 'Création' : 'Modification' }} à confirmer</h3>
          <p v-if="editing" class="hint">Actuellement · {{ editing.name }} · {{ lifecycleLabels[editing.status] }}</p>
          <dl><dt>Code</dt><dd>{{ draft.code }}</dd><dt>Nom</dt><dd>{{ draft.name }}</dd><dt>État</dt><dd>{{ lifecycleLabels[draft.status] }}</dd></dl>
          <p v-if="!submit" class="hint">L'enregistrement est indisponible en consultation locale.</p>
          <div class="draft-actions">
            <button v-if="submit" type="button" class="primary" :disabled="busy" @click="save">{{ busy ? 'Enregistrement…' : 'Enregistrer la discipline' }}</button>
            <button type="button" class="secondary" :disabled="busy" @click="changeDraft">Modifier le brouillon</button>
            <button type="button" class="text-button" :disabled="busy" @click="cancelDraft">Annuler</button>
          </div>
        </section>
        <p v-if="error" class="feedback blocked" role="alert">{{ error }}</p>
        <p v-if="success" class="feedback" role="status">{{ success }}</p>
      </form>
    </div>
  </section>
</template>

<style scoped>
.management-main { display:grid; gap:1rem; }
.management-title { display:flex; align-items:center; justify-content:space-between; gap:.6rem; flex-wrap:wrap; padding:1rem; }
.catalog-row { padding:1rem; border-top:1px solid #e3eaee; display:grid; gap:.6rem; }
.catalog-identity { min-width:0; overflow-wrap:anywhere; }
.catalog-row h3 { font-size:1rem; }
.catalog-row p,.catalog-numbers { font-size:.86rem; color:#526d7d; }
.catalog-numbers { display:flex; gap:.9rem; flex-wrap:wrap; }
.catalog-numbers strong { color:#16344a; }
.discipline-form { padding:1rem; display:grid; gap:.85rem; align-self:start; }
.module-hint { margin-top:.4rem; }
.draft-preview { padding:.85rem; border:1px solid #c9dfe9; background:#f3f8fa; border-radius:.5rem; display:grid; gap:.75rem; min-width:0; }
.draft-preview h3 { font-size:.95rem; }
.draft-preview dl { margin:0; display:grid; grid-template-columns:max-content minmax(0,1fr); gap:.35rem .7rem; font-size:.88rem; }
.draft-preview dt { color:#526d7d; }
.draft-preview dd { margin:0; font-weight:650; overflow-wrap:anywhere; }
.draft-actions { display:flex; gap:.45rem; flex-wrap:wrap; }
.draft-actions button { flex:1 1 auto; }
@media (min-width:760px) {
  .management-main { grid-template-columns:minmax(0,1.4fr) minmax(0,1fr); }
  .catalog-row { grid-template-columns:minmax(0,1.3fr) minmax(0,1fr) auto; align-items:center; }
}
</style>
