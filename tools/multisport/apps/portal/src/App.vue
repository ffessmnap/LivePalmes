<script setup lang="ts">
import { projectPublicClub } from '@livepalmes/core';

const club = projectPublicClub({
  schema: 'club/v1',
  clubId: '9007199254740993',
  version: '1',
  identity: { officialName: 'Club fictif des deux disciplines', shortName: 'CFDD', countryCode: 'FR', territoryId: null, city: 'Ville fictive', logoRef: null },
  contacts: { streetAddress: null, postalCode: null, generalEmail: null, phone: null, website: null },
  visibility: { publicAddress: false, publicPostalCode: false, publicEmail: false, publicPhone: false, publicWebsite: false },
  structureStatus: 'active', affiliationStatus: 'unknown',
  registrations: [], sourceReferences: [],
  disciplines: [
    { disciplineCode: 'NAP', federalPractice: 'unknown', operationalStatus: 'inactive' },
    { disciplineCode: 'PSP', federalPractice: 'yes', operationalStatus: 'active' },
  ],
});
</script>
<template>
  <main>
    <h1>LivePalmes Multisport</h1>
    <p>Preuve locale · données fictives</p>
    <article>
      <h2>{{ club.officialName }}</h2>
      <p>{{ club.city }} · ID {{ club.clubId }}</p>
      <ul>
        <li v-for="discipline in club.disciplines" :key="discipline.disciplineCode">
          {{ discipline.disciplineCode }} — {{ { active: 'Active', inactive: 'Inactive', dormant: 'En sommeil' }[discipline.operationalStatus] }}
        </li>
      </ul>
    </article>
  </main>
</template>
<style>
body { margin: 0; font: 1rem/1.5 system-ui, sans-serif; background: #f3f6fa; color: #172f49; }
main { max-width: 46rem; margin: auto; padding: 1.5rem; }
article { background: white; border: 1px solid #d5deea; padding: 1rem; border-radius: .5rem; }
h1, h2 { line-height: 1.15; }
</style>
