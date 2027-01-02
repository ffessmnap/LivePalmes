import { z } from 'zod';
import { DisciplineCode, DisciplineIdentity, DisciplineLifecycle, OperationId, Revision } from './index.js';

// The existing identity schemas remain the common source of validation. The
// lazy wrapper also supports clients that import this module through the barrel.
const AdminName = z.string().trim().min(1).max(120)
  .refine(value => !/[\p{Cc}]/u.test(value), 'Caractère de contrôle interdit');

export const DisciplineAdminCommand = z.lazy(() => z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('create'), operationId: OperationId, code: DisciplineCode,
    name: AdminName, status: DisciplineLifecycle }),
  z.strictObject({ action: z.literal('update'), operationId: OperationId, code: DisciplineCode,
    name: AdminName, status: DisciplineLifecycle, expectedVersion: Revision }),
]));
export type DisciplineAdminCommand = z.infer<typeof DisciplineAdminCommand>;

export const DisciplineAdminResult = z.lazy(() => z.strictObject({
  operationId: OperationId,
  discipline: DisciplineIdentity.extend({ version: Revision }),
  changed: z.boolean(),
}));
export type DisciplineAdminResult = z.infer<typeof DisciplineAdminResult>;
