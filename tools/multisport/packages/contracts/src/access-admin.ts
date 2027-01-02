import { z } from 'zod';
import { CentralId, Revision, OperationId, DisciplineCode, DisciplineLifecycle, UtcInstant } from './index.js';

// IDs from Firebase are opaque. Do not normalize, trim or combine them with a name or email.
export const AccessUid = z.string().min(1).max(128).refine(value => value.trim() === value && !/[\p{Cc}]/u.test(value), 'UID Firebase exact requis');
export const AccessRoleCode = z.enum(['general', 'national', 'regional', 'club', 'reference-validator']);
export type AccessRoleCode = z.infer<typeof AccessRoleCode>;
const id = z.lazy(() => CentralId);
const revision = z.lazy(() => Revision);
const instant = z.lazy(() => UtcInstant);
const operation = z.lazy(() => OperationId);
export const AccessScope = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('general') }),
  z.strictObject({ type: z.literal('national'), disciplineId: id }),
  z.strictObject({ type: z.literal('regional'), disciplineId: id, territoryId: id }),
  z.strictObject({ type: z.literal('club'), clubId: id }),
]);
export type AccessScope = z.infer<typeof AccessScope>;
export const AccessResource = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('general') }),
  z.strictObject({ type: z.literal('national'), disciplineId: id }),
  z.strictObject({ type: z.literal('regional'), disciplineId: id, territoryId: id }),
  z.strictObject({ type: z.literal('club'), clubId: id, disciplineId: id.optional(), territoryId: id.optional() }),
]);
export type AccessResource = z.infer<typeof AccessResource>;
export const AccessCapability = z.enum([
  'ms.access.manage', 'ms.admin.common', 'ms.reference.validate', 'ms.discipline.manage',
  'ms.access.region.grant', 'ms.access.club.review.national', 'ms.region.manage',
  'ms.access.club.review.regional', 'ms.club.manage',
]);
export type AccessCapability = z.infer<typeof AccessCapability>;
const scopeTypes = z.enum(['general','national','regional','club']);
export function roleScopeType(role: AccessRoleCode): z.infer<typeof scopeTypes> {
  return role === 'reference-validator' ? 'general' : role;
}
const capabilities = z.array(AccessCapability).max(16).refine(values => new Set(values).size === values.length);
const identityLabel = z.string().min(1).max(400);
export const AccessGrant = z.strictObject({
  id, roleCode: AccessRoleCode, roleVersion: revision, scope: AccessScope, scopeLabel: identityLabel,
  status: z.enum(['active','revoked']), effective: z.boolean(), effectiveAt: instant, expiresAt: instant.nullable(), revokedAt: instant.nullable(),
  version: revision, capabilities, activeDisciplineIds: z.array(id).max(64).refine(values => new Set(values).size === values.length),
}).superRefine((grant,ctx) => {
  if (grant.scope.type !== roleScopeType(grant.roleCode) || (grant.scope.type !== 'club' && grant.activeDisciplineIds.length !== 0)) ctx.addIssue({code:'custom',message:'Rôle et périmètre incompatibles'});
  if ((grant.status === 'revoked') !== (grant.revokedAt !== null) || (grant.expiresAt !== null && grant.expiresAt <= grant.effectiveAt) || (grant.status === 'revoked' && grant.effective)) ctx.addIssue({code:'custom',message:'État ou période d’habilitation incohérent'});
});
export type AccessGrant = z.infer<typeof AccessGrant>;
const accountStatus = z.enum(['unregistered','active','suspended']);
const accountShape = { uid: AccessUid, msStatus: accountStatus, revision: revision.nullable(), grants: z.array(AccessGrant).max(128) };
function checkAccount(account: { msStatus: z.infer<typeof accountStatus>; revision: string | null; grants: AccessGrant[] }, ctx: z.RefinementCtx) {
  if ((account.msStatus === 'unregistered') !== (account.revision === null) || (account.msStatus === 'unregistered' && account.grants.length) || (account.msStatus !== 'active' && account.grants.some(grant=>grant.effective))) ctx.addIssue({code:'custom',message:'État du compte incohérent'});
}
export const AccessAccountDetail = z.strictObject(accountShape).superRefine(checkAccount);
export type AccessAccountDetail = z.infer<typeof AccessAccountDetail>;
export const AccessSelf = z.strictObject({...accountShape, legacyGeneral:z.boolean(), managementAllowed:z.boolean()}).superRefine((account,ctx)=>{
  checkAccount(account,ctx);
  if (account.managementAllowed !== (account.legacyGeneral && account.msStatus !== 'suspended')) ctx.addIssue({code:'custom',message:'Autorité historique incohérente'});
});
export type AccessSelf = z.infer<typeof AccessSelf>;
export const AccessRoleOption = z.strictObject({code: AccessRoleCode, label: z.string().min(1).max(150), scopeType: scopeTypes, capabilities, version: revision});
export type AccessRoleOption = z.infer<typeof AccessRoleOption>;
export const AccessAdminOptions = z.strictObject({
  roles: z.array(AccessRoleOption).max(5),
  disciplines: z.array(z.strictObject({id,code:z.lazy(()=>DisciplineCode),name:z.string().min(1).max(120),status:z.lazy(()=>DisciplineLifecycle)})).max(64),
  territories: z.array(z.strictObject({id,code:z.string().min(1).max(48),name:z.string().min(1).max(150)})).max(256),
});
export type AccessAdminOptions = z.infer<typeof AccessAdminOptions>;
const reason = z.string().trim().min(1).max(255).refine(value=>!/[\p{Cc}]/u.test(value),'Caractère non autorisé').optional();
export const AccessAdminMutation = z.discriminatedUnion('action', [
  z.strictObject({action:z.literal('grant'),operationId:operation,roleCode:AccessRoleCode,scope:AccessScope,expectedVersion:revision.nullable(),expiresAt:instant.nullable().optional(),reason}),
  z.strictObject({action:z.literal('revoke'),operationId:operation,grantId:id,expectedVersion:revision,reason}),
]).superRefine((input,ctx)=>{
  if(input.action==='grant'&&input.scope.type!==roleScopeType(input.roleCode))ctx.addIssue({code:'custom',path:['scope'],message:'Le rôle ne correspond pas au périmètre'});
});
export type AccessAdminMutation = z.infer<typeof AccessAdminMutation>;
export const AccessAdminReceipt = z.strictObject({operationId:operation,grant:AccessGrant,accountVersion:revision,replayed:z.boolean(),changed:z.boolean()});
export type AccessAdminReceipt = z.infer<typeof AccessAdminReceipt>;
export const AccessAccountSummary = z.strictObject({uid:AccessUid,msStatus:accountStatus,revision:revision.nullable(),grantCount:z.number().int().nonnegative()});
export type AccessAccountSummary = z.infer<typeof AccessAccountSummary>;
