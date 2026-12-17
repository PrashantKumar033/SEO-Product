import { boundedJSON } from '../src/providers.mjs';
if (!process.argv.includes('--approve-one-check')) throw new Error('Pass --approve-one-check to authorize one text-only Gemini request.');
const key = process.env.GEMINI_API_KEY, model = process.env.GEMINI_MODEL;
if (!key || !model) throw new Error('Configure GEMINI_API_KEY and GEMINI_MODEL privately first.');
try {
  const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': key }, body: JSON.stringify({ contents: [{ parts: [{ text: 'Explain how AI works in a few words.' }] }], generationConfig: { maxOutputTokens: 128 } }), signal: AbortSignal.timeout(45000), redirect: 'error' });
  const body = await boundedJSON(response);
  const code = value => typeof value === 'string' && /^[A-Z_0-9]{1,100}$/.test(value) ? value : undefined;
  if (!response.ok) {
    const reasons = (body.error?.details ?? []).map(d => code(d.reason)).filter(Boolean);
    console.log(JSON.stringify({ status: 'rejected', httpStatus: response.status, googleStatus: code(body.error?.status), reasons, model, grounding: false })); process.exitCode = 1;
  } else {
    const text = (body.candidates?.[0]?.content?.parts ?? []).filter(p => !p.thought).map(p => p.text ?? '').join('').trim();
    console.log(JSON.stringify({ status: text ? 'passed' : 'no-text', httpStatus: response.status, model, responseLength: text.length, grounding: false })); if (!text) process.exitCode = 1;
  }
} catch { console.error(JSON.stringify({ status: 'connection-failed', model, grounding: false })); process.exitCode = 1; }
