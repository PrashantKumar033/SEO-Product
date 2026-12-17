import { readFileSync, writeFileSync, existsSync } from 'node:fs';
if (process.stdin.isTTY) process.stdin.setRawMode(true);
process.stdin.setEncoding('utf8'); process.stdin.resume();
console.log('Ready for private Gemini configuration on stdin.');
try {
  const raw = await new Promise((resolve, reject) => {
    let text = '';
    const onData = chunk => { text += chunk; if (text.length > 4096) { cleanup(); reject(new Error()); } else if (/[\r\n]/.test(text)) { cleanup(); resolve(text.split(/[\r\n]/)[0]); } };
    const onEnd = () => { cleanup(); reject(new Error()); };
    function cleanup() { process.stdin.off('data', onData); process.stdin.off('end', onEnd); }
    process.stdin.on('data', onData); process.stdin.once('end', onEnd);
  });
  if (process.stdin.isTTY) process.stdin.setRawMode(false); process.stdin.pause();
  if (typeof raw !== 'string' || raw.length > 4096) throw new Error();
  const { apiKey, model } = JSON.parse(raw);
  if (!/^[a-zA-Z0-9._-]{16,256}$/.test(apiKey ?? '') || !/^[a-zA-Z0-9._-]{1,100}$/.test(model ?? '')) throw new Error();
  let updated = 0;
  for (const file of ['.env.production.local', '.env']) {
    if (!existsSync(file)) continue;
    const text = readFileSync(file, 'utf8').split(/\r?\n/).filter(line => !/^\s*(?:export\s+)?(?:GEMINI_API_KEY|GEMINI_MODEL|ALLOW_PAID_AI|ENABLE_GEMINI_GROUNDING)\s*=/.test(line)).join('\n').trimEnd();
    writeFileSync(file, `${text}\nGEMINI_API_KEY=${JSON.stringify(apiKey)}\nGEMINI_MODEL=${JSON.stringify(model)}\nALLOW_PAID_AI=false\nENABLE_GEMINI_GROUNDING=false\n`, { mode: 0o600 }); updated++;
  }
  if (!updated) throw new Error();
  console.log(`Gemini text configuration saved privately in ${updated} environment files. Paid providers and grounding remain disabled.`);
} catch { if (process.stdin.isTTY) process.stdin.setRawMode(false); process.stdin.pause(); console.error('Private Gemini configuration failed. No credential values were printed.'); process.exitCode = 1; }
