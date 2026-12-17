import { cpSync, existsSync } from 'node:fs';
const root = 'apps/web/.next';
if (!existsSync(`${root}/standalone/apps/web/server.js`)) throw new Error('Next standalone build is missing');
cpSync(`${root}/static`, `${root}/standalone/apps/web/.next/static`, { recursive: true });
console.log('Next standalone assets packaged.');
