import { createHash, randomBytes } from 'node:crypto';
import { appendFileSync, existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';
import { setTimeout as delay } from 'node:timers/promises';

export const projectRoot = fileURLToPath(new URL('../../', import.meta.url));
export const backendRoot = path.join(projectRoot, 'backend');
export const frontendRoot = path.join(projectRoot, 'frontend');

export function checkNodeVersion(version = process.versions.node) {
  const [major, minor] = version.split('.').map(Number);
  if (!((major === 22 && minor >= 18) || major >= 24)) {
    throw new Error(`Cần Node.js 22.18+ hoặc 24+. Phiên bản hiện tại: ${version}.`);
  }
}

export function ensureEnv(root = backendRoot) {
  const target = path.join(root, '.env');
  if (!existsSync(target)) {
    const template = readFileSync(path.join(root, '.env.example'), 'utf8');
    writeFileSync(target, template.replace('GENERATE_USING_NPM_RUN_SETUP', randomBytes(48).toString('hex')), { mode: 0o600, flag: 'wx' });
    return true;
  }

  const current = readFileSync(target, 'utf8');
  const values = parseEnv(current);
  const additions = [];
  if (!values.MONGODB_URI?.trim()) {
    additions.push('MONGODB_URI=mongodb://127.0.0.1:27018/comix?replicaSet=rs0');
  }
  if (!values.JWT_SECRET?.trim() || values.JWT_SECRET === 'GENERATE_USING_NPM_RUN_SETUP') {
    additions.push('JWT_SECRET=' + randomBytes(48).toString('hex'));
  }
  if (!additions.length) return false;
  // Preserve existing settings and comments; dotenv uses the last value of a key.
  appendFileSync(target, (current && !current.endsWith('\n') ? '\n' : '') + additions.join('\n') + '\n');
  return true;
}

export function dependencyFingerprint(root = projectRoot) {
  const hash = createHash('sha256');
  for (const file of ['package.json', 'package-lock.json', 'frontend/package.json', 'backend/package.json']) {
    hash.update(readFileSync(path.join(root, file)));
  }
  return hash.update(`${process.version}:${process.platform}:${process.arch}`).digest('hex');
}

export function dependenciesReady(root = projectRoot) {
  try {
    const marker = readFileSync(path.join(root, 'node_modules/.comix-setup'), 'utf8');
    if (marker !== dependencyFingerprint(root)) return false;
    for (const folder of ['', 'frontend', 'backend']) {
      const manifestPath = path.join(root, folder, 'package.json');
      const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
      const require = createRequire(manifestPath);
      for (const name of Object.keys({ ...manifest.dependencies, ...manifest.devDependencies })) {
        try { require.resolve(`${name}/package.json`); }
        catch { require.resolve(name); }
      }
    }
    return true;
  } catch { return false; }
}

export function findNpmCli() {
  const candidates = [
    process.env.npm_execpath,
    path.join(path.dirname(process.execPath), 'node_modules/npm/bin/npm-cli.js'),
    path.resolve(path.dirname(process.execPath), '../lib/node_modules/npm/bin/npm-cli.js'),
    ...(process.env.PATH || '').split(path.delimiter).flatMap(folder => [
      path.join(folder, 'node_modules/npm/bin/npm-cli.js'),
      path.resolve(folder, '../lib/node_modules/npm/bin/npm-cli.js')
    ])
  ];
  const cli = candidates.find(candidate => candidate && /npm-cli\.js$/.test(candidate) && existsSync(candidate));
  if (!cli) throw new Error('Không tìm thấy npm. Hãy cài Node.js kèm npm rồi chạy lại.');
  return cli;
}

export async function assertPortAvailable(port, label) {
  await new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', error => reject(new Error(`${label}: không thể dùng cổng ${port} (${error.code}). Hãy dừng ứng dụng đang chiếm cổng hoặc sửa backend/.env.`)));
    server.listen(port, '127.0.0.1', () => server.close(resolve));
  });
}

export function canStartLocalMongo(uri) {
  try {
    const parsed = new URL(uri);
    return parsed.protocol === 'mongodb:' && ['127.0.0.1', 'localhost'].includes(parsed.hostname)
      && parsed.port === '27018' && !parsed.username && !parsed.password
      && parsed.searchParams.get('replicaSet') === 'rs0';
  } catch { return false; }
}

export async function waitForHttp(url, child, timeout = 60000, signal) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    signal?.throwIfAborted();
    if (child.exitCode !== null || child.signalCode !== null) throw new Error(`Tiến trình đã dừng trước khi ${url} sẵn sàng.`);
    try {
      const requestTimeout = AbortSignal.timeout(Math.min(2000, Math.max(1, deadline - Date.now())));
      const response = await fetch(url, { signal: signal ? AbortSignal.any([signal, requestTimeout]) : requestTimeout });
      await response.body?.cancel();
      signal?.throwIfAborted();
      if (response.ok && child.exitCode === null && child.signalCode === null) return;
    } catch { /* Retry until the service is ready or the child exits. */ }
    await delay(Math.min(300, Math.max(1, deadline - Date.now())), undefined, { signal });
  }
  throw new Error(`Hết thời gian chờ ${url}. Xem lỗi dịch vụ phía trên.`);
}

