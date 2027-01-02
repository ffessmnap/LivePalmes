<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref } from 'vue';
import { AccessAdminMutation, AccessAdminOptions, AccessAdminReceipt, AccessDirectoryAccount, AccessDirectoryPage, DirectoryPage, type AccessScope, type AccessGrant } from '@livepalmes/contracts';
import { accountStatusLabel, displayDate, firebaseStatusLabel, grantStatus, legacyLabel, roleLabels, sameScope } from './access-presentation';

type Account = AccessDirectoryAccount;
type AccountPage = AccessDirectoryPage;
type Options = AccessAdminOptions;
type ClubPage = DirectoryPage;
const props = defineProps<{
  request: (path: string, signal?: AbortSignal) => Promise<unknown>;
  mutate?: ((path: string, command: AccessAdminMutation) => Promise<unknown>) | undefined;
}>();
const emit = defineEmits<{ saved: [receipt: AccessAdminReceipt] }>();
const base = '/api/multisport/admin/access';
const accountPath = (uid: string) => base + '/accounts/' + encodeURIComponent(uid);
const search = ref('');
const appliedSearch = ref('');
const page = ref<AccountPage>({accounts:[],nextCursor:null});
const cursors = ref<(string | null)[]>([null]);
const listBusy = ref(false);
const listError = ref('');
const selectedUid = ref<string | null>(null);
const detail = ref<Account | null>(null);
const detailBusy = ref(false);
const detailError = ref('');
const detailFresh = ref(false);
const feedback = ref('');
const mutationError = ref('');
const saving = ref(false);
const attempted = ref(false);
const conflict = ref(false);
const options = ref<Options | null>(null);
const optionsBusy = ref(false);
const optionsError = ref('');
const formOpen = ref(false);
const listHeading = ref<HTMLElement | null>(null);
const detailHeading = ref<HTMLElement | null>(null);
const formHeading = ref<HTMLElement | null>(null);
const draftHeading = ref<HTMLElement | null>(null);
const roleCode = ref<AccessGrant['roleCode'] | ''>('');
const disciplineId = ref('');
const territoryId = ref('');
const selectedClub = ref<ClubPage['clubs'][number] | null>(null);
const clubSearch = ref('');
const clubAppliedSearch = ref('');
const clubPage = ref<ClubPage>({clubs:[],nextCursor:null});
const clubCursors = ref<(string | null)[]>([null]);
const clubBusy = ref(false);
const clubError = ref('');
const clubSearched = ref(false);
const expiration = ref('');
const reason = ref('');
const revokeReason = ref('');
const formError = ref('');
type Draft = { command: AccessAdminMutation; roleLabel: string; scopeLabel: string; expiresAt: string | null; renew: boolean };
const draft = ref<Draft | null>(null);
let listController: AbortController | null = null;
let detailController: AbortController | null = null;
let optionsController: AbortController | null = null;
let clubController: AbortController | null = null;
let listSequence = 0;
let detailSequence = 0;
let optionsSequence = 0;
let clubSequence = 0;
let disposed = false;
const selectedRole = computed(() => options.value?.roles.find(role => role.code === roleCode.value));
const canRevoke = computed(() => Boolean(props.mutate && detail.value && detailFresh.value && !detailError.value && !saving.value && !detailBusy.value));
const canGrant = computed(() => canRevoke.value && detail.value?.firebaseStatus === 'active' && detail.value.msStatus !== 'suspended');
const canConfirm = computed(() => draft.value?.command.action === 'revoke' ? canRevoke.value : canGrant.value);
const scope = computed<AccessScope | null>(() => {
  const type = selectedRole.value?.scopeType;
  if (type === 'general') return {type};
  if (type === 'national' && disciplineId.value) return {type,disciplineId:disciplineId.value};
  if (type === 'regional' && disciplineId.value && territoryId.value) return {type,disciplineId:disciplineId.value,territoryId:territoryId.value};
  if (type === 'club' && selectedClub.value) return {type,clubId:selectedClub.value.clubId};
  return null;
});
const matched = computed(() => {
  const selectedScope = scope.value;
  return selectedScope ? detail.value?.grants.find(grant => grant.roleCode === roleCode.value && sameScope(grant.scope,selectedScope)) ?? null : null;
});
const scopeLabel = computed(() => {
  const type = selectedRole.value?.scopeType;
  const discipline = options.value?.disciplines.find(value => value.id === disciplineId.value);
  const territory = options.value?.territories.find(value => value.id === territoryId.value);
  if (type === 'general') return roleCode.value === 'reference-validator' ? 'Référentiel commun' : 'Ensemble LivePalmes Multisport';
  if (type === 'national') return discipline ? `${discipline.name} (${discipline.code})` : '';
  if (type === 'regional') return discipline && territory ? `${discipline.code} · ${territory.name}` : '';
  return selectedClub.value ? selectedClub.value.officialName ?? selectedClub.value.shortName ?? 'Club '+selectedClub.value.clubId : '';
});
const writeUnavailable = computed(() => {
  if (!props.mutate) return 'Les habilitations sont en consultation dans cet espace.';
  if (!detailFresh.value || detailError.value) return 'Actualisez la fiche avant toute modification.';
  if (detail.value?.msStatus === 'suspended') return 'Le compte Multisport est suspendu. Vous pouvez retirer ses habilitations existantes. Pour en attribuer, le compte doit être réactivé.';
  if (detail.value?.firebaseStatus !== 'active') return 'Vous pouvez retirer les habilitations existantes. Pour en attribuer, le compte Firebase doit être actif.';
  return '';
});
function errorMessage(reason: unknown, fallback: string) { return reason instanceof Error ? reason.message : fallback; }
function isConflict(reason: unknown) { return typeof reason === 'object' && reason !== null && 'status' in reason && reason.status === 409; }
function accountName(account: {uid:string;displayName:string|null;email:string|null}) { return account.displayName || account.email || account.uid; }

