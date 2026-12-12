import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import net from 'node:net';
import http from 'node:http';
import { EventEmitter } from 'node:events';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { parseEnv } from 'node:util';
import { createProcessManager } from './setup-processes.mjs';
import {
  checkNodeVersion, ensureEnv, dependencyFingerprint, dependenciesReady,
  canStartLocalMongo, assertPortAvailable, waitForHttp, waitForReady,
  parseSetupArgs, getLocalAddresses, inspectCatalog, projectRoot
} from './setup-runtime.mjs';

test('requires a Node version supported by Vite and the flipbook engine', () => {
  for (const version of ['22.18.0', '22.20.0', '24.0.0']) assert.doesNotThrow(() => checkNodeVersion(version));
  for (const version of ['20.19.0', '22.11.0', '22.17.0', '23.0.0']) assert.throws(() => checkNodeVersion(version));
});

test('creates a secret once and preserves an existing environment', t => {
  const root = mkdtempSync(path.join(tmpdir(), 'comix-env-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  writeFileSync(path.join(root, '.env.example'), 'MONGODB_URI=mongodb://127.0.0.1:27018/comix?replicaSet=rs0\nJWT_SECRET=GENERATE_USING_NPM_RUN_SETUP\nPORT=4000\n');
  assert.equal(ensureEnv(root), true);
  const initial = readFileSync(path.join(root, '.env'), 'utf8');
  assert.match(initial, /JWT_SECRET=[0-9a-f]{96}\n/);
  assert.equal(ensureEnv(root), false);
  assert.equal(readFileSync(path.join(root, '.env'), 'utf8'), initial);
});

test('repairs an existing empty environment and keeps the generated secret on reruns', t => {
  const root = mkdtempSync(path.join(tmpdir(), 'comix-env-empty-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const target = path.join(root, '.env');
  writeFileSync(target, '');
  assert.equal(ensureEnv(root), true);
  const initial = readFileSync(target, 'utf8');
  const values = parseEnv(initial);
  assert.equal(values.MONGODB_URI, 'mongodb://127.0.0.1:27018/comix?replicaSet=rs0');
  assert.match(values.JWT_SECRET, /^[0-9a-f]{96}$/);
  assert.equal(ensureEnv(root), false);
  assert.equal(readFileSync(target, 'utf8'), initial);
});

test('fills missing settings without changing existing values or comments', t => {
  const root = mkdtempSync(path.join(tmpdir(), 'comix-env-partial-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const target = path.join(root, '.env');
  const mongo = 'mongodb://127.0.0.1:27019/custom?replicaSet=custom';
  const secret = 'a'.repeat(96);
  for (const original of [
    '# Keep custom settings\r\nPORT=4100\r\nMONGODB_URI=' + mongo,
    '# Keep the signing key\nJWT_SECRET=' + secret + '\n',
    'MONGODB_URI=""\nexport JWT_SECRET="GENERATE_USING_NPM_RUN_SETUP"\n'
  ]) {
    writeFileSync(target, original);
    assert.equal(ensureEnv(root), true);
    const repaired = readFileSync(target, 'utf8');
    assert.ok(repaired.startsWith(original));
    const before = parseEnv(original);
    const after = parseEnv(repaired);
    assert.equal(after.MONGODB_URI, before.MONGODB_URI || 'mongodb://127.0.0.1:27018/comix?replicaSet=rs0');
    assert.match(after.JWT_SECRET, /^[0-9a-f]{96}$/);
    if (before.JWT_SECRET === secret) assert.equal(after.JWT_SECRET, secret);
    if (before.PORT) assert.equal(after.PORT, before.PORT);
    assert.equal(ensureEnv(root), false);
    assert.equal(readFileSync(target, 'utf8'), repaired);
  }
});

test('dependency cache invalidates when either workspace or the lock changes', t => {
  const root = mkdtempSync(path.join(tmpdir(), 'comix-deps-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const folder of ['frontend', 'backend', 'node_modules']) mkdirSync(path.join(root, folder));
  for (const file of ['package.json', 'frontend/package.json', 'backend/package.json', 'package-lock.json']) writeFileSync(path.join(root, file), '{}');
  assert.equal(dependenciesReady(root), false);
  writeFileSync(path.join(root, 'node_modules/.comix-setup'), dependencyFingerprint(root));
  assert.equal(dependenciesReady(root), true);
  writeFileSync(path.join(root, 'frontend/package.json'), '{"dependencies":{"missing-comix-test-package":"1.0.0"}}');
  assert.equal(dependenciesReady(root), false);
  writeFileSync(path.join(root, 'node_modules/.comix-setup'), dependencyFingerprint(root));
  assert.equal(dependenciesReady(root), false);
  writeFileSync(path.join(root, 'frontend/package.json'), '{}');
  writeFileSync(path.join(root, 'node_modules/.comix-setup'), dependencyFingerprint(root));
  writeFileSync(path.join(root, 'package-lock.json'), '{"lockfileVersion":3}');
  assert.equal(dependenciesReady(root), false);
});

test('only starts an automatic database for the configured local replica set', () => {
  assert.equal(canStartLocalMongo('mongodb://127.0.0.1:27018/comix?replicaSet=rs0'), true);
  assert.equal(canStartLocalMongo('mongodb://localhost:27018/other?replicaSet=rs0'), true);
  for (const uri of ['mongodb+srv://example.com/comix', 'mongodb://127.0.0.1:27017/comix', 'mongodb://user:password@127.0.0.1:27018/comix?replicaSet=rs0', 'mongodb://127.0.0.1:27018/comix?replicaSet=other']) {
    assert.equal(canStartLocalMongo(uri), false);
  }
});

test('reports occupied ports before starting another process', async t => {
  const server = net.createServer();
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  await assert.rejects(assertPortAvailable(server.address().port, 'Frontend'), /EADDRINUSE/);
});

test('readiness detects a service that exits before it becomes healthy', async () => {
  await assert.rejects(waitForHttp('http://127.0.0.1:1', { exitCode: 1, signalCode: null }), /đã dừng/);
});


test('parses supported options and rejects mistakes before setup starts', () => {
  assert.deepEqual(parseSetupArgs([]), { help: false, check: false });
  assert.deepEqual(parseSetupArgs(['--check']), { help: false, check: true });
  assert.equal(parseSetupArgs(['-h']).help, true);
  assert.equal(parseSetupArgs(['--help']).help, true);
  assert.throws(() => parseSetupArgs(['--chekc']), /không hợp lệ/);
});

test('validates local origins and preserves custom ports', () => {
  const config = { NODE_ENV: 'development', PORT: 4100, CLIENT_ORIGIN: 'http://localhost:5200' };
  assert.deepEqual(getLocalAddresses(config), {
    frontendPort: 5200, frontendProbe: 'http://127.0.0.1:5200', backendOrigin: 'http://127.0.0.1:4100'
  });
  for (const origin of [
    'https://localhost:5200', 'http://example.com:5200', 'http://localhost:5200/path',
    'http://localhost:5200/', 'http://localhost:5200?x=1', 'http://localhost:5200#fragment',
    'http://user:password@localhost:5200', 'not-a-url', 'http://localhost:4100'
  ]) {
    assert.throws(() => getLocalAddresses({ ...config, CLIENT_ORIGIN: origin }), /CLIENT_ORIGIN|hai cổng/);
  }
  assert.throws(() => getLocalAddresses({ ...config, NODE_ENV: 'production' }), /local/);
});

function catalogFixture(t) {
  const root = mkdtempSync(path.join(tmpdir(), 'comix-catalog-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const backend = path.join(root, 'backend');
  const frontend = path.join(root, 'frontend');
  for (const directory of ['content', '.data/content/book']) {
    mkdirSync(path.join(backend, directory), { recursive: true });
  }
  mkdirSync(path.join(frontend, 'public/assets'), { recursive: true });
  writeFileSync(path.join(backend, '.data/content/book/1.txt'), 'Reading text');
  writeFileSync(path.join(frontend, 'public/assets/cover.webp'), 'cover');
  writeFileSync(path.join(frontend, 'public/assets/banner.webp'), 'banner');
  const book = { pages: ['book/1.txt'], cover: '/assets/cover.webp', banner: '/assets/banner.webp' };
  return {
    backend, frontend, book,
    write(name, value) { writeFileSync(path.join(backend, 'content', name + '.json'), JSON.stringify(value)); }
  };
}

test('accepts complete manifests without hardcoding the library size', t => {
  const fixture = catalogFixture(t);
  fixture.write('library', [fixture.book, fixture.book]);
  assert.deepEqual(inspectCatalog('library', fixture), {
    ready: true, bookCount: 2, missingPages: 0, missingAssets: 0
  });
});

test('detects missing Vietnamese pages, banners, and empty or absent catalogs', t => {
  const fixture = catalogFixture(t);
  assert.equal(inspectCatalog('vietnamese', fixture).ready, false);
  fixture.write('vietnamese', []);
  assert.equal(inspectCatalog('vietnamese', fixture).ready, false);
  fixture.write('vietnamese', [{ ...fixture.book, pages: ['book/missing.txt'] }]);
  assert.equal(inspectCatalog('vietnamese', fixture).missingPages, 1);
  fixture.write('vietnamese', [{ ...fixture.book, banner: '/assets/missing.webp' }]);
  assert.equal(inspectCatalog('vietnamese', fixture).missingAssets, 1);
  fixture.write('vietnamese', [{ ...fixture.book, access: 'external', pages: [] }]);
  assert.equal(inspectCatalog('vietnamese', fixture).ready, true);
});

test('rejects malformed catalog data and paths outside content directories', t => {
  const fixture = catalogFixture(t);
  writeFileSync(path.join(fixture.backend, 'content/catalog.json'), '{broken json');
  assert.throws(() => inspectCatalog('catalog', fixture), /catalog.json/);
  for (const value of [{}, [null], [7]]) {
    fixture.write('catalog', value);
    assert.throws(() => inspectCatalog('catalog', fixture), /catalog.json/);
  }
  for (const book of [
    { ...fixture.book, pages: ['../../../outside.txt'] },
    { ...fixture.book, cover: '/../outside.webp' }
  ]) {
    fixture.write('catalog', [book]);
    assert.throws(() => inspectCatalog('catalog', fixture), /Đường dẫn không hợp lệ/);
  }
});

function pendingChild() {
  return Object.assign(new EventEmitter(), { exitCode: null, signalCode: null });
}

test('database readiness waits for the ready message and removes listeners', async () => {
  const child = pendingChild();
  const ready = waitForReady(child, { timeout: 1000 });
  child.emit('message', { type: 'unrelated' });
  child.emit('message', { type: 'ready' });
  await ready;
  for (const name of ['message', 'exit', 'error']) assert.equal(child.listenerCount(name), 0);
});

test('database readiness handles exit, cancellation, and timeout', async () => {
  const exited = pendingChild();
  const failure = waitForReady(exited, { timeout: 1000 });
  exited.emit('exit', 1);
  await assert.rejects(failure, /đã dừng/);

  const controller = new AbortController();
  const child = pendingChild();
  const cancelled = waitForReady(child, { signal: controller.signal });
  controller.abort(new Error('cancelled by test'));
  await assert.rejects(cancelled, /cancelled by test/);
  assert.equal(child.listenerCount('message'), 0);
  await assert.rejects(waitForReady(pendingChild(), { timeout: 10 }), /Hết thời gian/);
});

test('HTTP readiness retries unhealthy responses and supports cancellation', async t => {
  let requests = 0;
  const server = http.createServer((_request, response) => {
    response.writeHead(++requests > 1 ? 200 : 503).end('health');
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const url = 'http://127.0.0.1:' + server.address().port;
  await waitForHttp(url, pendingChild(), 2000);
  assert.equal(requests, 2);

  const controller = new AbortController();
  controller.abort(new Error('HTTP cancelled'));
  await assert.rejects(waitForHttp(url, pendingChild(), 1000, controller.signal), /HTTP cancelled/);
});

test('process runner reports a failing command and a spawn failure', async t => {
  const processes = createProcessManager({ stdio: 'ignore', gracePeriod: 50 });
  t.after(() => processes.stopAll());
  await processes.run(['-e', 'process.exit(0)'], { label: 'Successful command' });
  await assert.rejects(
    processes.run(['-e', 'process.exit(7)'], { label: 'Broken command' }), /Broken command.*7/
  );
  await assert.rejects(
    processes.run(['-e', ''], { cwd: path.join(tmpdir(), 'comix-missing-' + process.pid), label: 'Missing cwd' }),
    /Missing cwd.*ENOENT/
  );
});

test('process shutdown is idempotent and lets IPC services exit gracefully', async t => {
  const failures = [];
  const processes = createProcessManager({ stdio: 'ignore', gracePeriod: 500, onFailure: error => failures.push(error) });
  t.after(() => processes.stopAll());
  const child = processes.start(['-e', [
    "const timer = setInterval(() => {}, 1000);",
    "process.on('message', message => { if (message.type === 'shutdown') {",
    "clearInterval(timer); process.disconnect(); } });",
    "process.send({ type: 'ready' });"
  ].join('\n')], { service: true, ipc: true, label: 'IPC service' });
  await waitForReady(child, { timeout: 5000 });
  const stopping = processes.stopAll();
  assert.equal(stopping, processes.stopAll());
  await stopping;
  assert.equal(child.exitCode, 0);
  assert.deepEqual(failures, []);
  assert.throws(() => processes.start(['-e', '']), /đang dừng/);
});

test('process shutdown terminates a service that ignores IPC', { timeout: 10000 }, async t => {
  const processes = createProcessManager({ stdio: 'ignore', gracePeriod: 50 });
  t.after(() => processes.stopAll());
  const child = processes.start(['-e',
    "process.on('message', () => {}); process.send({ type: 'ready' }); setInterval(() => {}, 1000);"
  ], { service: true, ipc: true });
  await waitForReady(child, { timeout: 5000 });
  await processes.stopAll();
  assert.ok(child.exitCode !== null || child.signalCode !== null);
});

test('reports an unexpected service exit even with a zero exit code', async t => {
  let report;
  const failure = new Promise(resolve => { report = resolve; });
  const processes = createProcessManager({ stdio: 'ignore', onFailure: report });
  t.after(() => processes.stopAll());
  processes.start(['-e', 'process.exit(0)'], { service: true, label: 'Backend test' });
  assert.match((await failure).message, /Backend test.*0/);
});

test('help works from another working directory without loading application configuration', () => {
  const result = spawnSync(process.execPath, [path.join(projectRoot, 'setup.js'), '--help'], {
    cwd: tmpdir(), encoding: 'utf8', timeout: 10000, env: { ...process.env, NODE_ENV: 'production' }
  });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /Cách dùng: node setup.js/);
  assert.doesNotMatch(result.stdout, /Đang cài|Đã tạo/);
});

test('importing the launcher does not install dependencies or start services', () => {
  const url = pathToFileURL(path.join(projectRoot, 'setup.js')).href;
  const result = spawnSync(process.execPath, ['--input-type=module', '-e', 'await import(' + JSON.stringify(url) + ');'], {
    cwd: tmpdir(), encoding: 'utf8', timeout: 10000, env: { ...process.env, NODE_ENV: 'production' }
  });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout, '');
  assert.equal(result.stderr, '');
});

test('invalid command line options fail before installation or database startup', () => {
  const result = spawnSync(process.execPath, [path.join(projectRoot, 'setup.js'), '--unknown'], {
    cwd: tmpdir(), encoding: 'utf8', timeout: 10000
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Tùy chọn không hợp lệ/);
  assert.equal(result.stdout, '');
});

test('backend test settings override local origins and provider credentials before configuration loads', () => {
  const fixture = pathToFileURL(path.join(projectRoot, 'backend/src/test-env.ts')).href;
  const configuration = pathToFileURL(path.join(projectRoot, 'backend/src/config.ts')).href;
  const script = [
    "import assert from 'node:assert/strict';",
    'await import(' + JSON.stringify(fixture) + ');',
    'const { config, payosConfig } = await import(' + JSON.stringify(configuration) + ');',
    "assert.equal(config.NODE_ENV, 'test');",
    "assert.equal(config.CLIENT_ORIGIN, 'http://127.0.0.1:5173');",
    'assert.equal(config.CLIENT_URL, config.CLIENT_ORIGIN);',
    "assert.equal(config.API_PUBLIC_URL, 'http://127.0.0.1:4000');",
    "assert.equal(config.SESSION_TRANSPORT, 'cookie');",
    "assert.equal(config.DEMO_PAYMENTS, 'true');",
    "for (const key of ['PAYOS_CLIENT_ID', 'PAYOS_API_KEY', 'PAYOS_CHECKSUM_KEY']) assert.equal(payosConfig[key], '');",
    "for (const key of ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'FACEBOOK_APP_ID', 'FACEBOOK_APP_SECRET']) assert.equal(config[key], '');",
    "assert.equal(config.RESEND_API_KEY, 'test-key-no-real-email');"
  ].join('\n');
  const result = spawnSync(process.execPath, ['--import', 'tsx', '--input-type=module', '-e', script], {
    cwd: projectRoot, encoding: 'utf8', timeout: 15000,
    env: { ...process.env, NODE_ENV: 'production', CLIENT_ORIGIN: 'http://127.0.0.1:4000', CLIENT_URL: 'http://127.0.0.1:4000', API_PUBLIC_URL: 'https://api.fixture.invalid', SESSION_TRANSPORT: 'body', DEMO_PAYMENTS: 'false', PAYOS_CLIENT_ID: 'local-test-only', PAYOS_API_KEY: 'local-test-only', PAYOS_CHECKSUM_KEY: 'local-test-only', GOOGLE_CLIENT_ID: 'local-test-only', GOOGLE_CLIENT_SECRET: 'local-test-only', FACEBOOK_APP_ID: 'local-test-only', FACEBOOK_APP_SECRET: 'local-test-only' }
  });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout, '');
});
