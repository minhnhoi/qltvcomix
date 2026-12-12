import { beforeAll, beforeEach, afterAll, describe, it, expect } from 'vitest';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';

let replica: MongoMemoryReplSet, app: any, models: typeof import('./models.js');
let token: string, book: any;
const headers = { 'X-Requested-With': 'COMIX', Origin: 'http://127.0.0.1:5173' };
const preserved = {
  hidden: false, language: 'vi', introduction: 'An introduction that must survive a partial update.',
  featured: true, format: 'Book', publisher: 'Fixture publisher', artist: 'Fixture artist',
  previewPages: 2, status: 'ongoing'
};

beforeAll(async () => {
  const systemBinary = 'C:/Program Files/MongoDB/Server/8.2/bin/mongod.exe';
  process.env.MONGOMS_SYSTEM_BINARY_VERSION_CHECK = 'false';
  replica = await MongoMemoryReplSet.create({ binary: existsSync(systemBinary) ? { systemBinary } : {}, replSet: { count: 1, storageEngine: 'wiredTiger' } });
  const { connect, config } = await import('./config.js');
  await connect(replica.getUri('admin-routes-tests'));
  models = await import('./models.js');
  await Promise.all(models.models.map(model => model.init()));
  app = (await import('./app.js')).app;
  const user = await models.User.create({ name: 'Admin fixture', email: 'admin@fixture.invalid', passwordHash: 'unused', role: 'admin', verified: true });
  const session = await models.Session.create({ user: user._id, hash: randomUUID(), family: randomUUID(), expiresAt: new Date(Date.now() + 3600000) });
  token = jwt.sign({ sid: String(session._id) }, config.JWT_SECRET, { subject: String(user._id), issuer: 'comix', audience: 'web' });
});
beforeEach(async () => {
  book = await models.Book.create({
    title: 'Partial update fixture', slug: randomUUID(), author: 'Test author',
    cover: '/assets/test.webp', banner: '/assets/test.webp', genres: ['Test'],
    description: 'An isolated external catalog fixture.', price: 20000, days: 14,
    refundRate: .7, penaltyRate: .2, access: 'external', ...preserved,
    license: { name: 'Test license', url: 'https://example.com/license', source: 'https://example.com', attribution: 'Isolated catalog fixture', verified: true }
  });
});
afterAll(async () => { await mongoose.disconnect(); await replica?.stop(); });

const patch = (body: unknown) => request(app).patch(`/api/admin/books/${book._id}`).set(headers).auth(token, { type: 'bearer' }).send(body);

describe('Admin book partial updates', () => {
  it('changes only a supplied price and preserves every omitted defaulted field', async () => {
    const response = await patch({ price: 45000 });
    expect(response.status).toBe(200);
    expect(response.body.data).toMatchObject({ price: 45000, ...preserved });
    expect(await models.Book.findById(book._id).lean()).toMatchObject({ price: 45000, ...preserved });
    const audit = await models.Audit.findOne({ action: 'book.update', target: String(book._id) });
    expect(JSON.parse(audit.detail)).toEqual({ price: 45000 });
  });

  it('accepts an empty patch without resetting any book fields', async () => {
    const response = await patch({});
    expect(response.status).toBe(200);
    expect(response.body.data).toMatchObject({ price: 20000, days: 14, refundRate: .7, penaltyRate: .2, ...preserved });
    expect(await models.Book.findById(book._id).lean()).toMatchObject({ price: 20000, ...preserved });
    const audit = await models.Audit.findOne({ action: 'book.update', target: String(book._id) });
    expect(JSON.parse(audit.detail)).toEqual({});
  });

  it('rejects unknown keys and invalid supplied values without updating or auditing the book', async () => {
    for (const body of [{ unknown: true }, { price: 45000, unknown: true }, { price: -1 }, { hidden: 'false' }]) {
      const response = await patch(body);
      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe('VALIDATION');
    }
    expect(await models.Book.findById(book._id).lean()).toMatchObject({ price: 20000, ...preserved });
    expect(await models.Audit.countDocuments({ action: 'book.update', target: String(book._id) })).toBe(0);
  });
});
