import { createApplication } from './app.js';
import { environment } from '../../../packages/contracts/src/index.js';
const env = environment.parse(process.env);
const application = await createApplication(env);
await application.app.listen(env.API_PORT, process.env.API_BIND ?? '127.0.0.1');
console.log(JSON.stringify({ event: 'api_started', port: env.API_PORT }));
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, async () => { await application.close(); process.exit(0); });
