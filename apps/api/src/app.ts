import 'reflect-metadata';
import { Module, Catch, HttpException, type ExceptionFilter, type ArgumentsHost } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { SwaggerModule, DocumentBuilder } from '@nestjs/swagger';
import express, { type Request, type Response } from 'express';
import helmet from 'helmet';
import pino from 'pino';
import { Redis } from 'ioredis';
import { toNodeHandler } from 'better-auth/node';
import { ZodError } from 'zod';
import { createDatabase, type Database } from '../../../packages/database/src/index.js';
import { environment, type Environment } from '../../../packages/contracts/src/index.js';
import { Platform } from './platform.js';
import { PlatformController } from './controller.js';
import { WorkflowController } from './workflow-controller.js';
import { SearchConsoleController } from './search-console-controller.js';
import { CatalogController } from './catalog-controller.js';
import { ConnectionsController } from './connections-controller.js';
import { security } from './security.js';
import { addContracts } from './openapi.js';
import { verificationPreview } from './verification.js';
const logger = pino({ redact: ['password', 'token', 'cookie', 'authorization', '*.password', '*.token', '*.cookie', '*.authorization'] });
@Catch()
class SafeErrors implements ExceptionFilter {
  catch(error: unknown, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse<Response>();
    const parserStatus = (error as { status?: number })?.status;
    const status = error instanceof ZodError ? 400 : error instanceof HttpException ? error.getStatus() : [400, 413, 415].includes(parserStatus ?? 0) ? parserStatus! : (error as { code?: string })?.code === 'P2002' ? 409 : 500;
    const message = error instanceof ZodError ? error.issues.map(x => x.message).join('; ') : error instanceof HttpException ? error.message : status === 409 ? 'Record already exists' : 'Request could not be completed';
    if (status === 500) logger.error({ event: 'request_failed', errorType: error instanceof Error ? error.name : 'unknown' });
    const details = error instanceof HttpException ? error.getResponse() : null;
    const code = details && typeof details === 'object' && 'code' in details && typeof details.code === 'string' && /^[A-Z0-9_]{1,80}$/.test(details.code) ? details.code : undefined;
    const wait = details && typeof details === 'object' && 'retryAfterSeconds' in details && typeof details.retryAfterSeconds === 'number' ? Math.max(1, Math.min(3600, Math.ceil(details.retryAfterSeconds))) : status === 429 ? 60 : undefined;
    if (wait) res.setHeader('Retry-After', String(wait));
    res.status(status).json({ error: message, ...(code ? { code } : {}) });
  }
}
export async function createApplication(env: Environment = environment.parse(process.env), database?: Database) {
  const db = database ?? createDatabase(env.DATABASE_URL);
  const redis = new Redis(env.REDIS_URL, { maxRetriesPerRequest: 1, connectTimeout: 5000, enableOfflineQueue: false });
  redis.on('error', () => logger.warn({ event: 'redis_unavailable' }));
  const platform = new Platform(db, env);
  const health = async () => {
    let database = 'unavailable', redisState = 'unavailable', worker = 'unavailable';
    try { await db.$queryRaw`SELECT 1`; database = 'ok'; } catch { /* Report each dependency independently. */ }
    try { await redis.ping(); redisState = 'ok'; worker = await redis.get(`${env.QUEUE_PREFIX}:heartbeat`) ? 'ok' : 'unavailable'; } catch { /* No external provider health probe is made. */ }
    return { database, redis: redisState, worker };
  };
  @Module({ controllers: [PlatformController,WorkflowController,SearchConsoleController,CatalogController,ConnectionsController], providers: [{ provide: Platform, useValue: platform }, { provide: 'CONNECTION_HEALTH', useValue: health }] }) class AppModule {}
  const app = await NestFactory.create(AppModule, { bodyParser: false, logger: false });
  app.use(helmet({ referrerPolicy: { policy: 'same-origin' } }));
  app.use(security(env));
  app.use(async (req: Request, res: Response, next: () => void) => {
    // A link scanner/HEAD request must never consume an email verification token.
    if (['GET', 'HEAD'].includes(req.method) && req.path === '/api/auth/verify-email') {
      const preview = verificationPreview(req.originalUrl, res.locals.externalOrigin as string);
      res.redirect(303, preview.href); return;
    }
    if (['POST', 'PATCH'].includes(req.method) && (req.path.startsWith('/api/auth/') || req.path.startsWith('/api/v1/admin/') || req.path.includes('/tools/runs')||req.path.includes('/search-console')||req.path === '/api/v1/account/verify-email')) {
      try {
        const key = `${env.QUEUE_PREFIX}:auth-rate:${req.get('x-expert-client-ip') ?? req.ip ?? 'local'}:${Math.floor(Date.now() / 60000)}`;
        const n = await redis.incr(key); if (n === 1) await redis.expire(key, 120);
        if (n > (env.NODE_ENV === 'production' ? 30 : 150)) { res.setHeader('Retry-After', String(Math.max(1, Math.ceil((60000 - Date.now() % 60000) / 1000)))); res.status(429).json({ error: 'Too many requests. Wait before retrying.', code: 'RATE_LIMITED' }); return; }
      } catch { res.status(503).json({ error: 'Authentication temporarily unavailable' }); return; }
    }
    if (req.path.startsWith('/api/auth/')) {
      if (req.path.includes('/one-time-token/')) { res.status(404).json({ error: 'Not found' }); return; }
      await toNodeHandler(platform.auth(res.locals.externalOrigin as string))(req, res); return;
    }
    next();
  });
  app.use(express.json({ limit: '256kb' })); app.use(express.urlencoded({ extended: false, limit: '8kb' }));
  app.use('/api/v1/health/ready', async (_req: Request, res: Response) => {
    try { await db.$queryRaw`SELECT 1`; await redis.ping(); if (!await redis.get(`${env.QUEUE_PREFIX}:heartbeat`)) { res.status(503).json({ status: 'unavailable', worker: 'unavailable' }); return; } res.json({ status: 'ready', database: 'ok', redis: 'ok', worker: 'ok' }); }
    catch { res.status(503).json({ status: 'unavailable' }); }
  });
  app.useGlobalFilters(new SafeErrors());
  const document = addContracts(SwaggerModule.createDocument(app, new DocumentBuilder().setTitle('iTSoftExpert Search Intelligence').setVersion('1.0.0-rc.1').addCookieAuth('expert.session_token').build()));
  SwaggerModule.setup('api/docs', app, document);
  await app.init();
  const close = async () => { await app.close(); await redis.quit(); if (!database) await db.$disconnect(); };
  return { app, db, redis, platform, close };
}
