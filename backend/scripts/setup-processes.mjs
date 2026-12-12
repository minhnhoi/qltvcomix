import { spawn } from 'node:child_process';

function exitedWithin(completion, timeout) {
  let timer;
  return Promise.race([
    completion.then(() => true),
    new Promise(resolve => { timer = setTimeout(() => resolve(false), timeout); })
  ]).finally(() => clearTimeout(timer));
}

// Own every process we start, including short-lived installation/import commands.
export function createProcessManager({
  cwd = process.cwd(), env = process.env, onFailure = () => {},
  stdio = 'inherit', gracePeriod = 3000
} = {}) {
  const active = new Set();
  const records = new WeakMap();
  let stopping = false;
  let stopPromise;

  function start(args, options = {}) {
    if (stopping) throw new Error('Ứng dụng đang dừng.');
    const label = options.label || 'Tiến trình';
    const childStdio = options.ipc
      ? [...(Array.isArray(stdio) ? stdio.slice(0, 3) : [stdio, stdio, stdio]), 'ipc']
      : stdio;
    const child = spawn(process.execPath, args, {
      cwd: options.cwd || cwd,
      env: options.env || env,
      windowsHide: true,
      detached: process.platform !== 'win32',
      stdio: childStdio
    });
    let complete;
    const record = {
      child, label, result: null,
      completion: new Promise(resolve => { complete = resolve; })
    };
    records.set(child, record);
    active.add(record);

    function finish(result) {
      if (record.result) return;
      record.result = result;
      active.delete(record);
      complete(result);
      if (options.service && !stopping) {
        onFailure(result.error || new Error(label + ' đã dừng (' + (result.signal || result.code) + ').'));
      }
    }
    child.once('error', error => finish({ error }));
    child.once('exit', (code, signal) => finish({ code, signal }));
    return child;
  }

  async function run(args, options = {}) {
    const child = start(args, options);
    const record = records.get(child);
    const result = await record.completion;
    if (result.error) throw new Error(record.label + ': ' + result.error.message, { cause: result.error });
    if (result.code !== 0 || result.signal) {
      throw new Error(record.label + ' thất bại (' + (result.signal || result.code) + '). Xem thông báo phía trên.');
    }
  }

  function signalTree(child, signal) {
    try {
      if (process.platform === 'win32') child.kill(signal);
      else process.kill(-child.pid, signal);
    } catch (error) {
      if (error.code !== 'ESRCH') throw error;
    }
  }

  async function stopRecord(record) {
    const { child, completion } = record;
    if (record.result) return;
    if (!child.pid) {
      await completion;
      return;
    }

    if (child.connected) {
      try { child.send({ type: 'shutdown' }, () => {}); }
      catch { /* The child may have disconnected between the check and send. */ }
      if (await exitedWithin(completion, gracePeriod)) return;
    }

    if (process.platform === 'win32') {
      await new Promise((resolve, reject) => {
        const killer = spawn('taskkill.exe', ['/PID', String(child.pid), '/T', '/F'], {
          windowsHide: true, stdio: 'ignore'
        });
        killer.once('error', () => {
          try { signalTree(child, 'SIGTERM'); resolve(); }
          catch (error) { reject(error); }
        });
        killer.once('exit', resolve);
      });
    } else {
      signalTree(child, 'SIGTERM');
    }
    if (await exitedWithin(completion, gracePeriod)) return;
    signalTree(child, 'SIGKILL');
    if (!await exitedWithin(completion, gracePeriod)) {
      throw new Error('Không thể dừng ' + record.label + ' (PID ' + child.pid + ').');
    }
  }

  function stopAll() {
    if (!stopPromise) {
      stopping = true;
      stopPromise = Promise.allSettled([...active].map(stopRecord)).then(results => {
        const errors = results.filter(result => result.status === 'rejected').map(result => result.reason);
        if (errors.length) throw new AggregateError(errors, 'Không thể dừng hết tiến trình của ứng dụng.');
      });
    }
    return stopPromise;
  }

  return { start, run, stopAll };
}
