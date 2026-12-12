import { createHash, randomBytes } from 'node:crypto';
import { Router, type Response as ExpressResponse } from 'express';
import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import { config } from './config.js';
import { Audit, OAuthGrant, User, Wallet } from './models.js';
import { email, fail, hash } from './helpers.js';

type Provider = 'google' | 'facebook';
type OAuthProfile = { provider: Provider; subject: string; email: string; name: string; verified: boolean };
const states = new Map<string, { provider: Provider; verifier: string; browserHash: string; verifierHash?: string; createdAt: number; returnTo: string }>();
const stateTtl = 10 * 60 * 1000;
const browserCookie = 'comix_oauth_browser';
function secretHash(value: unknown) { return typeof value === 'string' && /^[a-f0-9]{64}$/.test(value) ? hash(value) : ''; }
function browserCookieOptions() { return { httpOnly: true, secure: config.NODE_ENV === 'production', sameSite: 'lax' as const, path: '/api/auth', maxAge: stateTtl + 120000 }; }
const configFor = (provider: Provider) => provider === 'google'
  ? { clientId: config.GOOGLE_CLIENT_ID, clientSecret: config.GOOGLE_CLIENT_SECRET, auth: 'https://accounts.google.com/o/oauth2/v2/auth', token: 'https://oauth2.googleapis.com/token', redirect: `${config.API_PUBLIC_URL}/api/auth/google/callback` }
  : { clientId: config.FACEBOOK_APP_ID, clientSecret: config.FACEBOOK_APP_SECRET, auth: 'https://www.facebook.com/v21.0/dialog/oauth', token: 'https://graph.facebook.com/v21.0/oauth/access_token', redirect: `${config.API_PUBLIC_URL}/api/auth/facebook/callback` };
export const oauthAvailable = (provider: Provider) => Boolean(configFor(provider).clientId && configFor(provider).clientSecret);

function cleanReturn(value: unknown) {
  if (typeof value !== 'string') return '/account';
  try { const parsed = new URL(value, config.CLIENT_ORIGIN); if (parsed.origin === new URL(config.CLIENT_ORIGIN).origin && parsed.pathname.startsWith('/')) return parsed.pathname + parsed.search + parsed.hash; } catch { /* fall through */ }
  return '/account';
}
function pkce() { const verifier = randomBytes(32).toString('base64url'); return { verifier, challenge: createHash('sha256').update(verifier).digest('base64url') }; }
function providerError(provider: Provider, status: number, reason: string): never { fail(502, 'OAUTH_PROVIDER_ERROR', `Không thể đăng nhập bằng ${provider === 'google' ? 'Google' : 'Facebook'} lúc này. Vui lòng thử lại hoặc dùng email.`); }
async function json(response: globalThis.Response, provider: Provider) { if (!response.ok) { await response.body?.cancel(); providerError(provider, response.status, 'provider_error'); } return response.json() as Promise<any>; }
function query(url: string, values: Record<string, string>) { const parsed = new URL(url); for (const [key, value] of Object.entries(values)) parsed.searchParams.set(key, value); return parsed; }
function oauthError(provider: Provider, returnTo: string, code: string) { const url = new URL('/login', config.CLIENT_ORIGIN); url.searchParams.set('oauth', code); url.searchParams.set('provider', provider); url.searchParams.set('next', returnTo); return url.href; }

