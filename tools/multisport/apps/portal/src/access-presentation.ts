import type { AccessGrant, AccessSelf } from '@livepalmes/contracts';

export const roleLabels: Record<AccessGrant['roleCode'], string> = {
  general: 'Administrateur général', national: 'Administrateur national', regional: 'Administrateur régional',
  club: 'Administrateur de club', 'reference-validator': 'Validateur du référentiel commun',
};

const legacyLabels: Record<string, string> = {
  'admin.full': 'Administration générale', 'engagements.club.manage': 'Administration du club',
  'engagements.region.manage': 'Administration régionale', 'engagements.national.manage': 'Administration nationale',
  'engagements.club.switch': 'Sélection de club', 'records.manage': 'Gestion des records',
  'competitions.import': 'Import des résultats', 'dtn.view': 'Consultation DTN', 'dtn.manage': 'Gestion DTN',
  'consoles.access': 'Accès aux consoles', 'consoles.manage': 'Gestion des consoles',
};

export function canValidateClubTerritory(context:AccessSelf|null|undefined) {
  return Boolean(context&&context.msStatus!=='suspended'&&(context.managementAllowed||context.grants.some(grant=>grant.effective&&grant.scope.type==='general'&&grant.capabilities.includes('ms.reference.validate'))));
}

export function legacyLabel(code: string) { return legacyLabels[code] ?? code; }
export function firebaseStatusLabel(status: 'active' | 'inactive' | 'pending' | 'unknown') {
  return {active:'Actif',inactive:'Inactif',pending:'En attente',unknown:'État non renseigné'}[status];
}
export function accountStatusLabel(status: 'unregistered' | 'active' | 'suspended') {
  return {unregistered:'Non enregistré',active:'Actif',suspended:'Suspendu'}[status];
}
export function grantStatus(grant: AccessGrant) {
  if (grant.status === 'revoked') return {label:'Retirée',style:'inactive'};
  if (grant.effective) return {label:'Effective',style:'active'};
  if (grant.expiresAt && Date.parse(grant.expiresAt) <= Date.now()) return {label:'Expirée',style:'dormant'};
  if (Date.parse(grant.effectiveAt) > Date.now()) return {label:'À venir',style:'inactive'};
  return {label:'Non effective',style:'inactive'};
}
const dateFormatter = new Intl.DateTimeFormat('fr-FR',{dateStyle:'medium',timeStyle:'short'});
export function displayDate(value: string) { return dateFormatter.format(new Date(value)); }
export function sameScope(left: AccessGrant['scope'], right: AccessGrant['scope']) {
  if (left.type === 'general') return right.type === 'general';
  if (left.type === 'national') return right.type === 'national' && left.disciplineId === right.disciplineId;
  if (left.type === 'regional') return right.type === 'regional' && left.disciplineId === right.disciplineId && left.territoryId === right.territoryId;
  return right.type === 'club' && left.clubId === right.clubId;
}
