import { environment } from '../../../packages/contracts/src/index.js';
import { startWorker } from './worker.js';
const runtime = await startWorker(environment.parse(process.env));
console.log(JSON.stringify({ event: 'worker_started' }));
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, async () => { await runtime.close(); process.exit(0); });
