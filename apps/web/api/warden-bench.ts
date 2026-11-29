// TEMPORARY: Warden model benchmark (Kimi K3.1 Pro vs GLM 5.3) on Token Pass.
// Runs only on this preview, authenticates to AI Gateway with the deployment's
// Vercel OIDC token. Reverted before merge.
import prompts from './_prompts.js';
declare const process: { env: Record<string, string | undefined> };

const GUARD = '5fd0b86630c4341aaa8b41d6';
const MODELS = new Set(['moonshotai/kimi-k3.1-pro', 'zai/glm-5.3', 'zai/glm-5.3-flash']);

async function runOne(model: string, p: any, token: string): Promise<any> {
  const t0 = Date.now();
  try {
    const res = await fetch('https://ai-gateway.vercel.sh/v1/chat/completions', {
      method: 'POST',
      headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
      body: JSON.stringify({
        model,
        max_tokens: 8000,
        messages: [
          { role: 'system', content: p.system },
          { role: 'user', content: p.user },
        ],
      }),
    });
    const ms = Date.now() - t0;
    const text = await res.text();
    if (!res.ok) return { id: p.id, ms, status: res.status, error: text.slice(0, 600) };
    const j = JSON.parse(text);
    const content = j.choices?.[0]?.message?.content ?? '';
    let findings: any[] | null = null;
    const s = content.indexOf('{'), e = content.lastIndexOf('}');
    if (s >= 0 && e > s) {
      try { findings = JSON.parse(content.slice(s, e + 1)).findings ?? null; } catch {}
    }
    const { choices, ...meta } = j;
    return {
      id: p.id, case: p.case, skill: p.skill, ms, status: res.status,
      parsed: findings !== null,
      findings: (findings ?? []).map((f: any) => ({
        title: f.title, severity: f.severity, confidence: f.confidence,
        line: f.location?.startLine, description: String(f.description ?? '').slice(0, 300),
      })),
      raw: findings === null ? content.slice(0, 800) : undefined,
      meta,
    };
  } catch (err) {
    return { id: p.id, ms: Date.now() - t0, error: String(err).slice(0, 300) };
  }
}


async function probe(model: string, token: string): Promise<any> {
  // Same shape pi sends: Anthropic Messages, credential in x-api-key, one tool.
  const t0 = Date.now();
  const res = await fetch('https://ai-gateway.vercel.sh/v1/messages', {
    method: 'POST',
    headers: { 'x-api-key': token, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
    body: JSON.stringify({
      model, max_tokens: 2000,
      tools: [{ name: 'read_file', description: 'Read a file from the repo', input_schema: { type: 'object', properties: { path: { type: 'string' } }, required: ['path'] } }],
      messages: [{ role: 'user', content: 'Use the read_file tool to read apps/web/package.json. Call the tool now.' }],
    }),
  });
  const text = await res.text();
  let body: any = text.slice(0, 1500);
  try { const j = JSON.parse(text); body = { stop_reason: j.stop_reason, model: j.model, usage: j.usage, content: (j.content ?? []).map((c: any) => c.type === 'tool_use' ? { type: c.type, name: c.name, input: c.input } : { type: c.type, text: String(c.text ?? c.thinking ?? '').slice(0, 200) }), error: j.error }; } catch {}
  return { status: res.status, ms: Date.now() - t0, body };
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  if (process.env.VERCEL_ENV !== 'preview' || url.searchParams.get('g') !== GUARD) {
    return new Response('not found', { status: 404 });
  }
  const model = url.searchParams.get('model');
  if (!MODELS.has(model)) return new Response('bad model', { status: 400 });
  const token = request.headers.get('x-vercel-oidc-token') || process.env.VERCEL_OIDC_TOKEN;
  if (!token) return Response.json({ error: 'no OIDC token in function' }, { status: 500 });
  if (url.searchParams.get('probe') === 'messages') return Response.json(await probe(model, token));
  const ids = url.searchParams.get('ids');
  const list = ids ? prompts.filter(p => ids.split(',').includes((p as any).id)) : prompts;
  const out: any[] = new Array(list.length);
  let next = 0;
  const t0 = Date.now();
  await Promise.all(Array.from({ length: 6 }, async () => {
    while (next < list.length) { const i = next++; out[i] = await runOne(model, list[i], token); }
  }));
  return Response.json({ model, wallMs: Date.now() - t0, results: out });
}