async function focusSection(heading: {value: HTMLElement | null}) {
  await nextTick();
  heading.value?.focus({preventScroll:true});
  heading.value?.scrollIntoView({block:'start'});
}
async function loadAccounts(reset = false) {
  if (reset) {
    cursors.value = [null]; appliedSearch.value = search.value.trim();
  }
  listController?.abort(); listController = new AbortController();
  const active = listController, stamp = ++listSequence;
  const parameters = new URLSearchParams();
  if (appliedSearch.value) parameters.set('search',appliedSearch.value);
  const cursor = cursors.value.at(-1);
  if (cursor) parameters.set('cursor',cursor);
  listBusy.value = true; listError.value = '';
  page.value = {accounts:[],nextCursor:null};
  try {
    const result = AccessDirectoryPage.parse(await props.request(base+'/accounts'+(parameters.size?'?'+parameters.toString():''),active.signal));
    if (stamp !== listSequence) return;
    if (result.nextCursor && cursors.value.includes(result.nextCursor)) throw new Error('La pagination des comptes est incohérente. Relancez la recherche.');
    page.value = result;
  } catch (reason) {
    if (stamp === listSequence && !active.signal.aborted) listError.value = errorMessage(reason,'La liste des comptes est indisponible.');
  } finally { if (stamp === listSequence) listBusy.value = false; }
}
function clearSearch() { search.value = ''; void loadAccounts(true); }
function nextPage() { if (!listBusy.value && page.value.nextCursor) { cursors.value.push(page.value.nextCursor); void loadAccounts(); } }
function previousPage() { if (!listBusy.value && cursors.value.length > 1) { cursors.value.pop(); void loadAccounts(); } }
function resetClub() {
  clubController?.abort(); clubSequence++; selectedClub.value = null;
  clubSearch.value = ''; clubAppliedSearch.value = ''; clubPage.value = {clubs:[],nextCursor:null};
  clubCursors.value = [null]; clubError.value = ''; clubSearched.value = false; clubBusy.value = false;
}
function resetForm() {
  roleCode.value = ''; disciplineId.value = ''; territoryId.value = ''; expiration.value = ''; reason.value = ''; formError.value = '';
  resetClub();
}
function resetMutation() {
  optionsController?.abort(); optionsSequence++; optionsBusy.value = false; optionsError.value = '';
  formOpen.value = false; draft.value = null; attempted.value = false; conflict.value = false;
  mutationError.value = ''; revokeReason.value = ''; resetForm();
}
async function loadDetail(uid: string, clear = false) {
  detailController?.abort(); detailController = new AbortController();
  const active = detailController, stamp = ++detailSequence;
  detailBusy.value = true; detailFresh.value = false; detailError.value = '';
  if (clear) detail.value = null;
  try {
    const result = AccessDirectoryAccount.parse(await props.request(accountPath(uid),active.signal));
    if (result.uid !== uid) throw new Error('La fiche reçue ne correspond pas au compte sélectionné.');
    if (stamp !== detailSequence || selectedUid.value !== uid) return;
    detail.value = result; detailFresh.value = true;
    const listed = page.value.accounts.find(account => account.uid === uid);
    if (listed) { listed.msStatus = result.msStatus; listed.grantCount = result.grants.filter(grant => grant.effective).length; }
  } catch (reason) {
    if (stamp === detailSequence && !active.signal.aborted) detailError.value = errorMessage(reason,'La fiche du compte est indisponible.');
  } finally { if (stamp === detailSequence) detailBusy.value = false; }
}
function selectAccount(account: AccountPage['accounts'][number]) {
  if (saving.value) return;
  selectedUid.value = account.uid; feedback.value = ''; resetMutation();
  void loadDetail(account.uid,true); void focusSection(detailHeading);
}
function back() {
  if (saving.value) return;
  detailController?.abort(); detailSequence++;
  detail.value = null; detailBusy.value = false; detailFresh.value = false; detailError.value = ''; feedback.value = '';
  selectedUid.value = null; resetMutation(); void focusSection(listHeading);
}
function refreshDetail() {
  if (!selectedUid.value || saving.value) return;
  resetMutation(); feedback.value = '';
  void loadDetail(selectedUid.value);
}
async function loadOptions() {
  if (optionsBusy.value) return;
  optionsController?.abort(); optionsController = new AbortController();
  const active = optionsController, stamp = ++optionsSequence;
  optionsBusy.value = true; optionsError.value = '';
  try {
    const result = AccessAdminOptions.parse(await props.request(base+'/options',active.signal));
    if (stamp === optionsSequence) options.value = result;
  } catch (reason) {
    if (stamp === optionsSequence && !active.signal.aborted) { options.value = null; optionsError.value = errorMessage(reason,'Les profils et périmètres sont indisponibles.'); }
  } finally { if (stamp === optionsSequence) optionsBusy.value = false; }
}
async function openForm() {
  if (!canGrant.value || draft.value || formOpen.value) return;
  feedback.value = ''; mutationError.value = ''; resetForm(); formOpen.value = true;
  // Refresh only when the administrator intentionally starts a new attribution.
  options.value = null; void focusSection(formHeading); await loadOptions();
}
function roleChanged() { disciplineId.value = ''; territoryId.value = ''; formError.value = ''; resetClub(); }
async function searchClubs(reset = false) {
  if (reset) { clubAppliedSearch.value = clubSearch.value.trim(); clubCursors.value = [null]; }
  if (!clubAppliedSearch.value) return;
  clubController?.abort(); clubController = new AbortController();
  const active = clubController, stamp = ++clubSequence;
  const params = new URLSearchParams({search:clubAppliedSearch.value});
  const cursor = clubCursors.value.at(-1);
  if (cursor) params.set('cursor',cursor);
  clubBusy.value = true; clubError.value = ''; clubSearched.value = true; clubPage.value = {clubs:[],nextCursor:null};
  try {
    const result = DirectoryPage.parse(await props.request('/api/multisport/admin/directory?'+params.toString(),active.signal));
    if (stamp !== clubSequence) return;
    if (result.nextCursor && clubCursors.value.includes(result.nextCursor)) throw new Error('La pagination des clubs est incohérente. Relancez la recherche.');
    clubPage.value = result;
  } catch (reason) { if (stamp === clubSequence && !active.signal.aborted) clubError.value = errorMessage(reason,'La recherche de clubs est indisponible.'); }
  finally { if (stamp === clubSequence) clubBusy.value = false; }
}
function nextClubPage() { if (!clubBusy.value && clubPage.value.nextCursor) { clubCursors.value.push(clubPage.value.nextCursor); void searchClubs(); } }
function previousClubPage() { if (!clubBusy.value && clubCursors.value.length > 1) { clubCursors.value.pop(); void searchClubs(); } }
function chooseClub(club: ClubPage['clubs'][number]) { selectedClub.value = club; formError.value = ''; }
function cancelForm() { if (!saving.value) { resetMutation(); } }
function prepareGrant() {
  if (!canGrant.value || !selectedRole.value || !scope.value || draft.value) return;
  formError.value = ''; mutationError.value = '';
  let expiresAt: string | null = null;
  if (expiration.value) {
    const date = new Date(expiration.value);
    if (!Number.isFinite(date.valueOf()) || date.valueOf() <= Date.now()) { formError.value = 'Choisissez une échéance future.'; return; }
    expiresAt = date.toISOString();
  }
  const command = AccessAdminMutation.safeParse({action:'grant',operationId:crypto.randomUUID(),roleCode:selectedRole.value.code,scope:scope.value,expectedVersion:matched.value?.version ?? null,expiresAt,...(reason.value.trim()?{reason:reason.value.trim()}:{})});
  if (!command.success) { formError.value = 'Vérifiez le rôle, son périmètre et son échéance.'; return; }
  draft.value = {command:command.data,roleLabel:selectedRole.value.label,scopeLabel:scopeLabel.value,expiresAt,renew:Boolean(matched.value)};
  attempted.value = false; conflict.value = false; void focusSection(draftHeading);
}
function prepareRevoke(grant: AccessGrant) {
  if (!canRevoke.value || draft.value || grant.status !== 'active') return;
  resetMutation(); feedback.value = '';
  const command = AccessAdminMutation.safeParse({action:'revoke',operationId:crypto.randomUUID(),grantId:grant.id,expectedVersion:grant.version});
  if (!command.success) { mutationError.value = 'Le retrait de cette habilitation ne peut pas être préparé.'; return; }
  draft.value = {command:command.data,roleLabel:roleLabels[grant.roleCode],scopeLabel:grant.scopeLabel,expiresAt:grant.expiresAt,renew:false}; void focusSection(draftHeading);
}
function cancelDraft() {
  if (saving.value) return;
  // After a transport failure the server may have committed; discard only
  // after reloading the account, so the next action cannot use stale rights.
  if (attempted.value) { refreshDetail(); return; }
  const keepForm = draft.value?.command.action === 'grant';
  draft.value = null; mutationError.value = ''; conflict.value = false; revokeReason.value = '';
  if (!keepForm) resetMutation();
}
async function confirmMutation() {
  if (!canConfirm.value || !draft.value || !props.mutate || !selectedUid.value || conflict.value) return;
  const uid = selectedUid.value;
  if (!attempted.value && draft.value.command.action === 'revoke') {
    const command = AccessAdminMutation.safeParse({...draft.value.command,...(revokeReason.value.trim()?{reason:revokeReason.value.trim()}:{})});
    if (!command.success) { mutationError.value = 'Vérifiez le motif du retrait.'; return; }
    draft.value = {...draft.value,command:command.data};
  }
  const command = draft.value.command;
  attempted.value = true; saving.value = true; mutationError.value = ''; feedback.value = '';
  try {
    const receipt = AccessAdminReceipt.parse(await props.mutate(accountPath(uid),command));
    if (receipt.operationId !== command.operationId || (command.action === 'grant'
      ? receipt.grant.roleCode !== command.roleCode || !sameScope(receipt.grant.scope,command.scope) || receipt.grant.status !== 'active'
      : receipt.grant.id !== command.grantId || receipt.grant.status !== 'revoked')) throw new Error('La confirmation reçue ne correspond pas à cette habilitation.');
    if (disposed || selectedUid.value !== uid) return;
    resetMutation(); feedback.value = command.action === 'grant' ? 'Habilitation Multisport enregistrée.' : 'Habilitation Multisport retirée.';
    emit('saved',receipt);
    await loadDetail(uid);
  } catch (reason) {
    if (!disposed && selectedUid.value === uid) {
      mutationError.value = errorMessage(reason,'La modification n’a pas pu être confirmée.');
      conflict.value = isConflict(reason);
    }
  } finally { saving.value = false; }
}

