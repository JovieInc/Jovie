# Model successor routing

JOV-13153 defines a draft policy for successors to GLM 5.3 Flash and DeepSeek
V4.1 Flash in [`successor-policy.ts`](../apps/web/lib/ai/successor-policy.ts).
The default rule and **5% threshold are PENDING TIM CONFIRMATION**. The policy
is inactive: nothing reads it to change a live route.

An event consumer may evaluate an explicit successor proposal only after the
required pricing check succeeds and supplies current and successor input/output
prices plus measured input/output token counts for the affected workload. It
computes the blended per-token price as the input price weighted by input-token
share plus the output price weighted by output-token share. Switch only when
the successor's blended price is at most the current price plus the configured
5% maximum. Missing pricing or usage, a failed pricing check, or a higher delta
returns `refuse-and-flag`; the result includes the blended delta when it can be
computed. Never silently change a route.

The covered families are `zai:glm-flash` and `deepseek:flash`; concrete model
IDs are resolved from `ops/registry/capacity.json#modelFamilies.families` rather
than duplicated in routing policy.

## Event trigger design

The future consumer is triggered only by an authenticated model-catalog change
or provider deprecation event that names an explicit replacement. It evaluates
fresh prices and measured usage, deduplicates by provider event ID and routing
target, and compares the routing revision before applying a permitted change.
If the route changed concurrently, it must re-evaluate. Refusals are surfaced
to Tim with model IDs, reason, and price delta when available. A deprecation
without a clear successor preserves the current route.

The provider event source/adapter and consumer remain a design proposal; this
change adds no GitHub workflow, cron, polling, feature flag, or live route
mutation. Any workflow change must be proposed in the PR description and
implemented by the Runtime Owner. Activation requires Tim's confirmation in
his own words and a separately approved event consumer.
