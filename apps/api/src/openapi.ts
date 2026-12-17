import { contentSelection } from '../../../packages/seo-engine/src/source-content.js';
import { z } from 'zod';
import type { OpenAPIObject, SchemaObject } from '@nestjs/swagger';
import { workspaceInput, projectInput, projectUpdate, trackingInput, runInput, scheduleInput, inviteInput, switchInput, roleSchema, productSchema, publicUser, adminCreateInput, customerCreateInput, adminResetInput, adminStatusInput,workflowInput,gscReportInput,publicUrlSchema,accessTemplateInput,planLimitsInput,toolList,idSchema,idempotencyKeySchema,toolDefaultsInput } from '../../../packages/contracts/src/index.js';
export function addContracts(document: OpenAPIObject) {
  const requests = [
    ['/api/v1/projects/{projectId}/tools/runs','post',workflowInput],
    ['/api/v1/projects/{projectId}/tools/runs/{runId}/review','post',z.union([contentSelection,z.object({reviewed:z.literal(true)}).strict()])],
    ['/api/v1/projects/{id}/tool-defaults','post',toolDefaultsInput],
    ['/api/v1/projects/{id}/search-console/sitemaps','post',z.object({idempotencyKey:idempotencyKeySchema}).strict()],
    ['/api/v1/projects/{id}/search-console/analytics','post',gscReportInput],
    ['/api/v1/projects/{id}/search-console/property','post',z.object({property:z.string().min(1).max(2048)}).strict()],
    ['/api/v1/projects/{id}/search-console/inspect','post',z.object({url:publicUrlSchema,idempotencyKey:idempotencyKeySchema}).strict()],
    ['/api/v1/admin/access-templates','post',accessTemplateInput],
    ['/api/v1/admin/access-templates/{id}','patch',accessTemplateInput],
    ['/api/v1/admin/plans/{code}','post',planLimitsInput],
    ['/api/v1/admin/workspaces/{id}/services','post',z.object({accessTemplateId:idSchema.nullable(),blockedTools:toolList}).strict()],
    ['/api/v1/workspaces/{id}/members/{userId}/services','post',z.object({blockedTools:toolList}).strict()],
    ['/api/v1/admin/admins', 'post', adminCreateInput],
    ['/api/v1/admin/users', 'post', customerCreateInput],
    ['/api/v1/admin/users/{id}/password', 'post', adminResetInput],
    ['/api/v1/admin/users/{id}/status', 'patch', adminStatusInput],
    ['/api/v1/admin/users/{id}/verification', 'post', z.object({}).strict()],
    ['/api/v1/admin/admins/{id}/password', 'post', adminResetInput],
    ['/api/v1/admin/admins/{id}/status', 'patch', adminStatusInput],
    ['/api/v1/admin/admins/{id}/verification', 'post', z.object({}).strict()],
    ['/api/v1/account/verify-email', 'post', z.object({ token: z.string().min(20).max(4096) }).strict()],
    ['/api/v1/workspaces', 'post', workspaceInput], ['/api/v1/workspaces/{id}', 'patch', workspaceInput],
    ['/api/v1/projects', 'post', projectInput], ['/api/v1/projects/{id}', 'patch', projectUpdate],
    ['/api/v1/projects/{id}/tracking', 'post', trackingInput], ['/api/v1/projects/{id}/runs', 'post', runInput],
    ['/api/v1/projects/{id}/schedule', 'post', scheduleInput], ['/api/v1/workspaces/{id}/invitations', 'post', inviteInput],
    ['/api/v1/switch/prepare', 'post', switchInput], ['/api/v1/switch/consume', 'post', z.object({ token: z.string().min(16).max(256) }).strict()],
    ['/api/v1/invitations/accept', 'post', z.object({ token: z.string().regex(/^[a-f0-9]{64}$/) }).strict()],
    ['/api/v1/workspaces/{id}/members/{userId}', 'patch', z.object({ role: roleSchema }).strict()],
    ['/api/v1/workspaces/{id}/entitlements', 'post', z.object({ product: productSchema, enabled: z.boolean() }).strict()]
  ] as const;
  for (const [path, method, contract] of requests) {
    const operation = document.paths[path]?.[method]; if (!operation) continue;
    const json = z.toJSONSchema(contract, { io: 'input', unrepresentable: 'any', target: 'openapi-3.0' });
    operation.requestBody = { required: true, content: { [path.endsWith('/switch/consume') ? 'application/x-www-form-urlencoded' : 'application/json']: { schema: json as SchemaObject } } };
    operation.security = path === '/api/v1/account/verify-email' ? [] : [{ cookie: [] }];
    operation.parameters = [...(operation.parameters ?? []), { name: 'x-csrf-token', in: 'header', required: !path.endsWith('/switch/consume'), schema: { type: 'string' }, description: 'Signed token returned by GET /api/v1/csrf; matching HttpOnly cookie and exact Origin required.' }];
  }
  document.components ??= {}; document.components.schemas ??= {};
  document.components.schemas.PublicUser = z.toJSONSchema(publicUser, { target: 'openapi-3.0' }) as SchemaObject;
  document.components.schemas.Error = { type: 'object', required: ['error'], properties: { error: { type: 'string' } } };
  const session = document.paths['/api/v1/session']?.get;
  if (session) session.responses['200'] = { description: 'Verified user; no password/session token', content: { 'application/json': { schema: { $ref: '#/components/schemas/PublicUser' } } } };
  return document;
}