onMounted(() => { void loadAccounts(true); });
onUnmounted(() => { disposed = true; listSequence++; detailSequence++; optionsSequence++; clubSequence++; listController?.abort(); detailController?.abort(); optionsController?.abort(); clubController?.abort(); });
</script>

<template>
  <section class="access-admin" aria-label="Comptes et habilitations">
    <section v-if="!selectedUid" class="directory access-directory" aria-label="Annuaire des comptes">
      <div class="access-heading"><div><h2 ref="listHeading" tabindex="-1">Comptes utilisateurs</h2><p class="hint">Comptes de connexion existants dans LivePalmes TEST.</p></div><button class="secondary" type="button" :disabled="listBusy" @click="loadAccounts()">Actualiser</button></div>
      <form class="directory-controls access-search" @submit.prevent="loadAccounts(true)">
        <div class="search-group"><label for="access-account-search">Recherche exacte</label><input id="access-account-search" v-model="search" type="search" maxlength="254" placeholder="Adresse e-mail ou identifiant du compte" autocomplete="off"></div>
        <button class="primary" type="submit" :disabled="listBusy">Rechercher</button>
        <button v-if="search || appliedSearch" class="text-button" type="button" :disabled="listBusy" @click="clearSearch">Effacer la recherche</button>
      </form>
      <p v-if="listBusy" class="empty" role="status">Chargement des comptes…</p>
      <div v-else-if="listError" class="access-panel"><p class="feedback blocked" role="alert">{{ listError }}</p><button class="secondary" type="button" @click="loadAccounts()">Réessayer</button></div>
      <template v-else>
        <p v-if="!page.accounts.length" class="empty">{{ appliedSearch ? 'Aucun compte ne correspond à cette recherche exacte.' : 'Aucun compte à afficher.' }}</p>
        <div v-for="account in page.accounts" :key="account.uid" class="account-row">
          <div class="account-identity"><h3>{{ accountName(account) }}</h3><p v-if="account.email && account.email !== accountName(account)">{{ account.email }}</p><p v-if="account.legacyGeneral" class="legacy-mark">Administrateur général historique NAP</p><p v-if="account.msStatus !== undefined">Multisport · {{ accountStatusLabel(account.msStatus) }}<span v-if="account.grantCount !== undefined"> · {{ account.grantCount }} droit{{ account.grantCount > 1 ? 's' : '' }}</span></p></div>
          <span class="state" :class="account.firebaseStatus === 'active' ? 'active' : 'inactive'">{{ firebaseStatusLabel(account.firebaseStatus) }}</span>
          <button class="secondary" type="button" :aria-label="'Voir les habilitations de '+accountName(account)" @click="selectAccount(account)">Voir les habilitations</button>
        </div>
        <nav v-if="page.accounts.length || cursors.length > 1" class="pagination" aria-label="Pagination des comptes"><button class="secondary" type="button" :disabled="cursors.length===1" @click="previousPage">← Précédent</button><span>Page {{ cursors.length }}</span><button class="secondary" type="button" :disabled="!page.nextCursor" @click="nextPage">Suivante →</button></nav>
      </template>
    </section>
    <section v-else class="directory account-detail" aria-label="Habilitations du compte sélectionné">
      <div class="access-heading"><div><h2 ref="detailHeading" tabindex="-1">{{ detail ? accountName(detail) : 'Fiche du compte' }}</h2><p class="hint">Compte et rôles Multisport · TEST</p></div><button class="secondary" type="button" :disabled="saving" @click="back">← Retour aux comptes</button></div>
      <p v-if="detailBusy && !detail" class="empty" role="status">Chargement du compte…</p>
      <div v-if="detailError" class="access-panel"><p class="feedback blocked" role="alert">{{ detailError }}</p><button class="secondary" type="button" :disabled="detailBusy || saving" @click="refreshDetail">Actualiser la fiche</button></div>
      <p v-if="feedback" class="feedback" role="status">{{ feedback }}</p>
      <template v-if="detail">
        <div class="detail-body">
          <section class="access-card" aria-label="Identité et état du compte">
            <div class="access-card-heading"><h3>Compte de connexion</h3><button v-if="!detailError" class="secondary" type="button" :disabled="saving || detailBusy || !!draft" @click="refreshDetail">Actualiser la fiche</button></div>
            <dl class="account-facts"><div><dt>Adresse e-mail</dt><dd>{{ detail.email || 'Non renseignée' }}</dd></div><div><dt>Identifiant Firebase</dt><dd>{{ detail.uid }}</dd></div><div><dt>État du compte Firebase</dt><dd>{{ firebaseStatusLabel(detail.firebaseStatus) }}</dd></div><div><dt>État Multisport</dt><dd>{{ accountStatusLabel(detail.msStatus) }}</dd></div></dl>
          </section>
          <section class="access-card legacy-card" aria-label="Droits historiques NAP">
            <h3>Droits historiques NAP</h3>
            <p class="hint">Les droits historiques restent administrés dans le portail NAP.</p>
            <p v-if="detail.legacyGeneral" class="legacy-mark">Administrateur général historique NAP</p>
            <ul v-if="detail.legacyCapabilities.length" class="legacy-list"><li v-for="capability in detail.legacyCapabilities" :key="capability">{{ legacyLabel(capability) }}</li></ul>
            <p v-else class="hint">Aucune capacité NAP historique renseignée.</p>
          </section>
          <section class="access-card" aria-label="Habilitations Multisport">
            <div class="access-card-heading"><div><h3>Habilitations Multisport</h3><p class="hint">Chaque droit est associé à son périmètre.</p></div><button v-if="props.mutate" class="primary" type="button" :disabled="!canGrant || formOpen || !!draft" @click="openForm">Ajouter une habilitation</button></div>
            <p v-if="writeUnavailable" class="hint">{{ writeUnavailable }}</p>
            <p v-if="!detail.grants.length" class="hint">Aucune habilitation Multisport enregistrée.</p>
            <article v-for="grant in detail.grants" :key="grant.id" class="grant-row">
              <div><h4>{{ roleLabels[grant.roleCode] }}</h4><p class="scope-label">{{ grant.scopeLabel }}</p><p v-if="grant.scope.type === 'club'" class="hint">Toutes les disciplines actives du club ({{ grant.activeDisciplineIds.length }}).</p><p v-if="grant.expiresAt" class="hint">Échéance · {{ displayDate(grant.expiresAt) }}</p><p v-if="grant.revokedAt" class="hint">Retirée le {{ displayDate(grant.revokedAt) }}</p></div>
              <span class="state" :class="grantStatus(grant).style">{{ grantStatus(grant).label }}</span>
              <button v-if="props.mutate && grant.status === 'active'" class="secondary" type="button" :disabled="!canRevoke || formOpen || !!draft" :aria-label="'Retirer '+roleLabels[grant.roleCode]+' · '+grant.scopeLabel" @click="prepareRevoke(grant)">Retirer</button>
            </article>
            <p v-if="detail.grants.length" class="hint">Ces habilitations sont enregistrées dans Multisport. L’accès aux espaces sportifs est activé avec leur mise en service.</p>
          </section>
          <section v-if="formOpen" class="access-card grant-form" aria-label="Ajouter une habilitation">
            <div class="access-card-heading"><h3 ref="formHeading" tabindex="-1">Attribuer une habilitation</h3><button v-if="!draft" class="secondary" type="button" :disabled="saving" @click="cancelForm">Annuler</button></div>
            <p v-if="optionsBusy" class="hint" role="status">Chargement des profils et périmètres…</p>
            <template v-if="optionsError"><p class="feedback blocked" role="alert">{{ optionsError }}</p><button class="secondary" type="button" @click="loadOptions">Réessayer</button></template>
            <template v-if="options">
              <div class="form-fields">
                <div><label for="access-role">Profil</label><select id="access-role" v-model="roleCode" :disabled="!!draft || saving" @change="roleChanged"><option value="">Sélectionner un profil</option><option v-for="role in options.roles" :key="role.code" :value="role.code">{{ role.label }}</option></select></div>
                <div v-if="selectedRole?.scopeType === 'national' || selectedRole?.scopeType === 'regional'"><label for="access-discipline">Discipline</label><select id="access-discipline" v-model="disciplineId" :disabled="!!draft || saving || !options.disciplines.length" @change="territoryId=''"><option value="">Choisir une discipline</option><option v-for="discipline in options.disciplines" :key="discipline.id" :value="discipline.id">{{ discipline.name }} ({{ discipline.code }})</option></select><p v-if="!options.disciplines.length" class="hint">Aucune discipline disponible pour le moment.</p></div>
                <div v-if="selectedRole?.scopeType === 'regional'"><label for="access-territory">Territoire</label><select id="access-territory" v-model="territoryId" :disabled="!disciplineId || !!draft || saving || !options.territories.length"><option value="">Choisir un territoire</option><option v-for="territory in options.territories" :key="territory.id" :value="territory.id">{{ territory.name }} ({{ territory.code }})</option></select><p v-if="!options.territories.length" class="hint">Les territoires régionaux ne sont pas encore disponibles dans le référentiel. Cette habilitation pourra être attribuée après leur ajout.</p></div>
                <div v-if="selectedRole?.scopeType === 'club'" class="club-picker">
                  <form class="club-search" @submit.prevent="searchClubs(true)"><div><label for="access-club-search">Rechercher le club</label><input id="access-club-search" v-model="clubSearch" maxlength="200" placeholder="Nom, sigle ou numéro fédéral" :disabled="!!draft || saving" autocomplete="off"></div><button class="secondary" type="submit" :disabled="!clubSearch.trim() || clubBusy || !!draft || saving">Rechercher le club</button></form>
                  <p v-if="selectedClub" class="selected-club" role="status">Club sélectionné · {{ selectedClub.officialName || selectedClub.shortName || 'Club '+selectedClub.clubId }}</p>
                  <p v-if="clubBusy" class="hint" role="status">Recherche de clubs…</p>
                  <p v-else-if="clubError" class="feedback blocked" role="alert">{{ clubError }}</p>
                  <p v-else-if="clubSearched && !clubPage.clubs.length" class="hint">Aucun club ne correspond à cette recherche.</p>
                  <ul v-if="!draft && clubPage.clubs.length" class="club-choices"><li v-for="club in clubPage.clubs" :key="club.clubId"><div><strong>{{ club.officialName || club.shortName || 'Club '+club.clubId }}</strong><p class="hint">{{ [club.shortName,club.federalNumber,club.city].filter(Boolean).join(' · ') }}</p></div><button class="secondary" type="button" :disabled="selectedClub?.clubId === club.clubId || saving" :aria-label="'Sélectionner le club '+(club.officialName || club.shortName || club.clubId)" @click="chooseClub(club)">{{ selectedClub?.clubId === club.clubId ? 'Sélectionné' : 'Sélectionner' }}</button></li></ul>
                  <nav v-if="!draft && (clubPage.nextCursor || clubCursors.length > 1)" class="pagination" aria-label="Pagination des clubs"><button class="secondary" type="button" :disabled="clubBusy || clubCursors.length===1" @click="previousClubPage">← Précédente</button><span>Page {{ clubCursors.length }}</span><button class="secondary" type="button" :disabled="clubBusy || !clubPage.nextCursor" @click="nextClubPage">Suivante →</button></nav>
                </div>
                <div v-if="selectedRole"><label for="access-expiration">Échéance (facultative)</label><input id="access-expiration" v-model="expiration" type="datetime-local" :disabled="!!draft || saving"><p class="hint time-hint">L’heure est celle de votre appareil. Sans date, le droit reste attribué jusqu’à son retrait.</p></div>
                <div v-if="selectedRole"><label for="access-reason">Motif (facultatif)</label><input id="access-reason" v-model="reason" maxlength="255" :disabled="!!draft || saving"></div>
              </div>
              <p v-if="matched" class="hint">Cette habilitation existe déjà. Vous pouvez ajuster son échéance ou la réattribuer si elle n’est plus effective.</p>
              <p v-if="formError" class="feedback blocked" role="alert">{{ formError }}</p>
              <button v-if="!draft" class="primary" type="button" :disabled="!canGrant || !scope || !selectedRole" @click="prepareGrant">Préparer l’attribution</button>
            </template>
          </section>
          <section v-if="draft" class="access-card draft-preview" aria-label="Confirmation de l’habilitation">
            <h3 ref="draftHeading" tabindex="-1">{{ draft.command.action === 'revoke' ? 'Retrait d’une habilitation' : draft.renew ? 'Réattribuer ou modifier l’habilitation' : 'Attribution à confirmer' }}</h3>
            <dl class="account-facts"><div><dt>Compte</dt><dd>{{ accountName(detail) }}</dd></div><div><dt>Profil</dt><dd>{{ draft.roleLabel }}</dd></div><div><dt>Périmètre</dt><dd>{{ draft.scopeLabel }}</dd></div><div v-if="draft.command.action === 'grant'"><dt>Échéance</dt><dd>{{ draft.expiresAt ? displayDate(draft.expiresAt) : 'Sans échéance' }}</dd></div></dl>
            <div v-if="draft.command.action === 'revoke'"><label for="access-revoke-reason">Motif du retrait (facultatif)</label><input id="access-revoke-reason" v-model="revokeReason" maxlength="255" :disabled="attempted || saving"><p class="hint time-hint">Le compte, ses autres responsabilités et ses droits historiques NAP sont conservés.</p></div>
            <p v-if="draft.command.action === 'grant' && draft.command.reason" class="hint">Motif · {{ draft.command.reason }}</p>
            <p v-if="mutationError" class="feedback blocked" role="alert">{{ mutationError }}</p>
            <p v-if="conflict" class="hint">Actualisez le compte avant de préparer une nouvelle opération.</p>
            <p v-else-if="attempted && mutationError" class="hint">Le nouvel essai réutilise la même opération.</p>
            <div class="access-actions"><button v-if="!conflict" class="primary" type="button" :disabled="!canConfirm" @click="confirmMutation">{{ saving ? 'Enregistrement…' : draft.command.action === 'grant' ? 'Confirmer l’attribution' : 'Confirmer le retrait' }}</button><button class="secondary" type="button" :disabled="saving" @click="cancelDraft">{{ attempted ? 'Actualiser la fiche' : 'Annuler' }}</button></div>
          </section>
          <p v-else-if="mutationError" class="feedback blocked" role="alert">{{ mutationError }}</p>
        </div>
      </template>
    </section>
  </section>
