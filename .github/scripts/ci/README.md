# CI step scripts

[CI](../../workflows/ci.yml) declares all job IDs, names, triggers, dependencies,
permissions, runners, timeouts, applicability, and artifact actions. These
scripts hold Bash that already ran after checkout at the job's source SHA.
Each call keeps its original working directory, environment, and Bash options.

The table covers every job in the workflow. A script link in the workflow is
the entry point for moved logic. The remaining shell stays where its Actions
expression, credentials, checkout, or cross-job context is declared.

| Area | Job IDs | Responsibility |
| --- | --- | --- |
| Runner and workspace proof | `runner-image-offline-proof`, `runner-image-canary`, `ci-merge-group-workspace`, `ci-unit-runner-route`, `ci-lockfile-preflight` | Runner image evidence has local entry points after exact checkout. The pinned actions and prepared dependency workspace still own bootstrap. Runner routing reads the existing sparse trusted policy. |
| Intake and protected gates | `ci-path-changes`, `ci-merge-group-admission`, `ci-merge-group-supersede`, `ci-risk-classifier`, `ci-env-example-guard`, `ci-secret-scan`, `ci-golden-path-lock`, `ci-slop-guard`, `security-gate` | Path and placeholder checks run local scripts. Admission and cancellation keep their sparse trusted entry points and token boundaries. The secret scan and risk logic keep their existing selectors and tooling. |
| Rendered marketing evidence | `ci-visual-snapshot-compare`, `ci-visual-snapshot-homepage`, `ci-visual-marketing-dom`, `ci-visual-marketing-routes` | One build supplies the same three downstream consumers. The build smoke uses a script. The required visual capture commands stay visible to the comparator. Job conditions, artifact names, and artifact staging stay in the workflow. |
| Fast and structural gates | `ci-fast-typecheck`, `ci-fast-remaining`, `ci-fast-remaining-shards`, `ci-profile-admission-browser`, `ci-profile-viewport-sweep`, `ci-fast`, `ci-fast-structural-python`, `ci-fast-structural-web`, `ci-fast-structural-lanes`, `ci-fast-structural-lanes-shards`, `ci-knip` | Shared history-fetch start and wait scripts preserve the existing parallel setup. Coverage checks remain available after checkout. No-work receipt collection stays inline so it can run without a checkout. The required fan-ins and the existing lane runner retain their identities. The grandfathered incident service query stays in its declared workflow step. |
| Model-free evals and blog | `ci-promptfoo-evals`, `ci-golden-eval-set`, `ci-blog-content` | Existing commands own the eval suites. Blog classification and the qualification latency receipt use standalone scripts while the job still owns applicability and upload. |
| Database and migration | `neon-db`, `drizzle-migration-guard`, `ci-drizzle-check`, `ci-integration-ready`, `ci-pr-neon-migrate`, `ci-e2e-migrate` | Neon URL and artifact preparation use local scripts. Provider provisioning, migration credentials, and cleanup keep their current actions, conditions, and permissions. |
| Product build and promotion receipts | `ci-build-layout`, `ci-build-ovie`, `ci-typecheck-ovie`, `ci-storybook-surfaces`, `ci-apple-post-queue`, `ci-ios`, `ci-macos`, `ci-cross-product-integration`, `ci-product-lane-receipt`, `ci-build-public`, `ci-layout-guard` | Layout and Storybook also require the existing CI Risk Classifier verdict on merge groups before consuming runners. Native reusable workflows and producer/consumer contracts retain their event and artifact wiring. |
| Browser and performance | `ci-mobile-overflow`, `ci-lighthouse-pr`, `ci-lighthouse-dashboard-pr`, `ci-lighthouse-onboarding-pr`, `ci-lighthouse-admin-pr`, `ci-lighthouse-chat-pr`, `ci-a11y`, `ci-a11y-authed`, `ci-test-performance` | Lighthouse and a11y proof procedures have executable entries. Browser bootstrap, fixtures, credential selection, and rendered evidence uploads keep the existing boundaries. The visual comparator’s required commands remain visible in their three workflow steps. |
| Unit and coverage | `ci-unit-tests`, `ci-exact-head-coverage-shard`, `ci-exact-head-coverage` | Combined-head unit and coverage shards require the existing CI Risk Classifier verdict before consuming runners. Source/queue parity, matrix selection, same-attempt coverage, and the final coverage check are unchanged. |
| E2E | `ci-e2e-smoke`, `ci-admin-smoke`, `ci-e2e-tests`, `ci-smoke-required` | Quarantine loading moves after checkout. The Golden Path lane and its report now live in `.github/workflows/golden-path.yml` (JOV-16161), where the promotion wiring guard still sees the separate keyframe review command. Run bodies with GitHub interpolation, test identity setup, and cleanup retain their current environment and sequencing. |
| Preview and reporting | `ci-pr-vercel-preview`, `ci-summary` | Preview sanitation, readiness, and summary artifact assembly use separate scripts. The registered Vercel deployment creation remains in its workflow step. The workflow still provides conditions, credentials, artifact identity, and the advisory publication steps. |
| Queue and release fan-in | `main-queue-provenance`, `ci-merge-group-ready`, `ci-pr-ready`, `main-release-ready` | The cheap final verdicts stay in the workflow so they can use `needs` and publish the same checks. Only `ci-merge-group-ready` has a checkout: it also runs the merge group's structural-lanes, `ci-fast` and product-lane receipt steps, so the group waits for one runner instead of four (JOV-18258). Its verdict step reads no checked-out file. The full-suite claim is the last step of `ci-merge-group-ready`, not a later job. The post-verdict sparse release routing checkout stays narrow. |

On merge groups, the `ci-fast` step inside `PR Ready` reads the exact `ci-fast-remaining-shards` matrix result directly. The `ci-fast (remaining)` wrapper retains its existing role outside the queue. Both routes reject any selected result other than `success`.

Scripts in this directory receive values through the workflow environment.
Keep GitHub expressions in YAML. Commands that run before checkout stay
inline or use the existing trusted bootstrap. Preserve the exact source ref,
artifact producer identity, and secret scope when extracting another step.
