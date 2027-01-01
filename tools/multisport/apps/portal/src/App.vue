<script setup lang="ts">
import { computed, nextTick, ref, shallowRef } from 'vue';
import { activeEngagements, demoDirectory, disciplineCodes, displayClub, practices,
  statuses, transitionClub, type DemoSnapshot, type DirectoryCursor, type DirectoryFilter, type Discipline } from './demo';

const props = defineProps<{ snapshot: DemoSnapshot }>();
const scenarios = props.snapshot.scenarios;
const clubs = shallowRef(props.snapshot.clubs);
const search = ref('');
const activityFilter = ref('');
const cursorStack = ref<(DirectoryCursor | undefined)[]>([undefined]);
const directoryHeading = ref<HTMLElement | null>(null);
const feedback = ref<{ clubId: string; message: string; blocked: boolean } | null>(null);
const directory = computed(() => demoDirectory(clubs.value));
const clubMap = computed(() => new Map(clubs.value.map(club => [club.clubId, club])));
const stats = computed(() => Object.fromEntries(disciplineCodes.map(code => [code,
  clubs.value.filter(club => club.disciplines.some(item => item.disciplineCode === code && item.operationalStatus === 'active')).length])));
const filters = computed<DirectoryFilter>(() => {
  const [discipline, operationalStatus] = activityFilter.value.split(':');
  return discipline && operationalStatus
    ? { search: search.value, discipline, operationalStatus: operationalStatus as 'active' | 'inactive' | 'dormant' }
    : { search: search.value };
});

const page = computed(() => {
  try {
    return { ...directory.value(filters.value, cursorStack.value.at(-1)), invalid: false };
  } catch (error) {
    if (error instanceof Error && error.message === 'Invalid search text') {
      return { clubs: [], nextCursor: null, invalid: true };
    }
    throw error;
  }
});
const visibleClubs = computed(() => page.value.clubs.map(row => displayClub(clubMap.value.get(row.clubId)!)));
const pageNumber = computed(() => cursorStack.value.length);
const firstResult = computed(() => (pageNumber.value - 1) * 25 + 1);
const lastResult = computed(() => firstResult.value + visibleClubs.value.length - 1);

