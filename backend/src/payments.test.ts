import { beforeAll, beforeEach, afterAll, describe, it, expect, vi } from 'vitest';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { existsSync } from 'node:fs';
import { randomUUID } from 'node:crypto';

Object.assign(process.env, {
  NODE_ENV: 'test', JWT_SECRET: 'payos-integration-test-secret-'.repeat(3),
  MONGODB_URI: 'mongodb://127.0.0.1/test', DEMO_PAYMENTS: 'false',
  PAYOS_CLIENT_ID: 'test-client', PAYOS_API_KEY: 'test-api', PAYOS_CHECKSUM_KEY: 'test-checksum',
  CLIENT_ORIGIN: 'http://127.0.0.1:5173', CLIENT_URL: 'http://127.0.0.1:5173'
});

let replica: MongoMemoryReplSet, app: any, models: typeof import('./models.js');
let gateway: typeof import('./payos.js'), settings: typeof import('./config.js');
let user: any, token: string;
const headers = { 'X-Requested-With': 'COMIX', Origin: 'http://127.0.0.1:5173' };
const links = new Map<number, any>();
const topup = (amount = 100000, key = randomUUID()) => request(app).post('/api/wallet/topup').set(headers).auth(token, { type: 'bearer' }).send({ amount, key });
const check = (id: string) => request(app).get(`/api/wallet/orders/${id}`).auth(token, { type: 'bearer' });
const balance = async () => (await models.Wallet.findOne({ user: user._id })).balance;

beforeAll(async () => {
  const systemBinary = 'C:/Program Files/MongoDB/Server/8.2/bin/mongod.exe';
  process.env.MONGOMS_SYSTEM_BINARY_VERSION_CHECK = 'false';
  replica = await MongoMemoryReplSet.create({ binary: existsSync(systemBinary) ? { systemBinary } : {}, replSet: { count: 1 } });
  settings = await import('./config.js'); await settings.connect(replica.getUri('payos-tests'));
  models = await import('./models.js'); await Promise.all(models.models.map(model => model.init()));
  gateway = await import('./payos.js'); app = (await import('./app.js')).app;
});

beforeEach(async () => {
  vi.restoreAllMocks(); links.clear();
  Object.assign(settings.payosConfig, { PAYOS_CLIENT_ID: 'test-client', PAYOS_API_KEY: 'test-api', PAYOS_CHECKSUM_KEY: 'test-checksum' });
  settings.config.DEMO_PAYMENTS = 'false';
  user = await models.User.create({ name: 'Payment test', email: randomUUID() + '@example.com', passwordHash: 'unused', verified: true });
  await models.Wallet.create({ user: user._id });
  const session = await models.Session.create({ user: user._id, hash: randomUUID(), family: randomUUID(), expiresAt: new Date(Date.now() + 3600000) });
  token = jwt.sign({ sid: String(session._id) }, settings.config.JWT_SECRET, { subject: String(user._id), issuer: 'comix', audience: 'web' });
  vi.spyOn(gateway.paymentGateway, 'create').mockImplementation(async input => {
    const id = 'test-link-' + input.orderCode;
    links.set(input.orderCode, { id, orderCode: input.orderCode, amount: input.amount, amountPaid: 0, amountRemaining: input.amount, status: 'PENDING', transactions: [] });
    return { ...input, paymentLinkId: id, currency: 'VND', status: 'PENDING', bin: '970422', accountNumber: '123456', accountName: 'COMIX TEST', checkoutUrl: `https://pay.payos.vn/web/${id}`, qrCode: 'TEST-PAYMENT-QR' };
  });
  vi.spyOn(gateway.paymentGateway, 'get').mockImplementation(async code => {
    const link = links.get(code); if (!link) throw new Error('Unknown test order'); return { ...link };
  });
  vi.spyOn(gateway.paymentGateway, 'cancel').mockImplementation(async code => {
    const link = links.get(code)!;
    if (link.status !== 'PAID') link.status = 'CANCELLED';
    return { ...link };
  });
});

afterAll(async () => { vi.restoreAllMocks(); await mongoose.disconnect(); await replica?.stop(); });

async function signedWebhook(order: any, overrides: Record<string, unknown> = {}) {
  const data = {
    orderCode: order.orderCode, amount: order.amount, description: 'COMIX', accountNumber: '123456',
    reference: 'TX-' + order.orderCode, transactionDateTime: '2026-12-09 20:00:00', currency: 'VND',
    paymentLinkId: 'test-link-' + order.orderCode, code: '00', desc: 'Success', ...overrides
  };
  return { code: '00', desc: 'success', success: true, data,
    signature: await gateway.getPayOS().crypto.createSignatureFromObj(data, settings.payosConfig.PAYOS_CHECKSUM_KEY) };
}

