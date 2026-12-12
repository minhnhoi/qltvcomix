import { existsSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  projectRoot, frontendRoot, backendRoot, checkNodeVersion, ensureEnv,
  dependenciesReady, dependencyFingerprint, findNpmCli, assertPortAvailable,
  canStartLocalMongo, waitForHttp, waitForReady, parseSetupArgs,
  getLocalAddresses, inspectCatalog
} from './backend/scripts/setup-runtime.mjs';
import { createProcessManager } from './backend/scripts/setup-processes.mjs';

const contentSources = [
  { name: 'catalog', script: 'import-content.mjs', label: 'truyện Pepper&Carrot' },
  { name: 'library', script: 'import-library.mjs', label: 'thư viện tiếng Anh' },
  { name: 'vietnamese', script: 'import-vietnamese.mjs', label: 'sách tiếng Việt' }
];

function printHelp() {
  console.log([
    'COMIX RENTAL — Cài đặt và chạy môi trường local',
    '',
    'Cách dùng: node setup.js [--check] [--help]',
    '',
    '  --check     Chuẩn bị, chạy thử cả hai server rồi dừng.',
    '  --help, -h  Hiện hướng dẫn này, không thay đổi dữ liệu.',
    '',
    'Yêu cầu: Node.js 22.18+ hoặc 24+ kèm npm.',
    'Lần chạy đầu cần Internet để tải thư viện, MongoDB và nội dung còn thiếu.',
    'Giữ cấu hình backend/.env hiện có, bổ sung MongoDB/JWT còn thiếu; nhấn Ctrl+C để dừng.'
  ].join('\n'));
}

async function prepareDependencies(processes) {
  if (dependenciesReady()) {
    console.log('Thư viện đã sẵn sàng.');
    return;
  }
  console.log('Đang cài thư viện cho cả frontend và backend...');
  await processes.run([findNpmCli(), 'ci', '--include=dev', '--no-audit', '--no-fund'], {
    label: 'Cài thư viện npm'
  });
  writeFileSync(path.join(projectRoot, 'node_modules/.comix-setup'), dependencyFingerprint());
  if (!dependenciesReady()) throw new Error('Thư viện cài đặt chưa đầy đủ. Hãy kiểm tra kết quả npm ci.');
}

async function loadRuntime() {
  if (ensureEnv()) console.log('Đã chuẩn bị backend/.env và bổ sung cấu hình còn thiếu.');
  const requireBackend = createRequire(path.join(backendRoot, 'package.json'));
  const requireFrontend = createRequire(path.join(frontendRoot, 'package.json'));
  requireBackend('dotenv').config({ path: path.join(backendRoot, '.env'), quiet: true });
  const { tsImport } = await import(pathToFileURL(requireBackend.resolve('tsx/esm/api')).href);
  const { config } = await tsImport('./backend/src/config.ts', import.meta.url);
  const addresses = getLocalAddresses(config);
  const viteCli = path.join(path.dirname(requireFrontend.resolve('vite/package.json')), 'bin/vite.js');
  return {
    config, ...addresses, viteCli,
    tsxLoader: pathToFileURL(requireBackend.resolve('tsx')).href,
    MongoClient: requireBackend('mongoose').mongo.MongoClient,
    // Both servers use the same resolved local settings, including custom ports.
    env: { ...process.env, HOST: '127.0.0.1', PORT: String(config.PORT), CLIENT_ORIGIN: config.CLIENT_ORIGIN }
  };
}

async function prepareContent(processes, signal) {
  let states = contentSources.map(source => ({ ...source, ...inspectCatalog(source.name) }));
  if (states.some(state => state.missingPages > 0)
    && existsSync(path.join(backendRoot, 'content/archives/index.json'))) {
    console.log('Đang khôi phục trang đọc từ nội dung đóng gói...');
    await processes.run([path.join(backendRoot, 'scripts/prepare-content.mjs')], {
      cwd: backendRoot, label: 'Khôi phục nội dung'
    });
    signal.throwIfAborted();
    states = contentSources.map(source => ({ ...source, ...inspectCatalog(source.name) }));
  }

  for (const state of states) {
    signal.throwIfAborted();
    if (state.ready) continue;
    console.log('Đang chuẩn bị ' + state.label + '...');
    await processes.run([path.join(backendRoot, 'scripts', state.script)], {
      cwd: backendRoot, label: 'Chuẩn bị ' + state.label
    });
    const verified = inspectCatalog(state.name);
    if (!verified.ready) {
      throw new Error('Nội dung ' + state.name + ' chưa đầy đủ. Kiểm tra backend/content/'
        + state.name + '.json và các tệp trang đọc, bìa, banner.');
    }
  }
  console.log('Nội dung đọc đã sẵn sàng.');
}

