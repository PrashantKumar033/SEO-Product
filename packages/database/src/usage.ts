import type { Transaction } from './index.js';
export const creditPolicy = 'Credits are reserved when queued. Cancellation before processing, running stops without usable evidence or provider requests, and failures with no usable result or optional provider request release the reservation. Completed/partial work and attempted external provider work are charged. Interrupted work is charged pending review. Provider request budgets are separate and are not refunded.';
export async function settleUsage(tx: Transaction, runKey: string, state: 'charged' | 'released', reason: string) {
  const changed=await tx.usageLedger.updateMany({where:{reservationKey:runKey,state:'reserved'},data:{state,settledAt:new Date(),settlementReason:reason}});
  if(changed.count) {const entry=await tx.usageLedger.findUniqueOrThrow({where:{reservationKey:runKey}});await tx.auditLog.create({data:{workspaceId:entry.workspaceId,action:`scan_credit_${state}`,subject:runKey}});}
}
