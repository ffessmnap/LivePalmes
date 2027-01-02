import { z } from 'zod';
import { AccessAccountDetail, AccessUid } from './access-admin.js';

// The profile directory additionally requires IDs usable as Firestore document IDs.
export const AccessDirectoryUid = AccessUid.refine(value => !value.includes('/') && value !== '.' && value !== '..');
export const FirebaseProfileStatus = z.enum(['active','inactive','pending','unknown']);
const email = z.string().min(1).max(254).nullable();
const displayName = z.string().min(1).max(180).nullable();
const profileFields = {email,displayName,firebaseStatus:FirebaseProfileStatus,legacyGeneral:z.boolean()};
const msStatus = z.enum(['unregistered','active','suspended']);
export const AccessDirectoryRow = z.strictObject({uid:AccessDirectoryUid,...profileFields,msStatus:msStatus.optional(),grantCount:z.number().int().nonnegative().optional()});
export type AccessDirectoryRow = z.infer<typeof AccessDirectoryRow>;
export const AccessDirectoryPage = z.strictObject({accounts:z.array(AccessDirectoryRow).max(25),nextCursor:z.string().max(512).nullable()});
export type AccessDirectoryPage = z.infer<typeof AccessDirectoryPage>;
export const AccessDirectoryAccount = AccessAccountDetail.safeExtend({uid:AccessDirectoryUid,...profileFields,legacyCapabilities:z.array(z.string().min(1).max(80)).max(128)});
export type AccessDirectoryAccount = z.infer<typeof AccessDirectoryAccount>;