async function prepareDatabase(processes, runtime, signal) {
  const { config, MongoClient } = runtime;
  const client = new MongoClient(config.MONGODB_URI, {
    serverSelectionTimeoutMS: 2500, connectTimeoutMS: 2500
  });
  let connected = false;
  try {
    await client.connect();
    connected = true;
    const hello = await client.db().admin().command({ hello: 1 });
    if (!hello.setName && hello.msg !== 'isdbgrid') {
      throw new Error('MongoDB đã cấu hình cần chạy dưới dạng replica set để hỗ trợ giao dịch.');
    }
  } catch (error) {
    if (connected || !canStartLocalMongo(config.MONGODB_URI)) {
      throw new Error('Không sử dụng được MongoDB đã cấu hình: ' + error.message, { cause: error });
    }
  } finally {
    await client.close();
  }
  signal.throwIfAborted();
  if (connected) {
    console.log('Đã kết nối MongoDB có sẵn.');
    return;
  }

  await assertPortAvailable(27018, 'MongoDB');
  console.log('Đang khởi động MongoDB local; lần đầu có thể cần tải binary...');
  const database = processes.start([path.join(backendRoot, 'scripts/database.mjs')], {
    cwd: backendRoot, env: runtime.env, label: 'MongoDB local', service: true, ipc: true
  });
  await waitForReady(database, { timeout: 300000, signal });
}

async function startServers(processes, runtime, signal) {
  const { config, tsxLoader, backendOrigin, frontendProbe, frontendPort, viteCli, env } = runtime;
  const backend = processes.start(['--import', tsxLoader, path.join(backendRoot, 'src/index.ts')], {
    cwd: backendRoot, env, label: 'Backend', service: true, ipc: true
  });
  await waitForHttp(backendOrigin + '/api/health', backend, 60000, signal);
  signal.throwIfAborted();

  const frontend = processes.start([
    viteCli, '--host', '127.0.0.1', '--port', String(frontendPort), '--strictPort'
  ], { cwd: frontendRoot, env, label: 'Frontend', service: true });
  await waitForHttp(frontendProbe, frontend, 60000, signal);
  signal.throwIfAborted();

  console.log('\nỨng dụng đã sẵn sàng!\nFrontend: ' + config.CLIENT_ORIGIN
    + '\nBackend:  ' + backendOrigin + '/api/health\nNhấn Ctrl+C để dừng toàn bộ.');
  if (process.connected) {
    process.send({ type: 'ready', frontend: config.CLIENT_ORIGIN, backend: backendOrigin }, () => {});
  }
}

export async function runSetup(argv = process.argv.slice(2)) {
  const options = parseSetupArgs(argv);
  if (options.help) {
    printHelp();
    return;
  }
  checkNodeVersion();
  const controller = new AbortController();
  const { signal } = controller;
  let failure;
  let shutdownPromise;
  let finish;
  const finished = new Promise(resolve => { finish = resolve; });
  const processes = createProcessManager({
    cwd: projectRoot, onFailure: error => { void shutdown(error); }
  });

  function shutdown(error) {
    if (shutdownPromise) return shutdownPromise;
    failure = error;
    controller.abort(new Error('Đã yêu cầu dừng ứng dụng.'));
    console.log('\nĐang dừng ứng dụng...');
    shutdownPromise = (async () => {
      const timeout = setTimeout(() => {
        console.error('Hết thời gian dừng ứng dụng.');
        process.exit(1);
      }, 15000);
      try {
        await processes.stopAll();
      } catch (cleanupError) {
        failure ||= cleanupError;
        console.error('Lỗi khi dừng ứng dụng: ' + cleanupError.message);
      } finally {
        clearTimeout(timeout);
        finish();
      }
    })();
    return shutdownPromise;
  }

  const stop = () => { void shutdown(); };
  const onMessage = message => { if (message?.type === 'shutdown') stop(); };
  const watchedParent = process.connected;
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
  process.on('message', onMessage);
  if (watchedParent) process.on('disconnect', stop);

  try {
    console.log('COMIX RENTAL — Chuẩn bị frontend và backend');
    await prepareDependencies(processes);
    signal.throwIfAborted();
    const runtime = await loadRuntime();
    signal.throwIfAborted();
    await assertPortAvailable(runtime.config.PORT, 'Backend');
    await assertPortAvailable(runtime.frontendPort, 'Frontend');
    await prepareContent(processes, signal);
    await prepareDatabase(processes, runtime, signal);
    signal.throwIfAborted();
    console.log('Đang khởi tạo danh mục truyện...');
    await processes.run([
      '--import', runtime.tsxLoader, path.join(backendRoot, 'src/seed.ts')
    ], { cwd: backendRoot, env: runtime.env, label: 'Khởi tạo danh mục' });
    signal.throwIfAborted();
    await startServers(processes, runtime, signal);
    if (options.check) await shutdown();
    await finished;
  } catch (error) {
    if (shutdownPromise) await shutdownPromise;
    else await shutdown(error);
  } finally {
    process.off('SIGINT', stop);
    process.off('SIGTERM', stop);
    process.off('message', onMessage);
    if (watchedParent) process.off('disconnect', stop);
  }
  if (failure) throw failure;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  runSetup().catch(error => {
    console.error('\nKhởi động thất bại: ' + error.message);
    process.exitCode = 1;
  });
}
