import { ClubRecord, type ClubRecord as Club } from '@livepalmes/contracts';
import { projectPublicClub } from '@livepalmes/core';
import { createFixtureDirectory, checkDeactivation } from './generated-r03/rehearsal.js';
import type { CommonClub } from './generated-r03/import-plan.js';
import snapshotUrl from './demo-data.generated.json?url';

export type Discipline = 'NAP' | 'PSP';
export type OperationalStatus = 'inactive' | 'active' | 'dormant';
export type DirectoryFilter = Parameters<ReturnType<typeof createFixtureDirectory>>[0];
export type DirectoryCursor = NonNullable<Parameters<ReturnType<typeof createFixtureDirectory>>[1]>;

export const disciplineCodes = ['NAP', 'PSP'] as const;
export const statuses = { active: 'Active', inactive: 'Inactive', dormant: 'En sommeil' };
export const practices = { yes: 'Déclarée', no: 'Non déclarée', unknown: 'Non renseignée' };
export type DemoSnapshot = { clubs: Club[]; scenarios: { blocked: string; pspOnly: string } };

export async function loadDemoSnapshot(): Promise<DemoSnapshot> {
  // This is a relative static build asset containing only generated R03
  // fixtures. No API or remote data is queried.
  const response = await fetch(snapshotUrl);
  if (!response.ok) throw new Error('Données fictives indisponibles');
  const snapshot = await response.json() as { clubs: unknown[]; blockedClubId: string; pspOnlyClubId: string };
  const clubs = snapshot.clubs.map(club => ClubRecord.parse(club));
  if (!clubs.some(club => club.clubId === snapshot.blockedClubId) || !clubs.some(club => club.clubId === snapshot.pspOnlyClubId)) {
    throw new Error('Scénario fictif manquant');
  }
  return { clubs, scenarios: { blocked: snapshot.blockedClubId, pspOnly: snapshot.pspOnlyClubId } };
}

function directoryClub(club: Club): CommonClub {
  const { identity, contacts, visibility } = club;
  return {
    clubId: club.clubId, version: club.version,
    federalNumber: club.registrations[0]?.numberRaw ?? '',
    officialName: identity.officialName ?? '', shortName: identity.shortName ?? '',
    territoryId: identity.territoryId ?? '', countryCode: identity.countryCode ?? '',
    city: identity.city ?? '', structureStatus: club.structureStatus, affiliationStatus: club.affiliationStatus,
    nativeIds: club.sourceReferences.filter(ref => ref.sourceSystem === 'NAP' && ref.sourceEntity === 'clubs').map(ref => ref.sourceId),
    contacts: contacts.postalCode && visibility.publicPostalCode
      ? { postalCode: { value: contacts.postalCode, source: 'federal_import', public: true } }
      : {},
    disciplines: Object.fromEntries(club.disciplines.map(item => [item.disciplineCode, {
      federalPractice: item.federalPractice, operationalStatus: item.operationalStatus,
    }])),
  };
}

export function demoDirectory(clubs: readonly Club[]) {
  return createFixtureDirectory(clubs.map(directoryClub));
}

const territories: Record<string, string> = { '101': 'Corse', '102': 'Nouvelle-Calédonie', '103': 'Autre territoire' };
export function displayClub(club: Club) {
  const publicClub = projectPublicClub(club);
  return {
    ...publicClub,
    territoryLabel: territories[publicClub.territoryId ?? ''] ?? 'Territoire non renseigné',
    number: publicClub.federationNumbers[0]?.numberRaw ?? 'Non renseigné',
    disciplines: club.disciplines,
    nativeId: club.sourceReferences.find(ref => ref.sourceSystem === 'NAP' && ref.sourceEntity === 'clubs')?.sourceId ?? null,
  };
}

// Fictional complete engagement snapshot, consumed by the R03 guard itself.
const competition = { competitionId: 'DEMO-NAP-01', discipline: 'NAP', competitionState: 'future' as const,
  active: true, participantType: 'team' as const };

export function activeEngagements(clubId: string, discipline: Discipline, blockedClubId: string) {
  return clubId === blockedClubId && discipline === 'NAP' ? 1 : 0;
}

export function transitionClub(club: Club, discipline: Discipline, blockedClubId: string) {
  const current = club.disciplines.find(item => item.disciplineCode === discipline);
  if (!current) throw new Error('Discipline inconnue dans la fixture');
  if (current.operationalStatus === 'active') {
    const result = checkDeactivation(discipline, {
      complete: true, engagements: club.clubId === blockedClubId ? [competition] : [],
    });
    if (!result.allowed) return { club, blocked: true, message: 'Mise en sommeil refusée : un engagement NAP actif dans une compétition à venir (DEMO-NAP-01).' };
  }
  const nextStatus: OperationalStatus = current.operationalStatus === 'active' ? 'dormant' : 'active';
  const nextClub = ClubRecord.parse({
    ...club, version: String(BigInt(club.version) + 1n),
    disciplines: club.disciplines.map(item => item.disciplineCode === discipline
      ? { ...item, operationalStatus: nextStatus } : item),
  });
  return {
    club: nextClub, blocked: false,
    message: nextStatus === 'dormant' ? `${discipline} mise en sommeil.` : `${discipline} activée.`,
  };
}
