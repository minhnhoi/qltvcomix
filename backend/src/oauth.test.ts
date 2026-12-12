import { beforeAll, afterAll, beforeEach, afterEach, describe, it, expect, vi } from 'vitest';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import request from 'supertest';
import { existsSync } from 'node:fs';
import { createHash, randomBytes } from 'node:crypto';

let replica: MongoMemoryReplSet, app: any, models: typeof import('./models.js'), config: typeof import('./config.js');
const headers = { 'X-Requested-With': 'COMIX', Origin: 'http://127.0.0.1:5173' };
const digest = (value: string) => createHash('sha256').update(value).digest('hex');
const bindingCookie = (response: any) => (response.headers['set-cookie'] as string[] | undefined)?.find(cookie => cookie.startsWith('comix_oauth_browser=')) || '';

beforeAll(async () => {
  const systemBinary = 'C:/Program Files/MongoDB/Server/8.2/bin/mongod.exe';
  process.env.MONGOMS_SYSTEM_BINARY_VERSION_CHECK = 'false';
  replica = await MongoMemoryReplSet.create({ binary: existsSync(systemBinary) ? { systemBinary } : {}, replSet: { count: 1, storageEngine: 'wiredTiger' } });
  config = await import('./config.js'); await config.connect(replica.getUri('oauth-tests'));
  models = await import('./models.js'); await Promise.all(models.models.map(model => model.init()));
  app = (await import('./app.js')).app;
});
beforeEach(async () => {
  await mongoose.connection.dropDatabase(); await Promise.all(models.models.map(model => model.init()));
  Object.assign(config.config, { GOOGLE_CLIENT_ID: '', GOOGLE_CLIENT_SECRET: '', FACEBOOK_APP_ID: '', FACEBOOK_APP_SECRET: '', NODE_ENV: 'test', SESSION_TRANSPORT: 'cookie' });
  const { authLimiter } = await import('./app.js');
  authLimiter.resetKey('::ffff:127.0.0.1'); authLimiter.resetKey('127.0.0.1');
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });
afterAll(async () => { await mongoose.disconnect(); await replica?.stop(); });

function json(body: unknown, status = 200) { return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }); }
function enableProviders() { Object.assign(config.config, { GOOGLE_CLIENT_ID: 'google-client', GOOGLE_CLIENT_SECRET: 'google-secret', FACEBOOK_APP_ID: 'facebook-app', FACEBOOK_APP_SECRET: 'facebook-secret' }); }
function mockProvider() {
  const fetch = vi.fn(async (input: any, _init?: any) => {
    const url = String(input);
    if (url.includes('oauth2.googleapis.com/token') || url.includes('oauth/access_token')) return json({ access_token: 'provider-access' });
    if (url.includes('openidconnect.googleapis.com')) return json({ sub: 'google-sub-1', email: 'reader@gmail.com', email_verified: true, name: 'Google Reader' });
    if (url.includes('graph.facebook.com')) return json({ id: 'facebook-sub-1', email: 'reader@gmail.com', name: 'Facebook Reader' });
    throw new Error('unexpected provider request');
  });
  vi.stubGlobal('fetch', fetch); return fetch;
}

