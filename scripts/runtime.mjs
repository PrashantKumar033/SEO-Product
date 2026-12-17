import { spawn, spawnSync } from 'node:child_process';
import { createServer } from 'node:net';

export function runtimePorts(env = process.env) {
  return [
    { name: 'Website', host: '127.0.0.1', port: Number(env.WEB_PORT ?? 3100) },
    { name: 'API', host: env.API_BIND ?? '127.0.0.1', port: Number(env.API_PORT ?? 4100) }
  ];
}

export async function assertPortsAvailable(ports) {
  for (const { name, port } of ports) {
    if (!Number.isInteger(port) || port < 1024 || port > 65535) {
      throw new Error(`${name} port must be an integer between 1024 and 65535.`);
    }
  }
  const results = await Promise.allSettled(ports.map(({ name, host, port }) => {
    return new Promise((resolve, reject) => {
      const server = createServer();
      server.once('error', error => reject(new Error(error.code === 'EADDRINUSE'
        ? `${name}: ${host}:${port} is already in use.`
        : `${name}: cannot listen on ${host}:${port} (${error.code ?? 'unknown error'}).`)));
      server.listen({ host, port, exclusive: true }, () => server.close(error => error ? reject(error) : resolve()));
    });
  }));
  const errors = results.filter(result => result.status === 'rejected');
  if (errors.length) {
    throw new Error(`${errors.map(result => result.reason.message).join('\n')}\nNo services were started. If this app is already running, use its existing browser URL. To restart, stop its terminal with Ctrl+C, then run the command again.`);
  }
}

const running = child => child.pid && child.exitCode === null && child.signalCode === null;

function terminate(child, force = false) {
  if (!running(child)) return;
  if (process.platform === 'win32') {
    // Only terminate this supervisor's own child and its descendants.
    const result = spawnSync('taskkill.exe', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
    if (result.status !== 0) child.kill();
  } else {
    try { process.kill(-child.pid, force ? 'SIGKILL' : 'SIGTERM'); }
    catch (error) { if (error.code !== 'ESRCH') child.kill(force ? 'SIGKILL' : 'SIGTERM'); }
  }
}

async function stopChildren(children, timeoutMs) {
  const exited = Promise.all(children.filter(running).map(child => new Promise(resolve => child.once('exit', resolve))));
  for (const child of children) terminate(child);
  let timer;
  try {
    await Promise.race([exited, new Promise(resolve => { timer = setTimeout(resolve, timeoutMs); })]);
  } finally { clearTimeout(timer); }
  for (const child of children) terminate(child, true);
}

export async function supervise(services, { ports = runtimePorts(), env = process.env, stdio = 'inherit', shutdownTimeoutMs = 5000 } = {}) {
  // Check both listeners before spawning an API, website, or queue worker.
  await assertPortsAvailable(ports);
  return new Promise(resolve => {
    const children = [];
    let stopping = false;
    const stop = async code => {
      if (stopping) return;
      stopping = true;
      await stopChildren(children, shutdownTimeoutMs);
      process.removeListener('SIGINT', interrupted);
      process.removeListener('SIGTERM', interrupted);
      resolve(code);
    };
    const interrupted = () => { void stop(0); };
    process.once('SIGINT', interrupted);
    process.once('SIGTERM', interrupted);
    for (const service of services) {
      try {
        const child = spawn(service.command ?? process.execPath, service.args, {
          env: { ...env, ...service.env }, stdio, windowsHide: true,
          detached: process.platform !== 'win32'
        });
        children.push(child);
        child.once('error', error => {
          if (!stopping) console.error(`${service.name} could not start (${error.code ?? 'unknown error'}). Stopping the other services.`);
          void stop(1);
        });
        child.once('exit', (code, signal) => {
          if (!stopping) {
            console.error(`${service.name} stopped (${signal ?? `exit ${code}`}). Stopping the other services.`);
            void stop(code && code > 0 ? code : 1);
          }
        });
      } catch (error) {
        console.error(`${service.name} could not start (${error.code ?? 'invalid configuration'}). Stopping the other services.`);
        void stop(1);
        break;
      }
    }
  });
}
