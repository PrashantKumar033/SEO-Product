import { ForbiddenException } from '@nestjs/common';
import type { Database, Transaction } from '../../../packages/database/src/index.js';
import { toolSchema } from '../../../packages/contracts/src/index.js';
export const tools = toolSchema.options;
export function effectiveTools(member:{blockedTools:unknown;workspace:{blockedTools:unknown;accessTemplate:{allowedTools:unknown}|null}}){const blocked=[...(Array.isArray(member.blockedTools)?member.blockedTools:[]),...(Array.isArray(member.workspace.blockedTools)?member.workspace.blockedTools:[])],allowed=member.workspace.accessTemplate?.allowedTools;return tools.filter(tool=>!blocked.includes(tool)&&(!Array.isArray(allowed)||allowed.includes(tool)));}
export async function requireTools(db: Database | Transaction, userId: string, workspaceId: string, requested: string[]) {
  const member=await db.workspaceMember.findUnique({where:{workspaceId_userId:{workspaceId,userId}},include:{workspace:{include:{accessTemplate:true}}}});
  if(!member)throw new ForbiddenException('Workspace access denied');
  const blocked=[...(Array.isArray(member.blockedTools)?member.blockedTools:[]),...(Array.isArray(member.workspace.blockedTools)?member.workspace.blockedTools:[])];
  const allowed=member.workspace.accessTemplate?.allowedTools;
  if(requested.some(tool=>blocked.includes(tool)||(Array.isArray(allowed)&&!allowed.includes(tool))))throw new ForbiddenException('This service is disabled for your workspace or account. Ask an owner or administrator to review service access.');
  return member;
}
