import { randomBytes } from 'node:crypto';
import { mkdirSync, writeFileSync, unlinkSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { createDatabase } from '../packages/database/src/index.js';
import { issueSuperAdminCredentials, createFirstSuperAdmin } from '../apps/api/src/staff.js';
import { createAuth } from '../apps/api/src/auth.js';
import { environment } from '../packages/contracts/src/index.js';

const email = process.argv[2]?.trim().toLowerCase();
if (!email || !email.includes('@')) throw new Error('Pass the existing verified super admin email. The password is generated privately, never accepted as a command argument.');
const createName = process.argv[3] === '--create' ? process.argv[4] : undefined;
if (process.argv.length > 3 && !(process.argv.length === 5 && createName)) throw new Error('Use: superadmin:credentials -- email [--create "Full name"]. Use --create only on a fresh installation with no super admin.');
const directory = resolve('data/private-access');
mkdirSync(directory, { recursive: true, mode: 0o700 });
const file = join(directory, `super-admin-access-${new Date().toISOString().replace(/[:.]/g, '-')}-${randomBytes(4).toString('hex')}.txt`);
const temporaryPassword = `A!${randomBytes(24).toString('base64url')}`;
const db = createDatabase();
let fileCreated = false;
try {
  writeFileSync(file, `Super admin sign in: ${process.env.AUDIT_ORIGIN ?? 'http://127.0.0.1:3100'}/admin/login\nEmail: ${email}\nTemporary password: ${temporaryPassword}\n\n${createName ? 'Verify your email before signing in. If needed, use Resend verification email on the admin sign-in page. ' : 'Previous sessions and reset links are revoked. '}Choose your own password at first sign in. Keep this file private and delete it after setup.\n`, { flag: 'wx', mode: 0o600 });
  fileCreated = true;
  if (process.platform === 'win32') {
    const identity = spawnSync('whoami.exe', [], { encoding: 'utf8', windowsHide: true });
    if (identity.status !== 0 || !identity.stdout.trim()) throw new Error('Could not determine the current Windows account');
    const restricted = spawnSync('icacls.exe', [file, '/inheritance:r', '/grant:r', `${identity.stdout.trim()}:(F)`], { stdio: 'ignore', windowsHide: true });
    if (restricted.status !== 0) throw new Error('Could not restrict the credential file to the current Windows account');
  }
  let verificationEmailSent: boolean | undefined;
  if (createName) {
    await createFirstSuperAdmin(db, { email, name: createName, temporaryPassword });
    try {
      const env = environment.parse(process.env);
      await createAuth(db, env, env.AUDIT_ORIGIN).api.sendVerificationEmail({ body: { email, callbackURL: `${env.AUDIT_ORIGIN}/admin/login` } });
      verificationEmailSent = true;
    } catch { verificationEmailSent = false; }
  } else await issueSuperAdminCredentials(db, email, temporaryPassword);
  console.log(JSON.stringify({ email, credentialsFile: file, passwordSetupRequired: true, ...(createName ? { emailVerificationRequired: true, verificationEmailSent } : {}) }));
} catch (error) {
  if (fileCreated) try { unlinkSync(file); } catch { /* The newly created file was already removed. */ }
  throw error;
} finally { await db.$disconnect(); }
