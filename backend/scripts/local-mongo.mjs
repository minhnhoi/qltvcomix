import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { mkdirSync, existsSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const backendRoot = fileURLToPath(new URL('../', import.meta.url));

export function createLocalReplica() {
  const dbPath = path.join(backendRoot, '.data/mongodb');
  mkdirSync(dbPath, { recursive: true });
  process.env.MONGOMS_DOWNLOAD_DIR ||= path.join(backendRoot, '.data/binaries');
  process.env.MONGOMS_SYSTEM_BINARY_VERSION_CHECK = 'false';
  const candidates = (process.env.PATH || '').split(path.delimiter)
    .map(folder => path.join(folder, process.platform === 'win32' ? 'mongod.exe' : 'mongod'));
  if (process.platform === 'win32') {
    const installed = path.join(process.env.ProgramFiles || 'C:/Program Files', 'MongoDB/Server');
    if (existsSync(installed)) {
      candidates.unshift(...readdirSync(installed).sort((a, b) => b.localeCompare(a, undefined, { numeric: true }))
        .map(version => path.join(installed, version, 'bin/mongod.exe')));
    }
  }
  const systemBinary = process.env.MONGOMS_SYSTEM_BINARY || candidates.find(candidate => existsSync(candidate));
  return new MongoMemoryReplSet({
    binary: systemBinary ? { systemBinary } : {},
    instanceOpts: [{ dbPath, port: 27018 }],
    replSet: { name: 'rs0', count: 1, ip: '127.0.0.1', storageEngine: 'wiredTiger' }
  });
}
