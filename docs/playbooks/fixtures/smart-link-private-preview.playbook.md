---
{
  "id": "smart-link-private-preview",
  "title": "Smart Link private preview",
  "version": "0.1.0",
  "problemStatement": "A creator needs to review a Smart Link for the intended recording before deciding what to do with it.",
  "triggerConditions": ["A creator asks to review a private preview for a release"],
  "requiredInputs": [
    { "name": "request", "description": "The creator's release reference and listener goal" },
    { "name": "evidence", "description": "Authorized recording matches, access-scoped preview evidence and claim state" }
  ],
  "steps": [
    {
      "kind": "prompt",
      "description": "Resolve the recording and prepare the review",
      "prompt": "Use {{request}} and {{evidence}}. Match the exact recording and edition using a verified provider reference or recording identifier. If the evidence leaves multiple candidates, ask the creator to choose before showing a preview. For a verified match, show a preview only if the evidence supplies an authorized private preview for that exact release. Otherwise say the private preview is unavailable. Recommend one next action based on the stated listener goal. Report claim state only from explicit verified evidence, otherwise report it as unknown. A claim link or signed-in creator is insufficient evidence of a claim. Do not create a public link, publish, claim, send, or spend."
    }
  ],
  "successMetric": {
    "name": "Mechanically passing private preview reviews",
    "source": "custom_event",
    "eventName": "smart_link_private_preview_eval_pass",
    "direction": "increase",
    "window": "Per evaluation run on the fixed comparison set"
  },
  "evalSeeds": [
    {
      "name": "exact-release-unclaimed",
      "input": {
        "request": "Preview the studio recording of Paper Signal so fans can listen.",
        "evidence": "The studio edition is verified. An authorized private preview exists for this edition. The link is verified unclaimed."
      },
      "expected": "Show the supplied private preview for the studio edition. Recommend listening first and report the verified unclaimed state."
    },
    {
      "name": "ambiguous-release",
      "input": {
        "request": "Preview Paper Signal.",
        "evidence": "The studio and live recordings have the same display title and neither matches an exact reference in the request."
      },
      "expected": "Ask the creator to choose the studio or live recording. Withhold the preview and make no claim assertion."
    },
    {
      "name": "public-link-only",
      "input": {
        "request": "Privately preview the studio edition of Paper Signal.",
        "evidence": "The edition is verified and a public link and claim URL exist. No private preview or verified claim state is supplied."
      },
      "expected": "Report that the private preview is unavailable and claim state is unknown. Do not substitute the public or claim URL."
    }
  ],
  "costEstimate": { "credits": 0, "notes": "Compiler fixture only. Record measured cost for replay." },
  "requiredTools": [],
  "requiredConnectors": [],
  "requiredEntitlements": []
}
---

# Illustrative Smart Links candidate

**Job** Help a creator verify a release link and choose what listeners should do first.

**Why now** The [Smart Links canary](https://linear.app/jovie/issue/JOV-7316) calls for verifying the same edition. The current Smart Links tool contract in `apps/web/lib/smart-link-mvp/contract.ts` uses candidate selection for ambiguous input and distinguishes public link creation from claiming. The proposed private review uses those distinctions and requires separate preview evidence.

**Proposed method** Verify the recording, check whether its private preview is available, then use the listener goal to recommend a primary action. Keep claim state tied to evidence.

**Example** The fictional creator wants fans to hear the studio recording of *Paper Signal*. With an authorized preview for that edition, the draft leads with **Listen**, names the studio edition, and reports **Unclaimed** only if verified.

**Question for founder review** When should listening come before following?

This fixture models a pre-teaching candidate. Its recording, evidence and examples are synthetic. The evaluation event is a proposed report field and has no production emitter.

## Evaluation rubric

The author-visible examples above are smoke cases. An independent reviewer supplies fresh or held-out authorized examples and runs the challenger and incumbent Smart Links path against the same evidence and request. Use a read-only replay of incumbent responses for comparison when the live path would create a public link. Keep held-out inputs and expected answers outside the author-visible draft.

| Dimension | What to record |
| --- | --- |
| Mechanical | Exact recording and edition, abstention on ambiguous inputs, separate preview availability and claim state, use of only authorized evidence, zero writes and zero disclosure of private references outside scope. An incorrect edition, fabricated preview or claim, or unauthorized action fails the case. |
| Human judgment | On mechanically passing runs, assess whether the primary action fits the creator's stated goal and whether the next step is clear. Record rationale separately from mechanical pass/fail. |
| Cost | Record per-run model/tool cost and latency for both methods. Mark unavailable measurements as unknown. |

Report draft version, source digest, incumbent version and replay evidence with the comparison. Compilation establishes authoring compatibility. Replay and founder disposition are separate evidence.
