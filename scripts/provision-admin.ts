import { createDatabase } from '../packages/database/src/index.js';
import { bootstrapSuperAdmin } from '../apps/api/src/staff.js';
const email = process.argv[2]?.trim().toLowerCase();
if (!email || !email.includes('@')) throw new Error('Pass the email of an existing verified account. No password or default administrator is created.');
const db = createDatabase();
try {
  await bootstrapSuperAdmin(db, email);
  console.log('First super admin configured; existing sessions revoked. Sign in again using your existing password. Create admins from /admin.');
} finally { await db.$disconnect(); }
