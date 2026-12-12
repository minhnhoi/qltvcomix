// Loaded by Vitest before test modules can import dotenv-backed configuration.
// Spaces remain defined through dotenv and are trimmed to disabled credentials.
Object.assign(process.env, {
  NODE_ENV: 'test',
  PORT: '4000', HOST: '127.0.0.1', TRUST_PROXY: '0',
  MONGODB_URI: 'mongodb://127.0.0.1/test',
  JWT_SECRET: 'comix-isolated-test-secret-'.repeat(3),
  CLIENT_ORIGIN: 'http://127.0.0.1:5173',
  CLIENT_URL: 'http://127.0.0.1:5173',
  API_PUBLIC_URL: 'http://127.0.0.1:4000',
  SESSION_TRANSPORT: 'cookie', DEMO_PAYMENTS: 'true',
  PAYOS_CLIENT_ID: ' ', PAYOS_API_KEY: ' ', PAYOS_CHECKSUM_KEY: ' ', PAYOS_EXPIRE_MINUTES: '15',
  GOOGLE_CLIENT_ID: ' ', GOOGLE_CLIENT_SECRET: ' ', FACEBOOK_APP_ID: ' ', FACEBOOK_APP_SECRET: ' ',
  RESEND_API_KEY: 'test-key-no-real-email', RESEND_FROM: 'COMIX <test@fixture.invalid>',
  SMTP_HOST: '', SMTP_PORT: '587', SMTP_USER: '', SMTP_PASS: '', SMTP_FROM: 'COMIX <test@fixture.invalid>'
});
