import { createHash } from 'node:crypto';
import { ConflictException, ForbiddenException } from '@nestjs/common';
import type { Transaction } from '../../../packages/database/src/index.js';

export function canonicalJSON(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJSON).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    const object = value as Record<string, unknown>;
    return `{${Object.keys(object).filter(key => object[key] !== undefined).sort().map(key => `${JSON.stringify(key)}:${canonicalJSON(object[key])}`).join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}
export type Admission = { workspaceId: string; projectId: string; actorId: string; purpose: string; key?: string };
export async function requireReadyWriter(tx: Transaction, userId: string, workspaceId: string) {
  const user = await tx.user.findUnique({ where: { id: userId }, select: { emailVerified: true, accountDisabled: true, mustChangePassword: true } });
  const member = await tx.workspaceMember.findUnique({ where: { workspaceId_userId: { workspaceId, userId } }, select: { role: true } });
  if (!user?.emailVerified || user.accountDisabled || user.mustChangePassword || !member || member.role === 'viewer') throw new ForbiddenException('An active, verified owner, admin or analyst with password setup complete is required');
}
export function fingerprint(input: unknown) { return createHash('sha256').update(canonicalJSON(input)).digest('hex'); }
export async function findAdmission(tx: Transaction, scope: Admission, input: unknown) {
  if (!scope.key) return null;
  const row = await tx.admissionRequest.findUnique({ where: { workspaceId_actorId_key: { workspaceId: scope.workspaceId, actorId: scope.actorId, key: scope.key } } });
  if (row && (row.projectId !== scope.projectId || row.purpose !== scope.purpose || row.fingerprint !== fingerprint(input))) {
    throw new ConflictException('This request ID was already used for different settings. Start a new check instead.');
  }
  return row;
}
export async function rememberAdmission(tx: Transaction, scope: Admission, input: unknown, runKey: string) {
  if (scope.key) await tx.admissionRequest.create({ data: { ...scope, key: scope.key, fingerprint: fingerprint(input), runKey } });
}
