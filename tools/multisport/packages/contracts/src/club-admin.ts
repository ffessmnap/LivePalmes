import { z } from 'zod';
import { CentralId, Revision, OperationId, DisciplineCode, DisciplineLifecycle, FederalPractice, OperationalStatus } from './index.js';

const displayText = (limit: number) => z.string().max(limit).nullable();
const cleanText = (limit: number) => z.string().trim().min(1).max(limit).refine(value => !/[\u0000-\u001f\u007f]/u.test(value), 'Caractère non autorisé').nullable();
const cleanEmail = z.string().trim().min(1).max(254).pipe(z.email()).nullable();
const cleanWebsite = z.string().trim().min(1).max(512).refine(value => {
  if (/[\u0000-\u001f\u007f]/u.test(value) || !/^https?:\/\//i.test(value)) return false;
  try {
    const url = new URL(value);
    return (url.protocol === 'https:' || url.protocol === 'http:') && Boolean(url.hostname) && !url.username && !url.password;
  } catch { return false; }
}, 'Une adresse de site Internet HTTP ou HTTPS est nécessaire').nullable();

export const ClubAdminFields = z.strictObject({
  city: cleanText(120),
  streetAddress: cleanText(255),
  postalCode: cleanText(20),
  generalEmail: cleanEmail,
  phone: cleanText(50),
  website: cleanWebsite,
  publicAddress: z.boolean(),
  publicPostalCode: z.boolean(),
  publicEmail: z.boolean(),
  publicPhone: z.boolean(),
  publicWebsite: z.boolean(),
}).partial().refine(fields => Object.values(fields).some(value => value !== undefined), 'Aucun champ à modifier');
export type ClubAdminFields = z.infer<typeof ClubAdminFields>;

// Lazy references permit the common contract entry point to re-export this module.
const operation = { operationId: z.lazy(() => OperationId), expectedVersion: z.lazy(() => Revision) };
export const ClubAdminMutation = z.discriminatedUnion('action', [
  z.strictObject({ ...operation, action: z.literal('update'), fields: ClubAdminFields }),
  z.strictObject({ ...operation, action: z.literal('discipline'), disciplineCode: z.lazy(() => DisciplineCode), target: z.enum(['active', 'dormant']) }),
]);
export type ClubAdminMutation = z.infer<typeof ClubAdminMutation>;

export const ClubAdminDiscipline = z.strictObject({
  code: z.lazy(() => DisciplineCode),
  name: z.string().min(1).max(120),
  status: z.lazy(() => DisciplineLifecycle),
  federalPractice: z.lazy(() => FederalPractice),
  operationalStatus: z.lazy(() => OperationalStatus),
  version: z.lazy(() => Revision).nullable(),
  activationAllowed: z.boolean(),
  activationReason: z.string().nullable(),
  deactivationAllowed: z.boolean(),
  deactivationReason: z.string().nullable(),
});
export type ClubAdminDiscipline = z.infer<typeof ClubAdminDiscipline>;

// Display values may predate the current writing rules. A legacy site or email is
// retained verbatim until the administrator chooses to change that field.
export const ClubAdminDetail = z.strictObject({
  clubId: z.lazy(() => CentralId),
  version: z.lazy(() => Revision),
  officialName: displayText(200),
  shortName: displayText(64),
  federalNumber: displayText(80),
  countryCode: z.string().regex(/^[A-Z]{2}$/).nullable(),
  city: displayText(120),
  contacts: z.strictObject({ streetAddress: displayText(255), postalCode: displayText(20), generalEmail: displayText(254), phone: displayText(50), website: displayText(512) }),
  visibility: z.strictObject({ publicAddress: z.boolean(), publicPostalCode: z.boolean(), publicEmail: z.boolean(), publicPhone: z.boolean(), publicWebsite: z.boolean() }),
  napReferenced: z.boolean(),
  coordinatesEditable: z.boolean(),
  coordinatesReason: z.string().nullable(),
  disciplines: z.array(ClubAdminDiscipline).max(64),
});
export type ClubAdminDetail = z.infer<typeof ClubAdminDetail>;

export const ClubAdminReceipt = z.strictObject({
  operationId: z.lazy(() => OperationId),
  clubId: z.lazy(() => CentralId),
  version: z.lazy(() => Revision),
  action: z.enum(['update', 'discipline']),
  replayed: z.boolean(),
  changed: z.boolean(),
});
export type ClubAdminReceipt = z.infer<typeof ClubAdminReceipt>;

// A source adapter may expose at most 20 competition references. A partial list
// never proves that the club has no blocking engagement.
export const ClubAdminEngagementCoverage = z.strictObject({
  complete: z.boolean(),
  blockingCompetitions: z.array(z.strictObject({ competitionId: z.string().min(1).max(128), name: z.string().min(1).max(200) })).max(20),
});
export type ClubAdminEngagementCoverage = z.infer<typeof ClubAdminEngagementCoverage>;
