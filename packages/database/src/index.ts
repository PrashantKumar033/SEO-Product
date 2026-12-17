import { PrismaClient, Prisma } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
export { Prisma, PrismaClient };
export type Database = PrismaClient;
export type Transaction = Prisma.TransactionClient;
export function createDatabase(url = process.env.DATABASE_URL) {
  if (!url) throw new Error('DATABASE_URL is required');
  return new PrismaClient({ adapter: new PrismaPg({ connectionString: url, max: 10, connectionTimeoutMillis: 5000 }) });
}
export async function seed(db: Database) {
  await db.$transaction(async tx => {
    for (const [code, name] of [['audit', 'ExpertAudit AI'], ['visibility', 'ExpertVisibility AI']] as const)
      await tx.product.upsert({ where: { code }, create: { code, name }, update: { name } });
    for (const [code, auditLimit, visibilityLimit, pageLimit] of [['free', 5, 5, 5], ['starter', 30, 60, 10], ['professional', 100, 300, 20], ['agency', 300, 1000, 20]] as const)
      await tx.plan.upsert({ where: { code }, create: { code, displayName: code, auditLimit, visibilityLimit, pageLimit,projectLimit:code==='free'?10:code==='starter'?25:code==='professional'?100:500,contentLimit:auditLimit,rankingLimit:code==='free'?0:auditLimit,searchConsoleLimit:code==='free'?10:code==='starter'?100:code==='professional'?500:2000 }, update: {} });
  });
}
