# Model successor routing

[JOV-13153](https://linear.app/jovie/issue/JOV-13153) defines the policy for GLM
5.3 Flash and DeepSeek V4.1 Flash in
[`ops/models/successor-policy.ts`](../ops/models/successor-policy.ts).
The automatic switch rule and its inclusive +5% ceiling are **PENDING TIM
CONFIRMATION**. The draft policy evaluates proposals without changing live routes. It resolves
covered provider IDs from the family and release entries in the
[capacity registry](../ops/registry/capacity.json).

Compare the current and successor models using the same measured input and
output token counts for the affected workload. Multiply each price in USD per
million tokens by its share of measured tokens, then add the two results.
A successor is eligible at or below the current blended cost plus 5%.
Missing or unusable prices, an unavailable measured usage mix, and increases
above the ceiling all preserve the current route. The refusal identifies Tim as
the recipient and includes the percentage delta when computable.

## Event trigger design

An authenticated model catalog change or provider deprecation event starts
evaluation. The event must identify the current model and establish an explicit
replacement relationship. For a deprecation notice without a replacement,
preserve the current route. The evaluator reads current pricing for both routes
and measured token counts for the affected workload from their authoritative
sources. An event can identify a successor on another provider.

The event consumer is responsible for checking policy activation before applying
decisions. After confirmation, an eligible decision uses the existing routing
update path, with a compare-and-set against the evaluated routing revision.
Deduplicate by event ID and routing target. If the route changed concurrently,
re-evaluate with fresh inputs before writing. Refusals surface to Tim with the
model IDs, the reason, and the blended delta when available.

The Eve Runtime Owner owns workflow changes. The trigger is event-driven and
requires neither a polling loop nor a schedule.
