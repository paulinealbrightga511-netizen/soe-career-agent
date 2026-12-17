import { readFileSync } from 'node:fs';

const env = {};
for (const line of readFileSync(new URL('../.env.local', import.meta.url), 'utf8').split(/\r?\n/)) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
  if (m) env[m[1]] = m[2].replace(/^["']|["']$/g, '');
}
const key = env.DEEPSEEK_API_KEY;

async function probe(label, extra) {
  const body = {
    model: env.DEEPSEEK_MODEL || 'deepseek-flash',
    messages: [
      { role: 'system', content: '你是 JSON 生成器，只输出 JSON。' },
      { role: 'user', content: '输出 {"ok": true, "n": 1}' },
    ],
    max_tokens: 200,
    response_format: { type: 'json_object' },
    ...extra,
  };
  const t0 = Date.now();
  const res = await fetch((env.DEEPSEEK_BASE_URL || 'https://api.deepseek.com') + '/chat/completions', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: 'Bearer ' + key },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  console.log(label, 'http=', res.status, 'ms=', Date.now() - t0);
  if (res.ok) {
    const j = JSON.parse(text);
    console.log('  content=', JSON.stringify(j.choices?.[0]?.message?.content)?.slice(0, 160));
    console.log('  usage=', JSON.stringify(j.usage));
  } else {
    console.log('  body=', text.slice(0, 300));
  }
}

await probe('default', {});
await probe('thinking-disabled', { thinking: { type: 'disabled' } });
