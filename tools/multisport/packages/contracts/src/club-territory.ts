import { z } from 'zod';
import { CentralId, Revision, OperationId } from './index.js';

const id = z.lazy(() => CentralId);
const revision = z.lazy(() => Revision);
const operation = z.lazy(() => OperationId);
const cleanText = (max: number) => z.string().min(1).max(max)
  .refine(value => value.trim() === value && !/[\p{Cc}]/u.test(value));
export const ClubTerritoryRegion = z.strictObject({id,code:cleanText(48),name:cleanText(150)});
export type ClubTerritoryRegion = z.infer<typeof ClubTerritoryRegion>;
export const ClubTerritoryDetail = z.strictObject({
  clubId:id,version:revision,territory:ClubTerritoryRegion.nullable(),legacyFallback:ClubTerritoryRegion.nullable(),
  effectiveRegion:ClubTerritoryRegion.nullable(),canClear:z.boolean(),editable:z.boolean(),regions:z.array(ClubTerritoryRegion).max(256),
});
export type ClubTerritoryDetail = z.infer<typeof ClubTerritoryDetail>;
export const ClubTerritoryCorrection = z.strictObject({operationId:operation,expectedVersion:revision,territoryId:id.nullable(),reason:cleanText(600),evidenceRef:cleanText(255)});
export type ClubTerritoryCorrection = z.infer<typeof ClubTerritoryCorrection>;
export const ClubTerritoryReceipt = z.strictObject({operationId:operation,clubId:id,version:revision,territoryId:id.nullable(),changed:z.boolean(),replayed:z.boolean()});
export type ClubTerritoryReceipt = z.infer<typeof ClubTerritoryReceipt>;