function resetPage() {
  cursorStack.value = [undefined];
  feedback.value = null;
}
function scrollToResults() {
  void nextTick(() => directoryHeading.value?.scrollIntoView({ block: 'start' }));
}
function nextPage() {
  if (page.value.nextCursor) cursorStack.value.push(page.value.nextCursor);
  feedback.value = null;
  scrollToResults();
}
function previousPage() {
  if (cursorStack.value.length > 1) cursorStack.value.pop();
  feedback.value = null;
  scrollToResults();
}
function showScenario(id: string) {
  search.value = clubMap.value.get(id)?.identity.officialName ?? '';
  activityFilter.value = '';
  resetPage();
  scrollToResults();
}
function clearFilters() {
  search.value = '';
  activityFilter.value = '';
  resetPage();
}
function resetDemo() {
  clubs.value = props.snapshot.clubs;
  clearFilters();
}
function toggleDiscipline(clubId: string, discipline: Discipline) {
  const club = clubMap.value.get(clubId);
  if (!club) return;
  const result = transitionClub(club, discipline, scenarios.blocked);
  if (!result.blocked) {
    clubs.value = clubs.value.map(item => item.clubId === clubId ? result.club : item);
    if (activityFilter.value) cursorStack.value = [undefined];
  }
  feedback.value = { clubId, message: result.message, blocked: result.blocked };
}
function disciplineOf(club: (typeof visibleClubs.value)[number], code: Discipline) {
  return club.disciplines.find(item => item.disciplineCode === code)!;
}
</script>
<template>
  <header class="site-header">
    <div class="header-inner">
      <a class="brand" href="./" aria-label="LivePalmes Multisport, réinitialiser la démonstration" @click.prevent="resetDemo">
        <span class="brand-mark" aria-hidden="true">LP</span>
        <span>LivePalmes <strong>Multisport</strong></span>
      </a>
      <span class="test-tag">TEST — données fictives</span>
    </div>
  </header>
  <main>
    <section class="intro">
      <div>
        <h1>Annuaire multisport</h1>
        <p class="subtitle">Consultez les clubs et simulez leurs activations NAP et PSP indépendamment.</p>
      </div>
      <button class="secondary" type="button" @click="resetDemo">Réinitialiser la démo</button>
    </section>
    <div class="stats" aria-label="Indicateurs de la démonstration">
      <section class="stat"><span>Clubs fictifs</span><strong>{{ clubs.length.toLocaleString('fr-FR') }}</strong></section>
      <section class="stat"><span><span class="dot nap"></span> NAP actifs</span><strong>{{ stats.NAP?.toLocaleString('fr-FR') }}</strong></section>
      <section class="stat"><span><span class="dot psp"></span> PSP actifs</span><strong>{{ stats.PSP?.toLocaleString('fr-FR') }}</strong></section>
    </div>
    <section class="scenario" aria-label="Cas de démonstration">
      <div>
        <h2>Scénarios à explorer</h2>
        <p>Un engagement NAP bloque la mise en sommeil NAP, tandis que la PSP peut évoluer librement.</p>
      </div>
      <div class="scenario-actions">
        <button type="button" class="secondary" @click="showScenario(scenarios.blocked)">Club avec engagement NAP</button>
        <button type="button" class="secondary" @click="showScenario(scenarios.pspOnly)">Club PSP seul</button>
      </div>
    </section>
    <section class="directory" aria-label="Annuaire des clubs fictifs">
      <div class="directory-controls">
        <div class="search-group">
          <label for="club-search">Rechercher un club</label>
          <input id="club-search" v-model="search" type="search" placeholder="Nom, sigle, ville ou numéro fédéral" maxlength="200" @input="resetPage">
        </div>
        <div class="filter-group">
          <label for="activity-filter">Activité disciplinaire</label>
          <select id="activity-filter" v-model="activityFilter" @change="resetPage">
            <option value="">Tous les clubs</option>
            <optgroup v-for="code in disciplineCodes" :key="code" :label="code">
              <option :value="code + ':active'">{{ code }} active</option>
              <option :value="code + ':inactive'">{{ code }} inactive</option>
              <option :value="code + ':dormant'">{{ code }} en sommeil</option>
            </optgroup>
          </select>
        </div>
        <button v-if="search || activityFilter" type="button" class="text-button" @click="clearFilters">Effacer les filtres</button>
      </div>
      <div ref="directoryHeading" class="directory-heading">
        <p v-if="visibleClubs.length" aria-live="polite">Clubs {{ firstResult }}–{{ lastResult }} <span v-if="!search && !activityFilter">sur {{ clubs.length.toLocaleString('fr-FR') }}</span></p>
        <p v-else aria-live="polite">Aucun résultat</p>
        <span class="hint">Pratique fédérale et activation LivePalmes distinctes</span>
      </div>
      <div v-if="feedback && !visibleClubs.some(club => club.clubId === feedback?.clubId)" class="feedback" role="status">{{ feedback.message }}</div>
      <div v-if="visibleClubs.length" class="column-labels" aria-hidden="true">
        <span>Club</span><span>NAP · Nage avec palmes</span><span>PSP · Plongée sportive en piscine</span>
      </div>
      <p v-else class="empty">{{ page.invalid ? 'Saisissez un nom, un sigle ou un numéro.' : 'Aucun club ne correspond à ces critères.' }}</p>
      <article v-for="club in visibleClubs" :key="club.clubId" class="club-row" :data-club-id="club.clubId">
        <div class="club-identity">
          <h3>{{ club.officialName }}</h3>
          <p>{{ club.territoryLabel }} · {{ club.city }}</p>
          <p class="club-number">N° fédéral fictif <strong>{{ club.number }}</strong></p>
          <p v-if="club.clubId === scenarios.blocked || club.clubId === scenarios.pspOnly" class="native-note">
            {{ club.nativeId ? 'Référence NAP fictive : ' + club.nativeId : 'Aucune référence NAP' }}
          </p>
        </div>
        <div v-for="code in disciplineCodes" :key="code" class="discipline-card" :class="code.toLowerCase()">
          <div class="discipline-top">
            <strong class="discipline-code">{{ code }}</strong>
            <span class="state" :class="disciplineOf(club, code).operationalStatus">
              {{ statuses[disciplineOf(club, code).operationalStatus] }}
            </span>
          </div>
          <p class="practice">Pratique fédérale : {{ practices[disciplineOf(club, code).federalPractice] }}</p>
          <span v-if="activeEngagements(club.clubId, code, scenarios.blocked)" class="engagement">1 engagement actif</span>
          <button type="button" :class="disciplineOf(club, code).operationalStatus === 'active' ? 'secondary sleep' : 'primary'"
            :aria-label="(disciplineOf(club, code).operationalStatus === 'active' ? 'Mettre en sommeil ' : 'Activer ') + code + ' pour ' + club.officialName"
            @click="toggleDiscipline(club.clubId, code)">
            {{ disciplineOf(club, code).operationalStatus === 'active' ? 'Mettre en sommeil' : 'Activer' }}
          </button>
        </div>
        <div v-if="feedback?.clubId === club.clubId" class="feedback" :class="{ blocked: feedback.blocked }" role="status">{{ feedback.message }}</div>
      </article>
      <nav class="pagination" aria-label="Pagination">
        <button type="button" class="secondary" :disabled="pageNumber === 1" @click="previousPage">← Précédent</button>
        <span>Page {{ pageNumber }}</span>
        <button type="button" class="secondary" :disabled="!page.nextCursor" @click="nextPage">Suivant →</button>
      </nav>
    </section>
    <footer>Simulation locale en mémoire. Les modifications sont perdues au rechargement et aucun service LivePalmes n’est sollicité.</footer>
  </main>
</template>
<style src="./demo.css"></style>
