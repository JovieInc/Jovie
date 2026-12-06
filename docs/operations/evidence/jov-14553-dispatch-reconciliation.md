# JOV-14553 dispatch reconciliation

Summer raised JOV-14553 on November 22, 2026 after JOV-12609 remained in
Backlog beyond the 15-minute delegation SLO. The reported cause was
`gem-backlog-state-unobserved`. [Dispatch alert](https://linear.app/jovie/issue/JOV-14553/dispatch-stalled-jov-12609-delegated-45-min-ago-still-backlog)

The desktop recovery had already shipped when the delegation was recorded.

| Event                                                                        | UTC                | Evidence                                                                                                                                                                  |
| ---------------------------------------------------------------------------- | ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Stale draft retargeting fix merged                                           | November 14, 21:10 | [PR #25549](https://github.com/JovieInc/Jovie/pull/25549)                                                                                                                 |
| Desktop v26.11.3 published with the universal DMG, ZIP, and updater manifest | November 14, 23:35 | [Release](https://github.com/JovieInc/Jovie/releases/tag/v26.11.3), [production publish job](https://github.com/JovieInc/Jovie/actions/runs/43653003297/job/132625460834) |
| Summer recorded delegation                                                   | November 22, 14:36 | [Dispatch alert](https://linear.app/jovie/issue/JOV-14553/dispatch-stalled-jov-12609-delegated-45-min-ago-still-backlog)                                                  |

On December 5, Linear still showed JOV-12609 in Backlog with Tim White
assigned and PR #25549 attached. The GitHub comparison confirms the fix merge
is an ancestor of the published release target. The publication fulfills the
desktop release outcome. The delegation acceptance for the November 22 alert
remains unverified. Reconcile the existing issue against its merge and release
receipts before assigning further desktop work.
[Desktop issue](https://linear.app/jovie/issue/JOV-12609/desktop-release-an-empty-production-draft-from-a-failed-run-blocks)
[Commit comparison](https://github.com/JovieInc/Jovie/compare/7154bd9282035e9598c235a0afe1c906505c2f70...875bd2e9823e8915cb823180330ed268ced1a7b1)