describe('PayOS wallet payments', () => {
  it('creates an unpaid order with QR; keeps keys and secrets out of the response', async () => {
    const response = await topup(125678);
    expect(response.status).toBe(200); expect(response.body.data.status).toBe('pending');
    expect(response.body.data.qrImage).toMatch(/^data:image\/png;base64,/);
    expect(response.body.data).not.toHaveProperty('key'); expect(await balance()).toBe(0);
    expect(await models.Transaction.countDocuments({ user: user._id })).toBe(0);
    expect(vi.mocked(gateway.paymentGateway.create).mock.calls[0][0]).toMatchObject({ amount: 125678, returnUrl: expect.stringContaining('/account/wallet?payment=') });
  });

  it('reuses one order on concurrent creates and rejects reuse with a different amount', async () => {
    const responses = await Promise.all(Array.from({ length: 4 }, () => topup(100000, 'same-payment-key')));
    expect(responses.map(response => response.status)).toEqual([200, 200, 200, 200]);
    expect(new Set(responses.map(response => response.body.data._id)).size).toBe(1);
    expect(await models.PaymentOrder.countDocuments({ user: user._id })).toBe(1);
    expect((await topup(200000, 'same-payment-key')).status).toBe(409); expect(await balance()).toBe(0);
  });

  it('credits once across repeated signed callbacks and concurrent browser checks', async () => {
    const order = (await topup()).body.data;
    Object.assign(links.get(order.orderCode), { status: 'PAID', amountPaid: order.amount, amountRemaining: 0 });
    const body = await signedWebhook(order);
    const responses = await Promise.all([
      ...Array.from({ length: 4 }, () => request(app).post('/api/payments/payos/webhook').send(body)),
      ...Array.from({ length: 4 }, () => check(order._id))
    ]);
    expect(responses.every(response => response.status === 200)).toBe(true);
    expect(await balance()).toBe(100000);
    expect(await models.Transaction.countDocuments({ user: user._id, type: 'topup', demo: false })).toBe(1);
    expect(await models.Notification.countDocuments({ user: user._id })).toBe(1);
  });

  it('rejects a tampered signature without browser CSRF headers and never credits it', async () => {
    const order = (await topup()).body.data, body = await signedWebhook(order);
    body.data.amount = 500000;
    const response = await request(app).post('/api/payments/payos/webhook').send(body);
    expect(response.status).toBe(400); expect(await balance()).toBe(0);
  });

  it('does not trust a success return URL or unsigned envelope fields', async () => {
    const order = (await topup()).body.data;
    expect((await check(order._id).query({ status: 'PAID', success: 'true', amount: 5000000 })).body.data.status).toBe('pending');
    const body = await signedWebhook(order, { code: '01' });
    expect((await request(app).post('/api/payments/payos/webhook').send(body)).status).toBe(200);
    expect(await balance()).toBe(0);
  });

  it('uses signed data even if unsigned success/code say failure', async () => {
    const order = (await topup()).body.data;
    Object.assign(links.get(order.orderCode), { status: 'PAID', amountPaid: order.amount });
    const body = await signedWebhook(order); body.success = false; body.code = '01';
    expect((await request(app).post('/api/payments/payos/webhook').send(body)).status).toBe(200);
    expect(await balance()).toBe(order.amount);
  });

  it('blocks access and cancellation from another account', async () => {
    const order = (await topup()).body.data;
    await models.PaymentOrder.updateOne({ _id: order._id }, { $set: { user: new mongoose.Types.ObjectId() } });
    expect((await check(order._id)).status).toBe(404);
    expect((await request(app).post(`/api/wallet/orders/${order._id}/cancel`).set(headers).auth(token, { type: 'bearer' }).send({})).status).toBe(404);
  });

  it('checks authoritative amount and link identity before crediting', async () => {
    const order = (await topup()).body.data;
    Object.assign(links.get(order.orderCode), { status: 'PAID', amountPaid: order.amount, amount: 1 });
    expect((await check(order._id)).status).toBe(409); expect(await balance()).toBe(0);
    expect((await request(app).post('/api/payments/payos/webhook').send(await signedWebhook(order, { paymentLinkId: 'wrong-link' }))).status).toBe(409);
  });

  it('keeps underpaid orders pending, then credits the order amount after full payment', async () => {
    const order = (await topup()).body.data;
    Object.assign(links.get(order.orderCode), { status: 'UNDERPAID', amountPaid: 50000 });
    expect((await request(app).post('/api/payments/payos/webhook').send(await signedWebhook(order, { amount: 50000 }))).status).toBe(200);
    expect(await balance()).toBe(0);
    Object.assign(links.get(order.orderCode), { status: 'PAID', amountPaid: 110000 });
    await request(app).post('/api/payments/payos/webhook').send(await signedWebhook(order, { amount: 60000 }));
    expect(await balance()).toBe(100000);
  });

  it('cancels and expires orders without increasing the balance', async () => {
    const order = (await topup()).body.data;
    const cancelled = await request(app).post(`/api/wallet/orders/${order._id}/cancel`).set(headers).auth(token, { type: 'bearer' }).send({});
    expect(cancelled.body.data.status).toBe('cancelled');
    const second = (await topup()).body.data; links.get(second.orderCode).status = 'EXPIRED';
    expect((await check(second._id)).body.data.status).toBe('expired'); expect(await balance()).toBe(0);
  });

  it('settles a payment that wins a race with cancellation', async () => {
    const order = (await topup()).body.data;
    Object.assign(links.get(order.orderCode), { status: 'PAID', amountPaid: order.amount });
    const response = await request(app).post(`/api/wallet/orders/${order._id}/cancel`).set(headers).auth(token, { type: 'bearer' }).send({});
    expect(response.body.data.status).toBe('completed'); expect(await balance()).toBe(100000);
  });

  it('recovers the same remote order when the create response is lost', async () => {
    const original = vi.mocked(gateway.paymentGateway.create).getMockImplementation()!;
    vi.mocked(gateway.paymentGateway.create).mockImplementationOnce(async input => { await original(input); throw new Error('Connection lost'); });
    const response = await topup(100000, 'recover-payment-key');
    expect(response.status).toBe(200); expect(response.body.data.checkoutUrl).toContain('pay.payos.vn');
    expect((await topup(100000, 'recover-payment-key')).body.data._id).toBe(response.body.data._id);
    expect(await balance()).toBe(0);
  });

  it('never silently falls back to demo on a provider error or partial configuration', async () => {
    settings.config.DEMO_PAYMENTS = 'true';
    vi.mocked(gateway.paymentGateway.create).mockRejectedValue(new Error('Offline'));
    expect((await topup()).status).toBe(502); expect(await balance()).toBe(0);
    settings.payosConfig.PAYOS_API_KEY = '';
    expect((await topup()).status).toBe(503); expect(await balance()).toBe(0);
  });

  it('rejects invalid amounts and unverified users before creating a remote payment', async () => {
    for (const amount of [9999, 5000001, 10000.5, '100000']) expect((await topup(amount as number)).status).toBe(400);
    await models.User.updateOne({ _id: user._id }, { $set: { verified: false } });
    expect((await topup()).status).toBe(403); expect(gateway.paymentGateway.create).not.toHaveBeenCalled();
  });

  it('supports hash-router callback URLs and acknowledges the signed PayOS registration sample', async () => {
    settings.config.CLIENT_URL = 'http://127.0.0.1:5173/comix/#/';
    try {
      const order = (await topup()).body.data;
      expect(vi.mocked(gateway.paymentGateway.create).mock.calls[0][0].returnUrl).toContain('/comix/#/account/wallet?payment=');
      const sample = await signedWebhook({ ...order, orderCode: 123, amount: 3000 });
      expect((await request(app).post('/api/payments/payos/webhook').send(sample)).status).toBe(200);
      expect(await balance()).toBe(0);
    } finally { settings.config.CLIENT_URL = settings.config.CLIENT_ORIGIN; }
  });

  it('spends the paid wallet on a purchase with demo disabled', async () => {
    const order = (await topup()).body.data;
    Object.assign(links.get(order.orderCode), { status: 'PAID', amountPaid: order.amount });
    await check(order._id);
    const book = await models.Book.create({ title: 'Payment purchase fixture', slug: randomUUID(), author: 'Test', cover: '/test.webp', banner: '/test.webp', description: 'Isolated fixture', genres: ['Test'], access: 'rentable', hidden: false, price: 30000, license: { verified: true } });
    const response = await request(app).post('/api/purchases').set(headers).auth(token, { type: 'bearer' }).send({ book: String(book._id), key: randomUUID() });
    expect(response.status).toBe(201); expect(response.body.data.demo).toBe(false);
    expect(await balance()).toBe(70000);
    expect((await models.Transaction.findOne({ user: user._id, type: 'purchase' })).demo).toBe(false);
  });
});
