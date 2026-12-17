import { betterAuth } from 'better-auth';
import { prismaAdapter } from '@better-auth/prisma-adapter';
import { oneTimeToken } from 'better-auth/plugins/one-time-token';
import { openAPI } from 'better-auth/plugins';
import { createAuthMiddleware, APIError, getSessionFromCtx, isAPIError } from 'better-auth/api';
import { setSessionCookie } from 'better-auth/cookies';
import { hashPassword, verifyPassword } from 'better-auth/crypto';
import { scrypt as nodeScrypt, timingSafeEqual, createHash } from 'node:crypto';
import { promisify } from 'node:util';
import nodemailer from 'nodemailer';
import type { Database } from '../../../packages/database/src/index.js';
import type { Environment } from '../../../packages/contracts/src/index.js';
import { verificationPreview } from './verification.js';
const scrypt = promisify(nodeScrypt);
export async function verifyCompatiblePassword({ password, hash }: { password: string; hash: string }) {
  // Imported v0.4 hashes used a hexadecimal salt and Node's default scrypt parameters.
  if (hash.startsWith('legacy-scrypt$')) {
    const [salt, encoded] = hash.slice(14).split(':');
    if (!salt || !encoded || !/^[a-f0-9]{32}$/.test(salt) || !/^[a-f0-9]{128}$/.test(encoded)) return false;
    const actual = await scrypt(password, salt, 64) as Buffer;
    return timingSafeEqual(actual, Buffer.from(encoded, 'hex'));
  }
  try { return await verifyPassword({ password, hash }); } catch { return false; }
}
export function createAuth(db: Database, env: Environment, origin: string) {
  const digest = (value: string) => createHash('sha256').update(value).digest('hex');
  const transport = nodemailer.createTransport({ host: env.SMTP_HOST, port: env.SMTP_PORT, secure: env.SMTP_SECURE === 'true', ...(env.SMTP_USER ? { auth: { user: env.SMTP_USER, pass: env.SMTP_PASSWORD } } : {}), ...(env.NODE_ENV === 'production' ? { requireTLS: true } : {}) });
  const mail = async (email: string, subject: string, url: string) => { await transport.sendMail({ from: env.MAIL_FROM, to: email, subject, text: `${subject}\n\n${url}\n\nIf you did not request this, ignore this message.` }); };
  return betterAuth({
    appName: 'iTSoftExpert Search Intelligence', baseURL: origin, basePath: '/api/auth', secret: env.BETTER_AUTH_SECRET,
    database: prismaAdapter(db, { provider: 'postgresql', transaction: true }),
    trustedOrigins: [env.AUDIT_ORIGIN, env.VISIBILITY_ORIGIN],
    emailAndPassword: {
      enabled: true, disableSignUp: true, requireEmailVerification: true, minPasswordLength: 12, maxPasswordLength: 128,
      password: { hash: hashPassword, verify: verifyCompatiblePassword },
      revokeSessionsOnPasswordReset: true, resetPasswordTokenExpiresIn: 3600,
      sendResetPassword: async ({ user, url, token }) => {
        await db.passwordResetToken.create({ data: { hash: digest(token), userId: user.id, expiresAt: new Date(Date.now() + 3600000) } });
        await mail(user.email, 'Reset your password', url);
      },
      onPasswordReset: async ({ user }) => {
        await db.$transaction(async tx => {
          await tx.passwordResetToken.updateMany({ where: { userId: user.id, usedAt: null }, data: { usedAt: new Date() } });
          await tx.user.update({ where: { id: user.id }, data: { mustChangePassword: false } });
          await tx.auditLog.create({ data: { actorId: user.id, action: 'password_reset_completed', subject: user.id } });
        });
      }
    },
    emailVerification: { sendOnSignUp: true, sendOnSignIn: true, expiresIn: 86400, autoSignInAfterVerification: false, sendVerificationEmail: async ({ user, url, token }) => {
      await db.$transaction(async tx => { await tx.emailVerificationToken.deleteMany({ where: { userId: user.id } }); await tx.emailVerificationToken.create({ data: { hash: digest(token), userId: user.id, expiresAt: new Date(Date.now() + 86400000) } }); });
      await mail(user.email, 'Verify your email', verificationPreview(url, origin).href);
    } },
    hooks: { before: createAuthMiddleware(async ctx => {
      if (ctx.path.startsWith('/sign-up')) throw new APIError('FORBIDDEN', { message: 'Public signup is disabled. Ask your super admin to create your account.' });
      // These protected auth routes also enforce the account restrictions used by the application API.
      if (['/change-password', '/update-user', '/delete-user', '/list-sessions', '/revoke-session', '/revoke-sessions', '/revoke-other-sessions'].includes(ctx.path)) {
        const session = await getSessionFromCtx(ctx);
        if (session) {
          const user = await db.user.findUnique({ where: { id: session.user.id } });
          if (!user || user.accountDisabled) throw new APIError('FORBIDDEN', { message: 'This account is disabled. Contact your super admin.' });
          if (user.mustChangePassword && ctx.path !== '/change-password') throw new APIError('FORBIDDEN', { message: 'Set your own password before continuing.' });
          if (user.mustChangePassword && ctx.body?.currentPassword === ctx.body?.newPassword) throw new APIError('BAD_REQUEST', { message: 'Choose a different password from your temporary password.' });
        }
      }
      if (ctx.path === '/verify-email') {
        const token = ctx.query?.token;
        if (typeof token !== 'string') throw new APIError('BAD_REQUEST', { message: 'Invalid or expired verification link' });
        const claimed = await db.emailVerificationToken.updateMany({ where: { hash: digest(token), expiresAt: { gt: new Date() }, usedAt: null }, data: { usedAt: new Date() } });
        if (claimed.count !== 1) throw new APIError('BAD_REQUEST', { message: 'Invalid or expired verification link' });
      }
    }), after: createAuthMiddleware(async ctx => {
      if (ctx.path !== '/change-password' || isAPIError(ctx.context.returned) || !ctx.context.session) return;
      const result = ctx.context.returned as { user?: { id?: string } } | undefined;
      if (result?.user?.id !== ctx.context.session.user.id) return;
      const userId = result.user.id;
      await db.$transaction(async tx => {
        const user = await tx.user.findUnique({ where: { id: userId } });
        if (!user?.mustChangePassword) return;
        // A concurrent super-admin reset must not be cleared by an older password change.
        const account = await tx.account.findUnique({ where: { providerId_accountId: { providerId: 'credential', accountId: userId } } });
        if (!account?.password || typeof ctx.body?.newPassword !== 'string' || !await verifyCompatiblePassword({ password: ctx.body.newPassword, hash: account.password })) return;
        await tx.user.update({ where: { id: userId }, data: { mustChangePassword: false } });
        await tx.session.deleteMany({ where: { userId } });
        await tx.auditLog.create({ data: { actorId: userId, action: user.platformRole === 'user' ? 'user_password_setup_completed' : 'admin_password_setup_completed', subject: userId } });
      });
    }) },
    databaseHooks: { session: { create: { before: async session => {
      const user = await db.user.findUnique({ where: { id: session.userId }, select: { accountDisabled: true } });
      if (!user || user.accountDisabled) throw new APIError('FORBIDDEN', { message: 'This account is disabled. Contact your super admin.' });
    } } } },
    user: { additionalFields: {
      platformAdmin: { type: 'boolean', defaultValue: false, input: false },
      platformRole: { type: ['user', 'admin', 'super_admin'], defaultValue: 'user', input: false },
      accountDisabled: { type: 'boolean', defaultValue: false, input: false },
      mustChangePassword: { type: 'boolean', defaultValue: false, input: false }
    } },
    session: { expiresIn: 604800, updateAge: 86400, freshAge: 3600, cookieCache: { enabled: false } },
    rateLimit: { enabled: true, window: 60, max: 20 },
    advanced: { cookiePrefix: 'expert', useSecureCookies: env.NODE_ENV === 'production', defaultCookieAttributes: { httpOnly: true, secure: env.NODE_ENV === 'production', sameSite: 'lax', path: '/' }, crossSubDomainCookies: { enabled: false }, ipAddress: { ipAddressHeaders: ['x-expert-client-ip'] } },
    plugins: [oneTimeToken({ expiresIn: 1, disableClientRequest: true, storeToken: 'hashed' }), {
      id: 'host-session-rotation', hooks: { after: [{ matcher: ctx => ctx.path === '/one-time-token/verify', handler: createAuthMiddleware(async ctx => {
        const source = ctx.context.newSession;
        if (source) {
          const session = await ctx.context.internalAdapter.createSession(source.user.id);
          if (!session) throw new Error('Session creation failed');
          await setSessionCookie(ctx, { session, user: source.user });
        }
      }) }] }
    }, openAPI()],
    logger: { disabled: true }
  });
}
export type Auth = ReturnType<typeof createAuth>;