</template>
<style scoped>
.access-heading{padding:1rem;display:flex;align-items:flex-start;justify-content:space-between;flex-wrap:wrap;gap:.7rem}
.access-heading h2{font-size:clamp(1.05rem,3vw,1.35rem);overflow-wrap:anywhere;line-height:1.28}
.access-admin [tabindex="-1"]{scroll-margin-top:115px}
.access-heading .hint{margin-top:.25rem}
.access-search{border-top:1px solid #e3eaee}
.account-row{display:grid;grid-template-columns:minmax(0,1fr) max-content;gap:.6rem;align-items:center;padding:.85rem 1rem;border-top:1px solid #e3eaee}
.account-row:nth-of-type(even){background:#fafcfd}
.account-row button{grid-column:1/-1;justify-self:start}
.account-identity{min-width:0;overflow-wrap:anywhere}
.account-identity h3{font-size:1rem;line-height:1.3}
.account-identity p{font-size:.85rem;color:#526d7d;margin-top:.18rem}
.account-identity .legacy-mark,.legacy-mark{color:#176580;font-weight:650;font-size:.84rem}
.access-panel{padding:.75rem 1rem;display:grid;gap:.65rem;min-width:0}
.access-panel button{justify-self:start}
.detail-body{padding:0 1rem 1rem;display:grid;gap:.85rem}
.access-card{padding:.85rem;display:grid;gap:.8rem;border:1px solid #d6e0e6;border-radius:.55rem;min-width:0}
.access-card h3{font-size:1.05rem;overflow-wrap:anywhere;min-width:0}
.access-card h4{font-size:.98rem;line-height:1.35;margin:0;overflow-wrap:anywhere}
.access-card-heading{display:flex;flex-wrap:wrap;align-items:flex-start;justify-content:space-between;gap:.6rem}
.access-card-heading .hint{margin-top:.25rem}
.account-facts{margin:0;display:grid;grid-template-columns:repeat(auto-fit,minmax(min(150px,100%),1fr));gap:.65rem}
.account-facts dt{font-size:.8rem;color:#526d7d}
.account-facts dd{margin:0;font-weight:650;overflow-wrap:anywhere}
.legacy-list{margin:0;padding-left:1.2rem;display:grid;grid-template-columns:repeat(auto-fit,minmax(min(200px,100%),1fr));gap:.3rem .9rem;font-size:.85rem;color:#36546a;overflow-wrap:anywhere}
.grant-row{border:1px solid #d6e0e6;border-radius:.5rem;padding:.7rem;display:grid;grid-template-columns:minmax(0,1fr) max-content;gap:.6rem;align-items:start;min-width:0}
.grant-row button{grid-column:1/-1;justify-self:start}
.scope-label{font-size:.9rem;font-weight:650;overflow-wrap:anywhere;margin-top:.15rem}
.grant-row .hint{margin-top:.25rem}
.form-fields{display:grid;gap:.85rem;min-width:0}
.grant-form>button{justify-self:start}
.time-hint{margin-top:.35rem}
.club-picker,.club-choices{display:grid;gap:.6rem;min-width:0}
.club-search{display:flex;align-items:flex-end;flex-wrap:wrap;gap:.55rem}
.club-search>div{flex:1 1 200px;min-width:0}
.selected-club{color:#145b3e;background:#e2f2e8;padding:.5rem .65rem;border-radius:.35rem;font-size:.86rem;overflow-wrap:anywhere}
.club-choices{list-style:none;padding:0;margin:0}
.club-choices li{display:flex;align-items:center;justify-content:space-between;gap:.6rem;flex-wrap:wrap;padding:.55rem;border:1px solid #d6e0e6;border-radius:.4rem;font-size:.86rem;min-width:0}
.club-choices li>div{min-width:0;flex:1 1 120px;overflow-wrap:anywhere}
.club-picker .pagination{padding:.35rem 0 0}
.draft-preview{background:#f3f8fa;border-color:#c9dfe9}
.access-actions{display:flex;flex-wrap:wrap;gap:.55rem}
@media (min-width:760px){.account-row{grid-template-columns:minmax(0,1fr) max-content auto;gap:.9rem}.account-row button,.grant-row button{grid-column:auto}.grant-row{grid-template-columns:minmax(0,1fr) max-content auto;align-items:center}.form-fields{grid-template-columns:repeat(2,minmax(0,1fr))}.club-picker{grid-column:1/-1}}
@media (max-width:500px){.access-heading{padding:.75rem}.detail-body{padding:0 .7rem .75rem}.access-card{padding:.7rem}.access-actions button{width:100%}.account-row button{width:100%}.club-search button{width:100%}.grant-row button{width:100%}}
</style>
