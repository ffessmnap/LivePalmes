import { ClubRecord } from '@livepalmes/contracts';

// Construction explicite pour empêcher la diffusion des références privées.
export function projectPublicClub(input: unknown) {
  const club = ClubRecord.parse(input);
  const { identity, contacts, visibility } = club;
  return {
    schema: 'public-club/v1' as const,
    clubId: club.clubId,
    version: club.version,
    officialName: identity.officialName,
    shortName: identity.shortName,
    territoryId: identity.territoryId,
    city: identity.city,
    logoRef: identity.logoRef,
    federationNumbers: club.registrations.map(({ federationCode, numberRaw }) => ({ federationCode, numberRaw })),
    streetAddress: visibility.publicAddress ? contacts.streetAddress : null,
    postalCode: visibility.publicPostalCode ? contacts.postalCode : null,
    generalEmail: visibility.publicEmail ? contacts.generalEmail : null,
    phone: visibility.publicPhone ? contacts.phone : null,
    website: visibility.publicWebsite ? contacts.website : null,
    disciplines: club.disciplines.map(({ disciplineCode, operationalStatus }) => ({ disciplineCode, operationalStatus })),
  };
}
