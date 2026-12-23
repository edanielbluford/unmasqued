import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp, testConfig } from './create-test-app.js';
import { createTestDatabase, type TestDatabase } from './database/test-database.js';

describe('GET /api/health', () => {
  let database: TestDatabase;
  let app: NestExpressApplication;

  beforeAll(async () => {
    database = await createTestDatabase();
    app = await createTestApp(testConfig(database.url));
  });

  afterAll(async () => {
    await app?.close();
    await database?.drop();
  });

  it('reports that the API and its database are up', async () => {
    const response = await request(app.getHttpServer()).get('/api/health').expect(200);

    expect(response.body).toEqual({ status: 'ok', database: 'ok' });
    expect(response.headers['content-type']).toMatch(/^application\/json/);
    expect(response.headers['cache-control']).toBe('no-store');
  });

  it('does not advertise the server framework', async () => {
    const response = await request(app.getHttpServer()).get('/api/health');

    expect(response.headers['x-powered-by']).toBeUndefined();
  });

  it('serves routes only under the /api prefix', async () => {
    await request(app.getHttpServer()).get('/health').expect(404);
  });

  it('answers unknown API routes with a JSON 404', async () => {
    const response = await request(app.getHttpServer()).get('/api/no-such-route').expect(404);

    expect(response.body).toMatchObject({ statusCode: 404 });
  });
});

describe('GET /api/health without a database', () => {
  let app: NestExpressApplication;

  beforeAll(async () => {
    // Nothing listens on port 1, so every connection is refused at once.
    app = await createTestApp(testConfig('postgres://user:secret-password@127.0.0.1:1/none'));
  });

  afterAll(async () => {
    await app?.close();
  });

  it('answers 503 without revealing connection details', async () => {
    const response = await request(app.getHttpServer()).get('/api/health').expect(503);

    expect(response.body).toEqual({ status: 'error', database: 'unavailable' });
    expect(response.headers['cache-control']).toBe('no-store');
    expect(JSON.stringify(response.body)).not.toMatch(/secret-password|127\.0\.0\.1/);
  });
});
