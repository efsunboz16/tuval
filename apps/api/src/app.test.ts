import { createRoute, z } from '@hono/zod-openapi';
import type { ErrorBody } from '@tuval/shared';
import { HTTPException } from 'hono/http-exception';
import { afterAll, describe, expect, it } from 'vitest';

import { createApp } from './app';
import { env } from './env';
import { createPool, pingDb } from './db/client';
import { AppError } from './lib/errors';
import { createLogger } from './lib/logger';

const logger = createLogger({ level: 'silent', pretty: false });
const APP_URL = 'http://localhost:3000';

function buildApp(dbUp = true) {
  return createApp({
    logger,
    appUrl: APP_URL,
    pingDb: () => Promise.resolve(dbUp),
    authHandler: () => Promise.resolve(new Response(null, { status: 404 })),
  });
}

describe('GET /api/v1/health', () => {
  it('reports ok when the database answers', async () => {
    const res = await buildApp(true).request('/api/v1/health');
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, db: 'up' });
  });

  it('reports 503 when the database is unreachable', async () => {
    const res = await buildApp(false).request('/api/v1/health');
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ ok: false, db: 'down' });
  });
});

describe('health against the real database', () => {
  const pool = createPool(env.DATABASE_URL, logger);
  afterAll(() => pool.end());

  it('is up when docker compose postgres is running', async () => {
    const app = createApp({
      logger,
      appUrl: APP_URL,
      pingDb: () => pingDb(pool),
      authHandler: () => Promise.resolve(new Response(null, { status: 404 })),
    });
    const res = await app.request('/api/v1/health');
    expect(await res.json()).toEqual({ ok: true, db: 'up' });
  });

  it('is down, without throwing, when nothing listens on the port', async () => {
    const deadPool = createPool('postgres://tuval:tuval@127.0.0.1:1/tuval', logger);
    try {
      expect(await pingDb(deadPool)).toBe(false);
    } finally {
      await deadPool.end();
    }
  });
});

describe('error format', () => {
  it('returns NOT_FOUND for unknown routes', async () => {
    const res = await buildApp().request('/api/v1/does-not-exist');
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({
      error: { code: 'NOT_FOUND', message: 'Route not found', details: {} },
    });
  });

  it('serializes AppError with its code, status and details', async () => {
    const app = buildApp();
    app.get('/boom', () => {
      throw new AppError('FORBIDDEN', 'Not allowed', { action: 'club.update' });
    });
    const res = await app.request('/boom');
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({
      error: { code: 'FORBIDDEN', message: 'Not allowed', details: { action: 'club.update' } },
    });
  });

  it('maps framework HTTP exceptions to the same shape', async () => {
    const app = buildApp();
    app.get('/teapot', () => {
      throw new HTTPException(413, { message: 'Payload too large' });
    });
    const res = await app.request('/teapot');
    expect(res.status).toBe(413);
    expect(((await res.json()) as ErrorBody).error.code).toBe('VALIDATION_ERROR');
  });

  it('hides internals of unexpected errors', async () => {
    const app = buildApp();
    app.get('/crash', () => {
      throw new Error('connection string postgres://secret@host');
    });
    const res = await app.request('/crash');
    expect(res.status).toBe(500);
    const text = await res.text();
    expect(text).not.toContain('secret');
    expect(JSON.parse(text)).toEqual({
      error: { code: 'INTERNAL_ERROR', message: 'Something went wrong', details: {} },
    });
  });

  it('turns Zod validation failures into VALIDATION_ERROR with issue paths', async () => {
    const app = buildApp();
    const route = createRoute({
      method: 'get',
      path: '/echo',
      request: { query: z.object({ limit: z.coerce.number().int().max(48) }) },
      responses: { 200: { description: 'ok' } },
    });
    app.openapi(route, (c) => c.json({ limit: c.req.valid('query').limit }, 200));

    const res = await app.request('/echo?limit=500');
    expect(res.status).toBe(400);
    const body = (await res.json()) as ErrorBody;
    expect(body.error.code).toBe('VALIDATION_ERROR');
    expect(body.error.details).toMatchObject({ issues: [{ path: 'limit' }] });
  });
});

describe('middleware', () => {
  it('sets a request id and security headers on API responses', async () => {
    const res = await buildApp().request('/api/v1/health');
    expect(res.headers.get('x-request-id')).toBeTruthy();
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(res.headers.get('content-security-policy')).toContain("default-src 'none'");
  });

  it('allows CORS only for the web origin', async () => {
    const app = buildApp();
    const allowed = await app.request('/api/v1/health', { headers: { Origin: APP_URL } });
    expect(allowed.headers.get('access-control-allow-origin')).toBe(APP_URL);
    expect(allowed.headers.get('access-control-allow-credentials')).toBe('true');

    const denied = await app.request('/api/v1/health', {
      headers: { Origin: 'https://evil.example' },
    });
    expect(denied.headers.get('access-control-allow-origin')).toBeNull();
  });
});

describe('API documentation', () => {
  it('serves an OpenAPI 3.1 document that includes the health route', async () => {
    const res = await buildApp().request('/api/openapi.json');
    expect(res.status).toBe(200);
    const doc = (await res.json()) as { openapi: string; paths: Record<string, unknown> };
    expect(doc.openapi).toBe('3.1.0');
    expect(doc.paths).toHaveProperty('/api/v1/health');
  });

  it('serves the Scalar reference page', async () => {
    const res = await buildApp().request('/api/docs');
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/html');
    expect(await res.text()).toContain('/api/openapi.json');
  });
});
