import { z } from 'zod';
import { CentralId, OperationId, UtcInstant } from './index.js';
import { AccessUid } from './access-admin.js';

const id = z.lazy(() => CentralId);
const uuid = z.lazy(() => OperationId);
const instant = z.lazy(() => UtcInstant);
const text = (size:number) => z.string().min(1).max(size);

export const ClubSpaceList = z.strictObject({
  clubs: z.array(z.strictObject({clubId:id,name:text(400)})).max(128),
});
export type ClubSpaceList = z.infer<typeof ClubSpaceList>;

export const ClubSpaceResponsiblePage = z.strictObject({
  members: z.array(z.strictObject({
    uid:AccessUid, name:text(180).nullable(), email:text(254).nullable(),
  })).max(25),
  nextCursor:id.nullable(),
});
export type ClubSpaceResponsiblePage = z.infer<typeof ClubSpaceResponsiblePage>;

export const ClubSpaceInvitationPage = z.strictObject({
  invitations: z.array(z.strictObject({
    id:uuid, email:text(254), state:z.enum(['pending','accepted','revoked','expired']),
    createdAt:instant, expiresAt:instant,
  })).max(25),
  nextCursor:uuid.nullable(),
});
export type ClubSpaceInvitationPage = z.infer<typeof ClubSpaceInvitationPage>;
