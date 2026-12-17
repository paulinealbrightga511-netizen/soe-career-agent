import { readFileSync } from 'node:fs';

const envPath = new URL('../.env.local', import.meta.url);
let raw;
try {
  raw = readFileSync(envPath, 'utf8');
} catch (e) {
  console.log('ENV_MISSING', envPath);
  process.exit(1);
}
const env = {};
for (const line of raw.split(/\r?\n/)) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
  if (m) env[m[1]] = m[2].replace(/^["']|["']$/g, '');
}
const key = env.DEEPSEEK_API_KEY || '';
const base = env.DEEPSEEK_BASE_URL || 'https://api.deepseek.com';
const model = env.DEEPSEEK_MODEL || 'deepseek-flash';
console.log('key_present=', key.length > 10, 'key_len=', key.length, 'model=', model, 'base=', base);
if (!key) process.exit(2);

const t0 = Date.now();
const res = await fetch(base.replace(/\/$/, '') + '/chat/completions', {
  method: 'POST',
  headers: { 'content-type': 'application/json', authorization: 'Bearer ' + key },
  body: JSON.stringify({
    model,
    messages: [
      { role: 'system', content: '只回复一个词。' },
      { role: 'user', content: '连通性测试，请回复：正常' },
    ],
    max_tokens: 8,
    stream: false,
  }),
});
const text = await res.text();
console.log('http=', res.status, 'ms=', Date.now() - t0);
if (res.ok) {
  const j = JSON.parse(text);
  console.log('reply=', JSON.stringify(j.choices?.[0]?.message?.content));
  console.log('usage=', JSON.stringify(j.usage));
} else {
  console.log('body=', text.slice(0, 400));
}