export function oauthRouter({ loginSession }: { loginSession: (user: any, res: ExpressResponse) => Promise<any> }) {
  const router = Router();
  router.get('/providers', (_req, res) => res.json({ data: { google: oauthAvailable('google'), facebook: oauthAvailable('facebook') } }));
  router.get('/:provider/start', (req, res) => {
    const provider = req.params.provider as Provider;
    if (!['google', 'facebook'].includes(provider) || !oauthAvailable(provider)) { res.redirect(oauthError(provider === 'facebook' ? 'facebook' : 'google', cleanReturn(req.query.next), 'unavailable')); return; }
    for (const [key, value] of states) if (Date.now() - value.createdAt > stateTtl) states.delete(key);
    if (req.query.challenge !== undefined && (typeof req.query.challenge !== 'string' || !/^[a-f0-9]{64}$/.test(req.query.challenge))) fail(400, 'OAUTH_CODE_INVALID', 'Phiên đăng nhập mạng xã hội không hợp lệ hoặc đã hết hạn.');
    const browserSecret = secretHash(req.cookies?.[browserCookie]) ? req.cookies[browserCookie] as string : randomBytes(32).toString('hex');
    res.cookie(browserCookie, browserSecret, browserCookieOptions());
    const state = randomBytes(32).toString('base64url'), { verifier, challenge } = pkce();
    states.set(state, { provider, verifier, browserHash: hash(browserSecret), verifierHash: req.query.challenge as string | undefined, createdAt: Date.now(), returnTo: cleanReturn(req.query.next) });
    const settings = configFor(provider);
    const authorization = provider === 'google'
      ? query(settings.auth, { client_id: settings.clientId, redirect_uri: settings.redirect, response_type: 'code', scope: 'openid email profile', state, code_challenge: challenge, code_challenge_method: 'S256', access_type: 'online', prompt: 'select_account' })
      : query(settings.auth, { client_id: settings.clientId, redirect_uri: settings.redirect, response_type: 'code', scope: 'email,public_profile', state });
    res.redirect(authorization.href);
  });

  router.get('/:provider/callback', async (req, res, next) => {
    const provider = req.params.provider as Provider, state = typeof req.query.state === 'string' ? req.query.state : '', entry = states.get(state);
    const returnTo = entry?.returnTo || '/account';
    try {
      if (entry && Date.now() - entry.createdAt >= stateTtl) states.delete(state);
      if (!entry || entry.provider !== provider || Date.now() - entry.createdAt >= stateTtl || secretHash(req.cookies?.[browserCookie]) !== entry.browserHash) { res.redirect(oauthError(provider, returnTo, 'state')); return; }
      // Reject another browser before consuming state so the initiating flow can continue.
      states.delete(state);
      if (req.query.error || typeof req.query.code !== 'string') { res.redirect(oauthError(provider, returnTo, 'cancelled')); return; }
      const settings = configFor(provider);
      const tokenBody: Record<string, string> = { client_id: settings.clientId, client_secret: settings.clientSecret, redirect_uri: settings.redirect, code: req.query.code, grant_type: 'authorization_code' };
      if (provider === 'google') { tokenBody.code_verifier = entry.verifier; }
      const tokenResponse = provider === 'google'
        ? await fetch(settings.token, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(tokenBody), signal: AbortSignal.timeout(10000) })
        : await fetch(query(settings.token, tokenBody), { signal: AbortSignal.timeout(10000) });
      const token = await json(tokenResponse, provider);
      const accessToken = token.access_token;
      if (typeof accessToken !== 'string' || !accessToken) providerError(provider, 502, 'missing_token');
      let profile: OAuthProfile;
      if (provider === 'google') {
        const response = await fetch('https://openidconnect.googleapis.com/v1/userinfo', { headers: { Authorization: 'Bearer ' + accessToken }, signal: AbortSignal.timeout(10000) });
        const data = await json(response, provider);
        if (typeof data.sub !== 'string' || typeof data.email !== 'string' || data.email_verified !== true) fail(403, 'OAUTH_EMAIL_UNVERIFIED', 'Tài khoản OAuth chưa xác minh email.');
        profile = { provider, subject: data.sub, email: email.parse(data.email), name: typeof data.name === 'string' && data.name.trim() ? data.name.trim() : data.email.split('@')[0], verified: true };
      } else {
        const response = await fetch(query('https://graph.facebook.com/v21.0/me', { fields: 'id,name,email', access_token: accessToken }), { signal: AbortSignal.timeout(10000) });
        const data = await json(response, provider);
        if (typeof data.id !== 'string' || typeof data.email !== 'string') fail(403, 'OAUTH_EMAIL_REQUIRED', 'Facebook chưa cung cấp email. Hãy cấp quyền email hoặc dùng đăng nhập email.');
        profile = { provider, subject: data.id, email: email.parse(data.email), name: typeof data.name === 'string' && data.name.trim() ? data.name.trim() : data.email.split('@')[0], verified: true };
      }
      const user = await findOrCreate(profile);
      const oneTimeCode = randomBytes(32).toString('hex');
      await OAuthGrant.create({ tokenHash: hash(oneTimeCode), browserHash: entry.browserHash, verifierHash: entry.verifierHash, user: user._id, provider, expiresAt: new Date(Date.now() + 120000) });
      // The OAuth grant must land on the auth page first. Protected routes
      // render their guard before Auth can exchange the one-time code; sending
      // the code directly to /account would therefore redirect to /login and
      // lose the code inside the `next` query parameter.
      const target = new URL('/login', config.CLIENT_ORIGIN);
      target.searchParams.set('oauth_code', oneTimeCode);
      target.searchParams.set('next', returnTo);
      res.redirect(target.href);
    } catch (error) { if (error instanceof mongoose.Error || (error as any)?.status) next(error); else providerError(provider, 502, 'unexpected'); }
  });
  router.post('/exchange', async (req, res) => {
    const code = typeof req.body?.code === 'string' && /^[a-f0-9]{64}$/.test(req.body.code) ? req.body.code : '';
    const browserHash = secretHash(req.cookies?.[browserCookie]), verifierHash = secretHash(req.body?.verifier);
    if (!code || (!browserHash && !verifierHash)) fail(400, 'OAUTH_CODE_INVALID', 'Phiên đăng nhập mạng xã hội không hợp lệ hoặc đã hết hạn.');
    // The optional verifier lets a separate frontend prove possession when a
    // SameSite=Lax cookie cannot accompany its cross-site exchange POST.
    const bindings = [...(browserHash ? [{ browserHash }] : []), ...(verifierHash ? [{ verifierHash }] : [])];
    const grant = await OAuthGrant.findOneAndDelete({ tokenHash: hash(code), browserHash: { $type: 'string' }, expiresAt: { $gt: new Date() }, $or: bindings });
    if (!grant) fail(400, 'OAUTH_CODE_INVALID', 'Phiên đăng nhập mạng xã hội không hợp lệ hoặc đã hết hạn.');
    const user = await User.findById(grant.user); if (!user || user.locked) fail(403, 'LOCKED', 'Tài khoản không khả dụng.');
    res.json({ data: await loginSession(user, res) });
  });
  return router;
}

