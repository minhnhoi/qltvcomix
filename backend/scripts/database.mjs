import { createLocalReplica } from './local-mongo.mjs';

const replica = createLocalReplica();
let starting;
let stopPromise;

function stop(code = 0) {
  if (!stopPromise) {
    stopPromise = (async () => {
      try {
        // A signal can arrive while the binary is downloading or MongoDB is starting.
        await starting?.catch(() => {});
        await replica.stop({ doCleanup: false, force: false });
      } catch (error) {
        console.error('Không thể dừng MongoDB: ' + error.message);
        code = 1;
      }
      process.exitCode = code;
      if (process.connected) process.disconnect();
    })();
  }
  return stopPromise;
}

const shutdown = () => { void stop(); };
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, shutdown);
process.on('message', message => { if (message?.type === 'shutdown') shutdown(); });
if (process.connected) process.on('disconnect', shutdown);

try {
  starting = replica.start();
  await starting;
  if (!stopPromise) {
    console.log('MongoDB replica set sẵn sàng ở cổng 27018. Dữ liệu lưu tại backend/.data/mongodb.');
    if (process.connected) process.send({ type: 'ready' }, () => {});
  }
} catch (error) {
  console.error('Không thể khởi động MongoDB: ' + error.message);
  await stop(1);
}
