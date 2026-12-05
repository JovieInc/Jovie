# Artist MVP walkthrough and repair verification

[JOV-10710](https://linear.app/jovie/issue/JOV-10710) owns the walkthrough and its outcome evidence. Implementation and deployment stay with the issues and PRs that already own them.

## Production coverage, November 29, 2026

Chromium replay ran between 10:20 and 10:22 UTC. The [production version endpoint](https://jov.ie/api/version) returned `f1df216` during and after capture, resolving to [f1df216e62363011250aa4b62e99dd88553c1c7a](https://github.com/JovieInc/Jovie/commit/f1df216e62363011250aa4b62e99dd88553c1c7a). The browser used fresh anonymous contexts, blocked requests other than GET and HEAD, and used the synthetic public QA profile. The 16 captured screens were reviewed together and retained in the private cloud session.

| Step | Route or state | Role | Viewports (pixels) | Coverage and result |
| --- | --- | --- | --- | --- |
| 1 | `/`, initial landing | Anonymous | 390 × 900, 1440 × 900 | Tested the first view. The claim action and release-page pitch rendered at both sizes. |
| 2 | `/signup`, email and provider entry | Anonymous | 390 × 900, 1440 × 900 | Tested the entry screen. Email and provider controls rendered. Signup and code delivery were untested. |
| 3 | `/app` → `/signin` | Anonymous | 390 × 900, 1440 × 900 | Tested the access boundary. Navigation landed at sign-in. |
| 4 | Onboarding, profile correction, publish and reload | Isolated artist | — | Inaccessible. No reusable isolated session or database binding was available. Publication and persisted edits remain unverified. |
| 5 | Synthetic public profile, Home and Music | Anonymous | Home at 390 × 900 and 1440 × 900. Music also at 768 × 900. | Tested the profile render and Music navigation. The fixture showed an empty release state at all three widths. Catalog and identity accuracy for a populated profile were untested. |
| 6 | Create a Smart Link, open it as a fan, choose a service, verify attribution | Isolated artist and anonymous fan | — | Creation and attribution were inaccessible. Populated fan playback and service routing were untested with this sparse fixture. |
| 7 | Public Ask Jovie, launcher, composer and close | Anonymous | 390 × 900, 768 × 900, 1440 × 900 | Tested keyboard activation and focus. Enter opened the dialog and focused the composer. The composer accepted “Where can I listen to your latest release?” locally. Keyboard activation of Close restored launcher focus at all three widths. |
| 8 | Answer a release question and a question with no grounded answer | Anonymous fan or isolated artist, as applicable | — | Public question submission and answers were untested. Authenticated chat remained inaccessible. |
| 9 | `/pricing` and paid value | Anonymous, then isolated artist | 390 × 900, 1440 × 900 for public entry | Tested visible plan information. Desktop showed the plan cards side by side and mobile stacked them. Paid checkout, return, entitlement and artist comprehension remain unverified. |

The keyboard replay began by focusing the launcher directly. It covers focus transfer into and out of Ask Jovie. The earlier mobile navigation Menu focus finding is a separate control with separate custody. The walkthrough supplies partial functional evidence. Overall artist outcome parity and visual craft across the full journey remain uncertified.

## Findings and existing repair owners

The November 29 inventory covered 4,018 distinct open Jovie Linear issues across backlog, unstarted, started and triage and 93 open Jovie repository PRs. Related work was reviewed against the actual controls and proof gaps below. These counts describe a point-in-time inventory.

| Finding or evidence gap | Existing owner and disposition |
| --- | --- |
| Ask Jovie composer and launcher focus | [JOV-10715](https://linear.app/jovie/issue/JOV-10715) and [PR #24379](https://github.com/JovieInc/Jovie/pull/24379). The PR merged as `ae1f45c72d14b18fbfab1fd489dc8cdafeaa4601`. GitHub ancestry confirms that commit is in the served build. The exact-build replay passed at all three widths. |
| Public profile Menu focus and layout | [JOV-6929](https://linear.app/jovie/issue/JOV-6929) remains the home for the prior Menu finding, with design-system custody under [JOV-6220](https://linear.app/jovie/issue/JOV-6220). The current Ask Jovie result supplies no Menu verification. |
| Isolated onboarding, write persistence and paid return | [JOV-8250](https://linear.app/jovie/issue/JOV-8250) owns the isolated golden path. [JOV-9826](https://linear.app/jovie/issue/JOV-9826) owns canary reset. A reusable authorized session, isolated data and Stripe test binding are required to replay these steps. |
| Populated profile, release destinations and Smart Link evidence | [JOV-10707](https://linear.app/jovie/issue/JOV-10707), [JOV-5132](https://linear.app/jovie/issue/JOV-5132) and [JOV-9626](https://linear.app/jovie/issue/JOV-9626) retain content, profile and production Smart Link evidence custody. A verified populated fixture is required for the release and attribution checks. |

For a confirmed regression, record the route, role, viewport, action, observed result and served build in the incumbent issue. The owning writer qualifies the repair on its exact PR head and ships through the normal review and merge path. Once production serves a generation containing that merge, replay the original action under the same role and viewport and attach the outcome to the incumbent issue. Keep the outcome unverified while either deployed ancestry or the rendered replay is missing.
