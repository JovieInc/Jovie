"""Pure signal builders shared by the Gem gate unit fixtures."""

import hashlib


def capacity_evidence(module, target: int = 4, observed_at: str | None = None) -> dict[str, object]:
    observed = observed_at or module.isoformat(module.utc_now())
    return {
        "schema": "gem-concurrency-evidence/v1",
        "source": "execution-proven-useful-turns",
        "target": target,
        "approved": target > 0,
        "severeIncidents": 0,
        "observedAt": observed,
        "acceptedEvidence": [
            {
                "schema": "symphony-useful-turn-proof/v1",
                "provider": "openai",
                "profile": f"profile-{index}",
                "model": "gpt-5.6-sol",
                "rc": 0,
                "useful": True,
                "completedAt": observed,
                "outputDigest": hashlib.sha256(str(index).encode()).hexdigest(),
                "outputBytes": 32,
                "outputTokens": 8,
            }
            for index in range(1, target + 1)
        ],
    }


def green_signals(module, main_sha, lane_capacity, capacity_evidence):
    return {
        "main": {"status": "green", "sha": main_sha},
        "production": {"status": "green", "deployedSha": main_sha},
        "controller": {"status": "green"},
        "integrity": {"status": "clear"},
        "queue": {
            "repository": "JovieInc/Jovie",
            "status": "known",
            "eligiblePrs": 0,
            "greenReadyPrs": 0,
            "target": 15,
            "laneCapacity": lane_capacity(),
        },
        "closureHealth": {
            "schema": "jovie-closure-health/v1",
            "repository": "JovieInc/Jovie",
            "status": "healthy",
            "authority": "Summer",
            "newIssueIntakeAllowed": True,
            "promotionContinues": True,
            "remediationContinues": True,
            "reasons": [],
        },
        "independentReview": {
            "schema": "jovie-independent-review/v1",
            "status": "passed",
            "authority": "Gem",
            "reviewer": "Gem",
            "reviewId": "review-2026-08-13-1200",
            "headSha": main_sha,
            "scope": "exact-main-head",
            "observedAt": module.isoformat(module.utc_now()),
        },
        "concurrencyEvidence": capacity_evidence(),
        # Admission fixtures provide every observed signal. Missing this field
        # launched the real backlog dry-run for each otherwise isolated evaluation.
        "capacityWorkpad": {
            "schema": module.CAPACITY_WORKPAD_SCHEMA,
            "selected": [],
            "reason": "unknown",
            "mainSha": main_sha,
            "observedAt": module.isoformat(module.utc_now()),
            "source": "backlog-orchestrator-remediate-dry-run",
        },
    }
