import worker from './index.ts';

export const MODEL = '@cf/deepseek-ai/deepseek-v4.1-flash-1017';
export const env = (over = {}) => ({
  WORKERS_AI_BEARER: 'secret',
  AI: { run: async () => ({ id: 'x', choices: [] }) },
  ...over,
});
export const call = (
  e,
  {
    auth = 'Bearer secret',
    body = { model: MODEL, messages: [{ role: 'user', content: 'hi' }] },
    path = '/v1/chat/completions',
  } = {}
) =>
  worker.fetch(
    new Request('https://w.example' + path, {
      method: 'POST',
      headers: auth ? { authorization: auth } : {},
      body: JSON.stringify(body),
    }),
    e
  );

export const get = (e, path, auth = 'Bearer secret') =>
  worker.fetch(
    new Request('https://w.example' + path, {
      headers: auth ? { authorization: auth } : {},
    }),
    e
  );
