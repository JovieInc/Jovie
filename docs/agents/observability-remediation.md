## Observability remediation

Monitors emit to metrics/Sentry; at most one Linear issue per check per window, keyed by dedup fingerprint; labels only from fixed sets error, sev:*, area:*.