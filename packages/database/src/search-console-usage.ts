import type { Database } from './index.js';
import { settleUsage } from './usage.js';
export const searchConsoleCreditPolicy = 'One workspace credit is reserved per performance report, sitemap refresh or recorded URL inspection. A performance report may make multiple Google API requests. Saving a usable report charges the credit; failed or interrupted checks release it. Connection setup and property discovery do not use workspace credits. Shared provider budgets remain separate and are not refunded.';
export async function releaseInterruptedSearchConsole(db: Database, before = new Date(Date.now() - 600000)) {
  for (const row of await db.searchConsoleOperation.findMany({ where: { status: 'running', createdAt: { lt: before } }, take: 25, orderBy: { createdAt: 'asc' } })) {
    await db.$transaction(async tx => {
      const claimed = await tx.searchConsoleOperation.updateMany({ where: { id: row.id, status: 'running', createdAt: { lt: before } }, data: { status: 'failed', errorCode: 'INTERRUPTED', finishedAt: new Date() } });
      if (claimed.count) await settleUsage(tx, row.id, 'released', 'Interrupted Search Console check; no usable report was saved');
    });
  }
}
