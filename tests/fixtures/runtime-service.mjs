import { spawn } from 'node:child_process';
import { existsSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const [mode, readyFile, exitCode = '7'] = process.argv.slice(2);
if (mode === 'fail') {
  const timer = setInterval(() => {
    if (existsSync(readyFile)) { clearInterval(timer); process.exit(Number(exitCode)); }
  }, 20);
} else if (mode === 'worker') {
  console.log(`FIXTURE_PID=${process.pid}`);
  spawn(process.execPath, [fileURLToPath(import.meta.url), 'descendant', readyFile], { stdio: 'inherit', windowsHide: true });
  setInterval(() => {}, 1000);
} else if (mode === 'descendant') {
  console.log(`FIXTURE_PID=${process.pid}`);
  writeFileSync(readyFile, 'ready');
  setInterval(() => {}, 1000);
}
// Ensure an interrupted test cannot leave a permanent fixture process.
setTimeout(() => process.exit(9), 12000).unref();