export function parseSetupArgs(args) {
  for (const arg of args) {
    if (!['--check', '--help', '-h'].includes(arg)) {
      throw new Error(`Tùy chọn không hợp lệ: ${arg}. Chạy node setup.js --help để xem hướng dẫn.`);
    }
  }
  return { help: args.includes('--help') || args.includes('-h'), check: args.includes('--check') };
}

export function getLocalAddresses(config) {
  if (config.NODE_ENV === 'production') {
    throw new Error('setup.js dùng cho môi trường local. Dùng npm run build và npm start cho production.');
  }
  let origin;
  try { origin = new URL(config.CLIENT_ORIGIN); }
  catch { throw new Error('CLIENT_ORIGIN cần là một địa chỉ HTTP localhost hợp lệ.'); }
  if (origin.protocol !== 'http:' || !['127.0.0.1', 'localhost'].includes(origin.hostname)
    || origin.origin !== config.CLIENT_ORIGIN) {
    throw new Error('CLIENT_ORIGIN cần là http://127.0.0.1:5173 hoặc HTTP localhost, không có đường dẫn hay dấu / cuối.');
  }
  const frontendPort = Number(origin.port || 80);
  if (frontendPort === config.PORT) throw new Error('Frontend và backend cần dùng hai cổng khác nhau.');
  return {
    frontendPort,
    frontendProbe: 'http://127.0.0.1:' + frontendPort,
    backendOrigin: 'http://127.0.0.1:' + config.PORT
  };
}

export function waitForReady(child, { timeout = 300000, signal } = {}) {
  return new Promise((resolve, reject) => {
    let timer;
    function finish(error) {
      clearTimeout(timer);
      child.off('message', onMessage);
      child.off('exit', onExit);
      child.off('error', onError);
      signal?.removeEventListener('abort', onAbort);
      if (error) reject(error);
      else resolve();
    }
    const onMessage = message => { if (message?.type === 'ready') finish(); };
    const onExit = () => finish(new Error('MongoDB đã dừng trước khi sẵn sàng.'));
    const onError = error => finish(error);
    const onAbort = () => finish(signal.reason);
    if (signal?.aborted) { finish(signal.reason); return; }
    if (child.exitCode !== null || child.signalCode !== null) { onExit(); return; }
    child.on('message', onMessage);
    child.once('exit', onExit);
    child.once('error', onError);
    signal?.addEventListener('abort', onAbort, { once: true });
    timer = setTimeout(() => finish(new Error('Hết thời gian chờ MongoDB khởi động. Kiểm tra kết nối Internet hoặc MONGOMS_SYSTEM_BINARY.')), timeout);
  });
}

export function inspectCatalog(name, { backend = backendRoot, frontend = frontendRoot } = {}) {
  const filename = path.join(backend, 'content', name + '.json');
  let books;
  try { books = JSON.parse(readFileSync(filename, 'utf8')); }
  catch (error) {
    if (error.code === 'ENOENT') return { ready: false, bookCount: 0, missingPages: 0, missingAssets: 0 };
    throw new Error('Không thể đọc danh mục ' + name + '.json: ' + error.message, { cause: error });
  }
  if (!Array.isArray(books)) throw new Error('Danh mục ' + name + '.json cần là một mảng sách.');
  const directories = new Map();
  function hasFile(root, relative, publicAsset = false) {
    if (typeof relative !== 'string' || !relative.trim()) return false;
    const value = publicAsset ? relative.replace(/^[/\\]+/, '') : relative;
    const target = path.resolve(root, value);
    const withinRoot = path.relative(root, target);
    if (!withinRoot || withinRoot === '..' || withinRoot.startsWith('..' + path.sep)
      || path.isAbsolute(withinRoot) || (!publicAsset && path.isAbsolute(value))) {
      throw new Error('Đường dẫn không hợp lệ trong ' + name + '.json: ' + relative);
    }
    const directory = path.dirname(target);
    if (!directories.has(directory)) {
      try {
        directories.set(directory, new Set(readdirSync(directory, { withFileTypes: true })
          .filter(entry => entry.isFile()).map(entry => entry.name)));
      } catch (error) {
        if (!['ENOENT', 'ENOTDIR'].includes(error.code)) throw error;
        directories.set(directory, new Set());
      }
    }
    return directories.get(directory).has(path.basename(target));
  }

  let missingPages = 0;
  let missingAssets = 0;
  for (const book of books) {
    if (!book || typeof book !== 'object' || Array.isArray(book)) {
      throw new Error('Dữ liệu sách không hợp lệ trong ' + name + '.json.');
    }
    if (book.access !== 'external') {
      if (!Array.isArray(book.pages) || !book.pages.length) missingPages++;
      else for (const page of book.pages) {
        if (!hasFile(path.join(backend, '.data/content'), page)) missingPages++;
      }
    }
    for (const field of ['cover', 'banner']) {
      if (!hasFile(path.join(frontend, 'public'), book[field], true)) missingAssets++;
    }
  }
  return {
    ready: books.length > 0 && missingPages === 0 && missingAssets === 0,
    bookCount: books.length, missingPages, missingAssets
  };
}
