# jovie-workers-ai

**Inference disabled (JOV-17368).** The deployment configuration omits the AI binding.
A deployed relay with that configuration refuses inference even with a valid bearer.
Verify live bindings and usage separately. Restore the binding only with confirmed funding.
The following describes the historical interface and credential layout.

OpenAI-compatible `/v1/chat/completions` (streaming, tools, vision) and `/v1/embeddings` on Cloudflare Workers, backed by the Workers AI
`AI` binding. Jovie's second model provider. **Billing: Workers AI is not covered by Cloudflare Startup Program
credits and has not been since 2026-12-01, so every call here bills the account's payment method; AI Gateway is also
excluded from credits** ([cloudflare.com/forstartups](https://www.cloudflare.com/forstartups/), read 2026-12-10). The
binding means no Cloudflare API token exists in Vercel, CI or Doppler.

- Auth: one shared bearer, Worker secret `WORKERS_AI_BEARER` (`wrangler secret put`), mirrored as `WORKERS_AI_TOKEN`
  (Vercel `jovie` env, CI secret `GOLDEN_PATH_REVIEW_WORKERS_AI_TOKEN`). Never a var in `wrangler.toml`.
- Allowlist (chat): `@cf/deepseek-ai/deepseek-v4.1-flash-1017`, `@cf/zai-org/glm-5.3`, plus the
  helpfulness eval cheap judge `@cf/openai/gpt-oss-120b` (answerer ≠ judge). Cloudflare retired
  `@cf/zai-org/glm-5.3-flash` and `@cf/deepseek-ai/deepseek-v4-pro-0813` on 2026-11-20 (410 Gone);
  flash successor is DeepSeek v4.1 flash (JOV-13141); strong-judge successor tracked in JOV-13150.
  Output capped at 16,384 tokens, body at 8 MiB. 300 requests/minute.
- Embeddings: `@cf/baai/bge-m3` only (1024 dims, inputs truncated at the model limit, up to 512 inputs per request,
  batched 100 per Workers AI call). Separate 600 requests/minute bucket (`EMBED_LIMITER`). Used by gbrain
  (`litellm:@cf/baai/bge-m3`, decision `decisions/engineering/gbrain-embeddings-workers-ai-2026-10-31`).
- Routing policy lives in `apps/web/lib/ai/routing.json`; `WORKERS_AI_BASE_URL` points at `<worker>/v1`.

Test: `node --experimental-strip-types --test infra/workers-ai-relay/src/*.test.mjs`
Deploy: `cd infra/workers-ai-relay && wrangler deploy`

## Summer grant cutover (JOV-13151)

Before removing retired-model grant compatibility in Summer, verify the
effective Production values of `SUMMER_PROVIDER_FALLBACK_GRANT` and
`SUMMER_CLOUDFLARE_CANARY_GRANT` both declare
`@cf/deepseek-ai/deepseek-v4.1-flash-1017` in their `model` field.
Verify that the canary's `predecessorGrantDigest` matches Summer's digest of
the updated, parsed fallback declaration. Changing the fallback model
changes that digest.

Record the deployed revision and the result of both checks without copying
the grant JSON into the issue. Once verified, tighten both schemas to
`z.literal(CLOUDFLARE_MODEL)` in Summer and verify that both reject the retired
`@cf/zai-org/glm-5.3-flash` grant model. The transition was introduced in
[summer-config#529](https://github.com/JovieInc/summer-config/pull/529).
