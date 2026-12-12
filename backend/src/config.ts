import dotenv from 'dotenv';
import mongoose from 'mongoose';
import { z } from 'zod';
import path from 'node:path';
import { backendRoot } from './paths.js';
import { prepareBookIndexes } from './models.js';
dotenv.config({ path: path.join(backendRoot, '.env'), quiet: true });
export const payosConfig = z.object({
  PAYOS_CLIENT_ID: z.string().trim().default(''),
  PAYOS_API_KEY: z.string().trim().default(''),
  PAYOS_CHECKSUM_KEY: z.string().trim().default(''),
  PAYOS_EXPIRE_MINUTES: z.coerce.number().int().min(5).max(60).default(15)
}).parse(process.env);
export const config = z.object({ NODE_ENV: z.enum(['development','test','production']).default('development'), PORT: z.coerce.number().int().min(1).max(65535).default(4000), HOST:z.string().default('0.0.0.0'), CLIENT_ORIGIN: z.url().default('http://127.0.0.1:5173'), CLIENT_URL:z.url().optional(), API_PUBLIC_URL: z.url().default('http://127.0.0.1:4000'), SESSION_TRANSPORT:z.enum(['cookie','body']).default('cookie'), TRUST_PROXY:z.coerce.number().int().min(0).max(10).default(0), MONGODB_URI: z.string().min(1), JWT_SECRET: z.string().min(48), DEMO_PAYMENTS: z.enum(['true','false']).default('false'), RESEND_API_KEY: z.string().default(''), RESEND_FROM: z.string().default(''), SMTP_HOST: z.string().optional(), SMTP_PORT: z.coerce.number().default(587), SMTP_USER: z.string().optional(), SMTP_PASS: z.string().optional(), SMTP_FROM: z.string().default('COMIX <noreply@example.com>'), GOOGLE_CLIENT_ID: z.string().trim().default(''), GOOGLE_CLIENT_SECRET: z.string().trim().default(''), FACEBOOK_APP_ID: z.string().trim().default(''), FACEBOOK_APP_SECRET: z.string().trim().default('') }).parse(process.env);
if(new URL(config.CLIENT_ORIGIN).origin!==config.CLIENT_ORIGIN)throw new Error('CLIENT_ORIGIN must be an origin without a path or trailing slash; use CLIENT_URL for the full frontend URL.');
if(config.CLIENT_URL&&new URL(config.CLIENT_URL).origin!==config.CLIENT_ORIGIN)throw new Error('CLIENT_URL must use the same origin as CLIENT_ORIGIN.');
if(new URL(config.API_PUBLIC_URL).origin!==config.API_PUBLIC_URL)throw new Error('API_PUBLIC_URL must be an origin without a path or trailing slash.');
if (config.NODE_ENV === 'production' && (!config.CLIENT_ORIGIN.startsWith('https://') || !config.API_PUBLIC_URL.startsWith('https://') || (!config.RESEND_API_KEY || !config.RESEND_FROM))) throw new Error('Production requires HTTPS and configured Resend email delivery.');
export async function connect(uri = config.MONGODB_URI) { mongoose.set('strictQuery', true); await mongoose.connect(uri); const hello = await mongoose.connection.db!.admin().command({ hello: 1 }); if (!hello.setName && hello.msg !== 'isdbgrid') throw new Error('MongoDB replica set required'); await prepareBookIndexes(); }