async function findOrCreate(profile: OAuthProfile) {
  const byProvider = await User.findOne({ oauthProvider: profile.provider, oauthSubject: profile.subject });
  if (byProvider) { if (byProvider.locked) fail(403, 'LOCKED', 'Tài khoản đã bị khóa.'); await User.updateOne({ _id: byProvider._id }, { $set: { lastActive: new Date() } }); return byProvider; }
  const byEmail = await User.findOne({ email: profile.email });
  if (byEmail) {
    if (byEmail.locked) fail(403, 'LOCKED', 'Tài khoản đã bị khóa.');
    if (byEmail.oauthProvider && (byEmail.oauthProvider !== profile.provider || byEmail.oauthSubject !== profile.subject)) fail(409, 'OAUTH_ALREADY_LINKED', 'Email này đã liên kết với một tài khoản đăng nhập khác. Hãy đăng nhập bằng phương thức cũ trước.');
    byEmail.oauthProvider = profile.provider; byEmail.oauthSubject = profile.subject; byEmail.verified = true; await byEmail.save(); return byEmail;
  }
  const passwordHash = await bcrypt.hash(randomBytes(32).toString('base64url'), 12);
  return mongoose.connection.transaction(async session => {
    const [created] = await User.create([{ name: profile.name.slice(0, 80), email: profile.email, passwordHash, oauthProvider: profile.provider, oauthSubject: profile.subject, verified: profile.verified }], { session });
    await Wallet.create([{ user: created._id }], { session }); await Audit.create([{ actor: created._id, action: 'auth.oauth_register', detail: profile.provider }], { session }); return created;
  }).catch((error: any) => { if (error?.code === 11000) return User.findOne({ email: profile.email }); throw error; });
}