describe('OAuth sign-in', () => {
  it('keeps providers hidden until configured and uses a same-origin safe return path', async () => {
    expect((await request(app).get('/api/auth/providers')).body.data).toEqual({ google: false, facebook: false });
    const unavailable = await request(app).get('/api/auth/google/start?next=https%3A%2F%2Fevil.example%2Fsteal');
    expect(unavailable.status).toBe(302); expect(unavailable.headers.location).toContain('oauth=unavailable'); expect(unavailable.headers.location).toContain('next=%2Faccount');
    expect(bindingCookie(unavailable)).toBe('');
  });

  it('uses Google PKCE, hashes the browser binding and exchanges a one-time code', async () => {
    enableProviders(); const fetch = mockProvider(), browser = request.agent(app);
    expect((await browser.get('/api/auth/providers')).body.data.google).toBe(true);
    const start = await browser.get('/api/auth/google/start?next=%2Faccount%2Fwallet');
    expect(start.status).toBe(302);
    const cookie = bindingCookie(start), secret = cookie.match(/^comix_oauth_browser=([a-f0-9]{64});/)?.[1];
    expect(secret).toBeTruthy(); expect(cookie).toContain('HttpOnly'); expect(cookie).toContain('Path=/api/auth'); expect(cookie).toContain('SameSite=Lax'); expect(cookie).not.toContain('; Secure');
    const authorization = new URL(start.headers.location);
    expect(authorization.origin).toBe('https://accounts.google.com'); expect(authorization.searchParams.get('code_challenge_method')).toBe('S256');
    expect(start.headers.location).not.toContain(secret);
    const callbackQuery = { state: authorization.searchParams.get('state'), code: 'provider-code' };
    const callback = await browser.get('/api/auth/google/callback').query(callbackQuery);
    expect(callback.status).toBe(302);
    const redirect = new URL(callback.headers.location), code = redirect.searchParams.get('oauth_code');
    expect(redirect.pathname).toBe('/login'); expect(redirect.searchParams.get('next')).toBe('/account/wallet'); expect(code).toMatch(/^[a-f0-9]{64}$/);
    const grant = await models.OAuthGrant.findOne().select('+browserHash');
    expect(grant.browserHash).toBe(digest(secret!)); expect(grant.tokenHash).toBe(digest(code!));
    expect(JSON.stringify(grant)).not.toContain(secret); expect(callback.headers.location).not.toContain(secret);
    const exchanged = await browser.post('/api/auth/exchange').set(headers).send({ code });
    expect(exchanged.status).toBe(200); expect(exchanged.body.data.user.email).toBe('reader@gmail.com'); expect(exchanged.body.data.user.verified).toBe(true);
    expect(exchanged.body.data.refreshToken).toBeUndefined(); expect(exchanged.headers['set-cookie'].some((value: string) => value.startsWith('comix_refresh='))).toBe(true);
    expect(JSON.stringify(exchanged.body)).not.toContain(secret); expect(JSON.stringify(exchanged.body)).not.toContain('provider-access');
    expect((await models.User.findOne({ email: 'reader@gmail.com' })).oauthProvider).toBe('google'); expect(await models.Wallet.countDocuments()).toBe(1);
    expect((await browser.post('/api/auth/exchange').set(headers).send({ code })).status).toBe(400);
    expect((await browser.get('/api/auth/google/callback').query(callbackQuery)).headers.location).toContain('oauth=state');
    expect(fetch).toHaveBeenCalledTimes(2);
    const options = fetch.mock.calls[0][1] as any;
    expect(options.method).toBe('POST'); expect(String(options.body)).toContain('code_verifier='); expect(String(options.body)).toContain('client_secret=google-secret');
  });

  it.each(['google', 'facebook'])('rejects %s callback and exchange in another browser without consuming the initiating flow', async provider => {
    enableProviders(); const fetch = mockProvider(), browser = request.agent(app), other = request.agent(app);
    const start = await browser.get(`/api/auth/${provider}/start?next=%2Faccount%2Fwallet`);
    const otherStart = await other.get(`/api/auth/${provider}/start`);
    expect(bindingCookie(start).split(';')[0]).not.toBe(bindingCookie(otherStart).split(';')[0]);
    const query = { state: new URL(start.headers.location).searchParams.get('state'), code: 'provider-code' };
    for (const client of [request(app), other]) {
      const denied = await client.get(`/api/auth/${provider}/callback`).query(query);
      expect(denied.headers.location).toContain('oauth=state');
    }
    const swapped = provider === 'google' ? 'facebook' : 'google';
    expect((await browser.get(`/api/auth/${swapped}/callback`).query(query)).headers.location).toContain('oauth=state');
    expect(fetch).not.toHaveBeenCalled(); expect(await models.User.countDocuments()).toBe(0);
    const callback = await browser.get(`/api/auth/${provider}/callback`).query(query);
    const code = new URL(callback.headers.location).searchParams.get('oauth_code'); expect(code).toMatch(/^[a-f0-9]{64}$/);
    for (const client of [request(app), other]) {
      const denied = await client.post('/api/auth/exchange').set(headers).send({ code });
      expect(denied.status).toBe(400); expect(denied.body.error.code).toBe('OAUTH_CODE_INVALID');
    }
    expect(await models.OAuthGrant.countDocuments()).toBe(1); expect(await models.Session.countDocuments()).toBe(0);
    const exchanges = await Promise.all([1, 2].map(() => browser.post('/api/auth/exchange').set(headers).send({ code })));
    expect(exchanges.map(response => response.status).sort()).toEqual([200, 400]);
    expect(await models.OAuthGrant.countDocuments()).toBe(0); expect(await models.Session.countDocuments()).toBe(1);
    expect((await browser.get(`/api/auth/${provider}/callback`).query(query)).headers.location).toContain('oauth=state');
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('expires callback state and never accepts it again after the clock is restored', async () => {
    enableProviders(); const fetch = mockProvider(), browser = request.agent(app);
    const start = await browser.get('/api/auth/google/start');
    const query = { state: new URL(start.headers.location).searchParams.get('state'), code: 'provider-code' };
    const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 10 * 60 * 1000 + 1);
    try { expect((await browser.get('/api/auth/google/callback').query(query)).headers.location).toContain('oauth=state'); }
    finally { clock.mockRestore(); }
    expect((await browser.get('/api/auth/google/callback').query(query)).headers.location).toContain('oauth=state');
    expect(fetch).not.toHaveBeenCalled(); expect(await models.OAuthGrant.countDocuments()).toBe(0);
  });

  it('rejects expired exchange grants even when the browser binding is correct', async () => {
    enableProviders(); mockProvider(); const browser = request.agent(app);
    const start = await browser.get('/api/auth/google/start');
    const callback = await browser.get('/api/auth/google/callback').query({ state: new URL(start.headers.location).searchParams.get('state'), code: 'provider-code' });
    const code = new URL(callback.headers.location).searchParams.get('oauth_code'); expect(code).toMatch(/^[a-f0-9]{64}$/);
    await models.OAuthGrant.updateOne({}, { $set: { expiresAt: new Date(Date.now() - 1000) } });
    const denied = await browser.post('/api/auth/exchange').set(headers).send({ code });
    expect(denied.status).toBe(400); expect(denied.body.error.code).toBe('OAUTH_CODE_INVALID'); expect(await models.Session.countDocuments()).toBe(0);
  });

  it('supports cross-site body sessions with a verifier bound at start and still requires the cookie at callback', async () => {
    enableProviders(); mockProvider(); config.config.SESSION_TRANSPORT = 'body';
    const browser = request.agent(app), verifier = randomBytes(32).toString('hex'), challenge = digest(verifier);
    const start = await browser.get('/api/auth/google/start').query({ challenge });
    const query = { state: new URL(start.headers.location).searchParams.get('state'), code: 'provider-code' };
    expect((await request(app).get('/api/auth/google/callback').query({ ...query, verifier })).headers.location).toContain('oauth=state');
    const callback = await browser.get('/api/auth/google/callback').query(query);
    const code = new URL(callback.headers.location).searchParams.get('oauth_code'); expect(code).toMatch(/^[a-f0-9]{64}$/);
    const grant = await models.OAuthGrant.findOne().select('+browserHash +verifierHash');
    expect(grant.browserHash).toMatch(/^[a-f0-9]{64}$/); expect(grant.verifierHash).toBe(challenge);
    expect(JSON.stringify(grant)).not.toContain(verifier); expect(callback.headers.location).not.toContain(verifier);
    for (const value of [undefined, randomBytes(32).toString('hex'), challenge]) {
      expect((await request(app).post('/api/auth/exchange').set(headers).send({ code, verifier: value })).status).toBe(400);
    }
    expect(await models.OAuthGrant.countDocuments()).toBe(1);
    // No cookie simulates the browser withholding a SameSite=Lax cookie on a cross-site POST.
    const exchanged = await request(app).post('/api/auth/exchange').set(headers).send({ code, verifier });
    expect(exchanged.status).toBe(200); expect(exchanged.body.data.refreshToken).toMatch(/^[a-f0-9]{64}$/); expect(exchanged.headers['set-cookie']).toBeUndefined();
    expect((await request(app).post('/api/auth/exchange').set(headers).send({ code, verifier })).status).toBe(400);
    expect((await request(app).post('/api/auth/refresh').set(headers).send({ refreshToken: exchanged.body.data.refreshToken })).status).toBe(200);
  });

  it('keeps concurrent flows bound to the same browser without replacing its cookie', async () => {
    enableProviders(); mockProvider(); const browser = request.agent(app);
    const first = await browser.get('/api/auth/google/start'), second = await browser.get('/api/auth/google/start');
    expect(bindingCookie(first).split(';')[0]).toBe(bindingCookie(second).split(';')[0]);
    const codes: string[] = [];
    for (const start of [first, second]) {
      const callback = await browser.get('/api/auth/google/callback').query({ state: new URL(start.headers.location).searchParams.get('state'), code: 'provider-code' });
      const code = new URL(callback.headers.location).searchParams.get('oauth_code'); expect(code).toMatch(/^[a-f0-9]{64}$/); codes.push(code!);
    }
    for (const code of codes) expect((await browser.post('/api/auth/exchange').set(headers).send({ code })).status).toBe(200);
    expect(await models.User.countDocuments()).toBe(1); expect(await models.Session.countDocuments()).toBe(2);
  });

  it('marks the binding cookie Secure in production and requires a binding on stored grants', async () => {
    enableProviders(); config.config.NODE_ENV = 'production';
    const start = await request(app).get('/api/auth/google/start');
    expect(bindingCookie(start)).toContain('; Secure'); expect(bindingCookie(start)).toContain('HttpOnly'); expect(bindingCookie(start)).toContain('SameSite=Lax');
    const grant = new models.OAuthGrant({ tokenHash: digest('test'), user: new mongoose.Types.ObjectId(), provider: 'google', expiresAt: new Date(Date.now() + 120000) });
    await expect(grant.validate()).rejects.toMatchObject({ name: 'ValidationError', errors: { browserHash: { kind: 'required' } } });
  });

  it('requires Facebook to return an email and uses state to reject callback swaps', async () => {
    enableProviders(); const browser = request.agent(app);
    vi.stubGlobal('fetch', vi.fn(async (input: any) => String(input).includes('oauth/access_token') ? json({ access_token: 'facebook-access' }) : json({ id: 'fb-1', name: 'Facebook Reader' })));
    const start = await browser.get('/api/auth/facebook/start?next=%2Faccount'), authorization = new URL(start.headers.location);
    expect((await browser.get('/api/auth/facebook/callback').query({ state: 'wrong-state', code: 'provider-code' })).headers.location).toContain('oauth=state');
    const callback = await browser.get('/api/auth/facebook/callback').query({ state: authorization.searchParams.get('state'), code: 'provider-code' });
    expect(callback.status).toBe(403); expect(await models.User.countDocuments()).toBe(0);
  });

  it('signs in an already linked identity without creating another user', async () => {
    enableProviders(); const browser = request.agent(app);
    await models.User.create({ name: 'Existing', email: 'same@example.com', passwordHash: 'opaque', verified: true, oauthProvider: 'google', oauthSubject: 'google-existing' });
    vi.stubGlobal('fetch', vi.fn(async (input: any) => String(input).includes('oauth2.googleapis.com') ? json({ access_token: 'google-access' }) : json({ sub: 'google-existing', email: 'same@example.com', email_verified: true, name: 'Existing' })));
    const start = await browser.get('/api/auth/google/start'), state = new URL(start.headers.location).searchParams.get('state');
    const callback = await browser.get('/api/auth/google/callback').query({ state, code: 'provider-code' }); expect(callback.status).toBe(302);
    const redirect = new URL(callback.headers.location); expect(redirect.pathname).toBe('/login');
    expect((await browser.post('/api/auth/exchange').set(headers).send({ code: redirect.searchParams.get('oauth_code') })).status).toBe(200);
    expect(await models.User.countDocuments()).toBe(1);
  });
});
