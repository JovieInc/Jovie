# Hybrid transport verification

[JOV-16464](https://linear.app/jovie/issue/JOV-16464) uses the risk-ranked inventory
from [JOV-16462](https://linear.app/jovie/issue/JOV-16462). Start with the public
production and staging TLS edges. This slice records the baseline attempt and the
evidence needed before changing runtime or provider settings.

## Public edge baseline

On 2026-12-06 around 03:36 UTC, Codex Cloud ran OpenSSL 3.5.7 against port 443
with each hostname as SNI and with hostname and certificate verification enabled.
Both direct TCP connections were refused before TLS. A separate attempt using
the configured HTTP CONNECT proxy negotiated TLS 1.3 and `X25519MLKEM768` for
both hostnames, but the peer certificates were issued by the Cloud proxy's
`openai.com` CA. The proxy's onward key exchange was unobservable.

| Environment | Endpoint | Build reported by a separate proxied version request | Edge negotiation |
| --- | --- | --- | --- |
| Production | `jov.ie:443` | `9045e5c` | Unavailable from this runner |
| Staging | `staging.jov.ie:443` | `b8d83bf` | Unavailable from this runner |

The build IDs identify HTTP responses. There is no deployment-bound handshake
receipt, latency baseline, or observed classical fallback for either edge.
[Vercel documents automatic hybrid support](https://vercel.com/changelog/post-quantum-crypto).

## Repeat from a direct client

From a representative client network, use OpenSSL 3.5+ and a public CA bundle
that excludes interception roots. Set `PUBLIC_CA_BUNDLE` to its absolute path.
Record the client OS, UTC timestamp, DNS and provider routing, and the deployment
identity alongside the result.

```bash
: "${PUBLIC_CA_BUNDLE:?Set the path to a public CA bundle}"
openssl version
for endpoint in jov.ie staging.jov.ie; do
  timeout 10s openssl s_client -brief -tls1_3 \
    -connect "$endpoint:443" -servername "$endpoint" \
    -verify_hostname "$endpoint" -verify_return_error \
    -CAfile "$PUBLIC_CA_BUNDLE" -no-CApath -no-CAstore </dev/null
done
```

Each invocation starts a fresh handshake and uses the client's default TLS 1.3
group preference. Capture the verified peer, negotiated protocol and group, and
whether TLS terminated at the intended edge. A verified, direct negotiation of
`X25519MLKEM768` is hybrid evidence for that client-to-edge connection. A
verified classical group is a classical observation. OpenSSL 3.5.7 reports
classical X25519 as `Peer Temp Key: X25519, 253 bits`. A failed verification,
missing group, or intercepted connection leaves the intended leg unverified.
An explicit hybrid-only offer can diagnose compatibility as a separate sample.
Use actual browser and native-client observations for their coverage rows.

## Remaining deployment evidence

Tim White owns coordination for the following unresolved rows under JOV-16464.
The questions are drafts for the listed providers.

| Leg | Available evidence and blocker | Review condition and draft question |
| --- | --- | --- |
| Public edge | Vercel documents automatic support. The Cloud runner could reach only an intercepting TLS proxy. | Confirm routing and collect direct production and staging receipts. Ask Vercel which POP or request diagnostic can bind the negotiated group to the served deployment if client diagnostics are unavailable. |
| Applicable origin link | [Cloudflare automatic key exchange](https://developers.cloudflare.com/ssl/origin-configuration/automatic-key-exchange/) documents origin behavior and Workers compatibility. Zone routing, origin termination, and applicable Workers destinations are unresolved. | Confirm the deployed routing before considering a configuration change. Use the automatic behavior first and prove every affected origin and Workers fetch destination before strict enforcement. The legacy Origin Post-Quantum Encryption API is a no-op. Ask Cloudflare which diagnostic reports the actual group for each routed origin or Workers fetch leg. |
| Web runtime to Neon | The [connection module](../../apps/web/lib/db/client/connection.ts) configures Neon's Pool to use `ws`. The [Neon security overview](https://neon.com/docs/security/security-overview) describes transport security. The effective deployment's WebSocket endpoint and negotiated group are unresolved. | Bind a fresh authenticated database check to the actual WebSocket client, deployed Node/OpenSSL and driver versions, and effective endpoint identity. Ask Neon how to obtain a group receipt for that WebSocket proxy and region. Keep identity and recovery work with [JOV-6275](https://linear.app/jovie/issue/JOV-6275). |
| Model, connector, and storage egress | Provider-specific capability and actual runtime negotiation are unresolved pending the endpoint inventory. | For each destination selected by JOV-16462, capture the group from the deployed client during a representative call. Where termination is provider-owned, ask whether the exact host and region negotiate `X25519MLKEM768`, how fallback works, and how to retrieve request-correlated evidence. |
| Administrative SSH | [OpenSSH documents hybrid negotiation](https://www.openssh.org/pq.html). The Cloud client's OpenSSH 10.0p2 version establishes local capability. Fleet versions, effective KEX settings, and negotiation are unresolved. | Inventory both peers and inspect effective KEX settings. Record the actual algorithm during a normal authenticated connection with host-key checking enabled. Ask the fleet host provider which ingress endpoints or bastions terminate SSH and what KEX policy applies. |

For each candidate remediation, capture baseline handshake errors and timing from
fresh connections in the same environment and record custom crypto settings and
runtime versions before rollout. Compare the post-change samples under the same
conditions. On staging, run the affected signup/login, checkout, streaming,
connector refresh, database, and agent-call checks. Verify rollback through the
existing [release evidence process in JOV-5937](https://linear.app/jovie/issue/JOV-5937)
and retest negotiation after rollback. Attach evidence through the existing
[JOV-5930 certification contract](https://linear.app/jovie/issue/JOV-5930) with
the endpoint, environment, runtime, configuration, deployment, evidence digest,
verifier, and limitations. Keep each leg's result independent.
