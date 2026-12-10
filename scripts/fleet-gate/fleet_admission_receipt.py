#!/usr/bin/env python3
"""Bounded Auto-Enroll admission projection for jovie-fleet-gate/v1."""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path
from typing import Any

_SYMPHONY_DIR = Path(__file__).resolve().parent
if str(_SYMPHONY_DIR) not in sys.path:
    sys.path.insert(0, str(_SYMPHONY_DIR))

from closure_health import (  # noqa: E402 - sibling executable module
    issue_intake_allowed,
)
from scoped_admission import build_scoped_admission  # noqa: E402

SCHEMA = "jovie-fleet-gate/v1"
CLOSURE_HEALTH_SCHEMA = "jovie-closure-health/v1"
# This incident-only guard is separate from provider-local adaptive capacity.
UNBOUND_REPAIR_MAX_CONCURRENT_CEILING = 40
PROMOTION_MODES = frozenset(
    {
        "normal",
        "isolated-only",
        "controller-repair-only",
        "draft-only",
        "hold-intake",
        "blocked",
    }
)
STATES = frozenset({"GREEN", "AMBER", "RED"})
INTEGRITY_STATUSES = frozenset({"clear", "resolved", "active", "invalid"})
CLOSURE_STATUSES = frozenset({"healthy", "grace", "red"})
MAX_ADMISSION_JSON_BYTES = 32 * 1024
DIAGNOSTIC_INVENTORY_KEYS = frozenset(
    {
        "classifications",
        "changedFileEvidence",
        "duplicateIssueLanes",
        "dispositions",
        "unclassified",
        "expiredHolds",
        "episodes",
        "stackHealth",
        "repairActions",
    }
)

class AdmissionProjectionError(ValueError):
    """The source receipt cannot produce a typed admission projection."""

def _require_mapping(value: object, name: str) -> dict[str, Any]:
    if not isinstance(value, dict):
        raise AdmissionProjectionError(f"{name} is missing or is not an object")
    return value


def _require_bool(value: object, name: str) -> bool:
    if not isinstance(value, bool):
        raise AdmissionProjectionError(f"{name} must be boolean")
    return value


def _require_str(value: object, name: str) -> str:
    if not isinstance(value, str) or not value:
        raise AdmissionProjectionError(f"{name} must be a non-empty string")
    return value


def _hex_sha(value: object, name: str) -> str:
    sha = _require_str(value, name)
    if len(sha) != 40 or any(character not in "0123456789abcdef" for character in sha):
        raise AdmissionProjectionError(f"{name} must be an exact lowercase SHA")
    return sha


def _project_reasons(value: object) -> list[dict[str, str]]:
    if not isinstance(value, list):
        raise AdmissionProjectionError("reasons must be a list")
    projected: list[dict[str, str]] = []
    for index, reason in enumerate(value):
        item = _require_mapping(reason, f"reasons[{index}]")
        projected.append(
            {
                "code": _require_str(item.get("code"), f"reasons[{index}].code"),
                "layer": _require_str(item.get("layer"), f"reasons[{index}].layer"),
                "severity": _require_str(
                    item.get("severity"), f"reasons[{index}].severity"
                ),
                "detail": _require_str(item.get("detail"), f"reasons[{index}].detail"),
            }
        )
    return projected


def _project_closure_health(value: object) -> dict[str, Any]:
    signal = _require_mapping(value, "signals.closureHealth")
    status = signal.get("status")
    if status not in CLOSURE_STATUSES:
        raise AdmissionProjectionError("closure health status is invalid")
    reasons = signal.get("reasons")
    if not isinstance(reasons, list) or not all(
        isinstance(reason, str) for reason in reasons
    ):
        raise AdmissionProjectionError("closure health reasons are malformed")
    projected = {
        "schema": CLOSURE_HEALTH_SCHEMA,
        "status": status,
        "authority": "Summer",
        "newIssueIntakeAllowed": _require_bool(
            signal.get("newIssueIntakeAllowed"),
            "signals.closureHealth.newIssueIntakeAllowed",
        ),
        "promotionContinues": True,
        "remediationContinues": True,
        "reasons": list(reasons),
    }
    if projected["newIssueIntakeAllowed"] is not issue_intake_allowed(status, reasons):
        raise AdmissionProjectionError("closure health status contradicts intake signal")
    if signal.get("schema") != CLOSURE_HEALTH_SCHEMA:
        raise AdmissionProjectionError("closure health signal schema is invalid")
    if signal.get("authority") != "Summer":
        raise AdmissionProjectionError("closure health authority is not Summer")
    if signal.get("promotionContinues") is not True:
        raise AdmissionProjectionError("closure health signal must preserve promotion")
    if signal.get("remediationContinues") is not True:
        raise AdmissionProjectionError("closure health signal must preserve remediation")
    observed_at = signal.get("observedAt")
    if isinstance(observed_at, str) and observed_at:
        projected["observedAt"] = observed_at
    return projected


def _project_signals(value: object) -> dict[str, Any]:
    signals = _require_mapping(value, "signals")
    main = _require_mapping(signals.get("main"), "signals.main")
    production = _require_mapping(signals.get("production"), "signals.production")
    integrity = _require_mapping(signals.get("integrity"), "signals.integrity")
    integrity_status = integrity.get("status")
    if integrity_status not in INTEGRITY_STATUSES:
        raise AdmissionProjectionError("signals.integrity.status is invalid")
    main_status = _require_str(main.get("status"), "signals.main.status")
    production_status = _require_str(
        production.get("status"), "signals.production.status"
    )
    projected_main: dict[str, Any] = {
        "status": main_status,
        "sha": _hex_sha(main.get("sha"), "signals.main.sha"),
    }
    # JOV-4970: carry the exact main-health reason and required/optional check
    # classification through the bounded projection so an owner can tell a real
    # red main from an optional pending workflow.
    for key in ("reason", "combinedStatus"):
        value = main.get(key)
        if isinstance(value, str) and value:
            projected_main[key] = value
    if main.get("generationVerified") is True or main.get("generationVerified") is False:
        projected_main["generationVerified"] = main["generationVerified"]
    contract = main.get("contract")
    if isinstance(contract, dict) and isinstance(contract.get("version"), str):
        projected_main["contractVersion"] = contract["version"]
    marker = main.get("marker")
    if isinstance(marker, dict) and isinstance(marker.get("verified"), bool):
        projected_main["marker"] = {
            "name": marker.get("name"),
            "verified": marker["verified"],
            "stale": marker.get("stale") is True,
        }
    for key in ("pendingChecks", "failedChecks", "foreignFailures"):
        names = main.get(key)
        if isinstance(names, list) and all(isinstance(name, str) for name in names):
            projected_main[key] = names[:64]
    checks = main.get("checks")
    if isinstance(checks, list):
        degraded = [
            {
                "name": entry["name"],
                "classification": entry["classification"],
                "verdict": entry["verdict"],
            }
            for entry in checks
            if isinstance(entry, dict)
            and isinstance(entry.get("name"), str)
            and entry.get("classification") in {"required", "optional"}
            and entry.get("verdict") != "success"
        ]
        if degraded:
            projected_main["checks"] = degraded[:64]
    projected_production: dict[str, Any] = {"status": production_status}
    deployed = production.get("deployedSha")
    if isinstance(deployed, str) and deployed:
        projected_production["deployedSha"] = deployed
    dependencies = production.get("dependencies")
    if isinstance(dependencies, dict):
        projected_dependencies: dict[str, dict[str, str]] = {}
        for name, dependency in dependencies.items():
            if not isinstance(name, str) or not isinstance(dependency, dict):
                raise AdmissionProjectionError("production dependencies are malformed")
            projected_dependencies[name] = {
                "status": _require_str(
                    dependency.get("status"),
                    f"signals.production.dependencies.{name}.status",
                ),
                "detail": _require_str(
                    dependency.get("detail"),
                    f"signals.production.dependencies.{name}.detail",
                ),
            }
        projected_production["dependencies"] = projected_dependencies
    projected = {
        "main": projected_main,
        "production": projected_production,
        "integrity": {"status": integrity_status},
        "closureHealth": _project_closure_health(signals.get("closureHealth")),
    }
    controller = signals.get("controller")
    if isinstance(controller, dict) and isinstance(controller.get("status"), str):
        projected_controller = {"status": controller["status"]}
        for field in ("kind", "url", "source", "observedAt", "error"):
            candidate = controller.get(field)
            if isinstance(candidate, str) and candidate:
                projected_controller[field] = candidate
        active_runs = controller.get("activeRuns")
        if (
            isinstance(active_runs, int)
            and not isinstance(active_runs, bool)
            and active_runs >= 0
        ):
            projected_controller["activeRuns"] = active_runs
        projected["controller"] = projected_controller
    return projected


def _project_isolated(value: object) -> dict[str, Any]:
    admission = _require_mapping(value, "isolatedPromotionAdmission")
    return {
        "allowed": _require_bool(
            admission.get("allowed"), "isolatedPromotionAdmission.allowed"
        ),
        "deploymentsAllowed": _require_bool(
            admission.get("deploymentsAllowed"),
            "isolatedPromotionAdmission.deploymentsAllowed",
        ),
    }


def _require_unbound_repair_max_concurrent(value: object, *, allowed: bool) -> int:
    if (
        isinstance(value, bool)
        or not isinstance(value, int)
        or value < 0
        or value > UNBOUND_REPAIR_MAX_CONCURRENT_CEILING
        or (value == 0) == allowed
    ):
        raise AdmissionProjectionError("unbound repair maxConcurrent is invalid")
    return value


def _project_unbound_repair(value: object, promotion_mode: str) -> dict[str, Any]:
    if value is None:
        if promotion_mode == "hold-intake":
            raise AdmissionProjectionError(
                "hold-intake requires productionUnboundRepairAdmission"
            )
        return {
            "allowed": False,
            "condition": None,
            "mainSha": None,
            "deployedSha": None,
            "maxConcurrent": 0,
            "deploymentsAllowed": False,
        }
    admission = _require_mapping(value, "productionUnboundRepairAdmission")
    allowed = _require_bool(
        admission.get("allowed"), "productionUnboundRepairAdmission.allowed"
    )
    projected = {
        "allowed": allowed,
        "condition": admission.get("condition"),
        "mainSha": admission.get("mainSha"),
        "deployedSha": admission.get("deployedSha"),
        "maxConcurrent": admission.get("maxConcurrent"),
        "deploymentsAllowed": _require_bool(
            admission.get("deploymentsAllowed"),
            "productionUnboundRepairAdmission.deploymentsAllowed",
        ),
    }
    projected["maxConcurrent"] = _require_unbound_repair_max_concurrent(
        projected["maxConcurrent"], allowed=allowed
    )
    if projected["deploymentsAllowed"] is not False:
        raise AdmissionProjectionError("unbound repair deploymentsAllowed must be false")
    if allowed:
        if projected["condition"] != "production-deployment-unbound":
            raise AdmissionProjectionError("allowed unbound repair is unbound")
        _hex_sha(projected["mainSha"], "productionUnboundRepairAdmission.mainSha")
        deployed = projected["deployedSha"]
        if not isinstance(deployed, str) or len(deployed) < 7 or projected["mainSha"] == deployed:
            raise AdmissionProjectionError("allowed unbound repair SHAs are invalid")
    elif projected["condition"] is not None or projected["mainSha"] is not None or projected["deployedSha"] is not None:
        raise AdmissionProjectionError("denied unbound repair must not carry a bound identity")
    return projected


def _project_controller_repair(value: object, promotion_mode: str) -> dict[str, Any]:
    if value is None:
        if promotion_mode == "controller-repair-only":
            raise AdmissionProjectionError(
                "controller-repair-only requires controllerRepairAdmission"
            )
        return {
            "allowed": False,
            "condition": None,
            "mainSha": None,
            "deployedSha": None,
            "scope": None,
            "maxConcurrent": 0,
            "deploymentsAllowed": False,
            "runtimeActivationAllowed": False,
        }
    admission = _require_mapping(value, "controllerRepairAdmission")
    allowed = _require_bool(
        admission.get("allowed"), "controllerRepairAdmission.allowed"
    )
    projected = {
        "allowed": allowed,
        "condition": admission.get("condition"),
        "mainSha": admission.get("mainSha"),
        "deployedSha": admission.get("deployedSha"),
        "scope": admission.get("scope"),
        "maxConcurrent": admission.get("maxConcurrent"),
        "deploymentsAllowed": _require_bool(
            admission.get("deploymentsAllowed"),
            "controllerRepairAdmission.deploymentsAllowed",
        ),
        "runtimeActivationAllowed": _require_bool(
            admission.get("runtimeActivationAllowed"),
            "controllerRepairAdmission.runtimeActivationAllowed",
        ),
    }
    if projected["deploymentsAllowed"] is not False or projected["runtimeActivationAllowed"] is not False:
        raise AdmissionProjectionError("controller repair cannot authorize deployment or runtime")
    if allowed:
        if promotion_mode != "controller-repair-only":
            raise AdmissionProjectionError("controller repair authority contradicts promotionMode")
        if projected["condition"] != "controller-failure":
            raise AdmissionProjectionError("allowed controller repair condition is invalid")
        if projected["scope"] != "github-approved-exact-repository-pr-head-main-path-set":
            raise AdmissionProjectionError("allowed controller repair scope is invalid")
        if projected["maxConcurrent"] != 1:
            raise AdmissionProjectionError("allowed controller repair must have maxConcurrent 1")
        _hex_sha(projected["mainSha"], "controllerRepairAdmission.mainSha")
        deployed = projected["deployedSha"]
        if not isinstance(deployed, str) or len(deployed) < 7:
            raise AdmissionProjectionError("allowed controller repair deployedSha is invalid")
    elif promotion_mode == "controller-repair-only":
        raise AdmissionProjectionError("controller-repair-only requires allowed repair authority")
    elif projected["scope"] not in {
        None,
        "github-approved-exact-repository-pr-head-main-path-set",
    }:
        raise AdmissionProjectionError("denied controller repair scope is invalid")
    elif any(
        projected[field] is not None
        for field in ("condition", "mainSha", "deployedSha")
    ) or projected["maxConcurrent"] != 0:
        raise AdmissionProjectionError("denied controller repair must not carry authority")
    return projected


def _project_review(value: object) -> dict[str, Any]:
    admission = _require_mapping(value, "reviewAdmission")
    projected = {
        "allowed": _require_bool(admission.get("allowed"), "reviewAdmission.allowed"),
        "required": _require_bool(
            admission.get("required"), "reviewAdmission.required"
        ),
        "authority": admission.get("authority"),
        "scope": admission.get("scope"),
        "headSha": admission.get("headSha"),
        "observedAt": admission.get("observedAt"),
        "reviewId": admission.get("reviewId"),
        "reviewer": admission.get("reviewer"),
        "reason": admission.get("reason"),
    }
    if projected["required"] is not True:
        raise AdmissionProjectionError("reviewAdmission.required must be true")
    if projected["authority"] != "Gem" or projected["scope"] != "exact-main-head":
        raise AdmissionProjectionError("reviewAdmission provenance is invalid")
    for field in ("observedAt", "reviewId", "reviewer", "reason"):
        value = projected[field]
        if value is not None and (not isinstance(value, str) or not value):
            raise AdmissionProjectionError(f"reviewAdmission.{field} is invalid")
    head_sha = projected["headSha"]
    if head_sha is not None:
        _hex_sha(head_sha, "reviewAdmission.headSha")
    if projected["allowed"] and (
        projected["reviewer"] != "Gem"
        or projected["reason"] != "fresh-exact-head-independent-review"
        or projected["reviewId"] is None
        or projected["observedAt"] is None
        or projected["headSha"] is None
    ):
        raise AdmissionProjectionError("allowed reviewAdmission is untrusted")
    return projected


def _validate_hold_intake_projection(projected: dict[str, Any]) -> None:
    if projected["promotionMode"] != "hold-intake":
        return
    signals = projected["signals"]
    reasons = {reason["code"] for reason in projected["reasons"]}
    if not reasons or not reasons <= {"controller-failure", "production-deployment-unbound"}:
        raise AdmissionProjectionError("hold-intake reasons are not bounded")
    if (
        projected["state"] != "AMBER"
        or signals["main"]["status"] != "green"
        or signals["production"]["status"] != "green"
        or signals["integrity"]["status"] not in {"clear", "resolved"}
        or signals.get("controller", {}).get("status") not in {"green", "failed", "parked"}
        or projected["promotionAdmission"]["allowed"]
        or projected["isolatedPromotionAdmission"]["allowed"]
    ):
        raise AdmissionProjectionError("hold-intake requires healthy source and clear integrity")
    review = projected["reviewAdmission"]
    if not review["allowed"] or review["headSha"] != signals["main"]["sha"]:
        raise AdmissionProjectionError("hold-intake requires allowed exact-main review")


def _validate_controller_repair_projection(projected: dict[str, Any]) -> None:
    repair = projected["controllerRepairAdmission"]
    if not repair["allowed"]:
        return
    if projected["state"] != "AMBER":
        raise AdmissionProjectionError("controller repair requires AMBER state")
    if projected["promotionAdmission"]["allowed"]:
        raise AdmissionProjectionError("controller repair cannot authorize promotion")
    if projected["isolatedPromotionAdmission"]["allowed"]:
        raise AdmissionProjectionError("controller repair cannot authorize isolation")
    deployment = projected.get("deploymentAdmission")
    if isinstance(deployment, dict) and deployment.get("allowed") is not False:
        raise AdmissionProjectionError("controller repair cannot authorize deployment")

    signals = projected["signals"]
    controller = signals.get("controller")
    if (
        not isinstance(controller, dict)
        or controller.get("status") != "failed"
        or controller.get("kind") != "symphony"
        or not isinstance(controller.get("url"), str)
        or not controller["url"]
        or not isinstance(controller.get("error"), str)
        or not controller["error"]
    ):
        raise AdmissionProjectionError(
            "controller repair requires failed Symphony observation provenance"
        )
    if (
        signals["main"].get("status") != "green"
        or signals["main"].get("sha") != repair["mainSha"]
        or signals["production"].get("status") != "green"
        or signals["production"].get("deployedSha") != repair["deployedSha"]
        or signals["integrity"].get("status") not in {"clear", "resolved"}
    ):
        raise AdmissionProjectionError("controller repair identity is not signal-bound")

    review = projected["reviewAdmission"]
    if not review["allowed"] or review["headSha"] != repair["mainSha"]:
        raise AdmissionProjectionError("controller repair requires exact-main review")

    allowed_reason_codes = {
        "controller-failure",
        "production-deployment-unbound",
    }
    reason_codes = {reason["code"] for reason in projected["reasons"]}
    if (
        "controller-failure" not in reason_codes
        or not reason_codes <= allowed_reason_codes
    ):
        raise AdmissionProjectionError("controller repair reasons are not bounded")

    closure = signals["closureHealth"]
    closure_admission = projected["closureAdmission"]
    if (
        closure.get("status") != closure_admission.get("status")
        or closure.get("reasons", []) != closure_admission.get("reasons", [])
    ):
        raise AdmissionProjectionError("controller repair closure evidence disagrees")
    closure_reasons = set(closure.get("reasons", []))
    closure_allowed = closure.get("status") == "healthy" or (
        closure.get("status") in {"grace", "red"}
        and closure_reasons <= {"queue-controller-red-over-10m"}
        and closure.get("newIssueIntakeAllowed") is False
    )
    if not closure_allowed:
        raise AdmissionProjectionError("controller repair closure evidence is unsafe")


def _project_closure_admission(value: object) -> dict[str, Any]:
    admission = _require_mapping(value, "closureAdmission")
    intake = _require_bool(
        admission.get("newIssueIntakeAllowed"),
        "closureAdmission.newIssueIntakeAllowed",
    )
    status = admission.get("status")
    if status not in CLOSURE_STATUSES:
        raise AdmissionProjectionError("closureAdmission status contradicts intake")
    admission_reasons = admission.get("reasons")
    if not isinstance(admission_reasons, list) or not all(
        isinstance(reason, str) for reason in admission_reasons
    ):
        raise AdmissionProjectionError("closureAdmission reasons are malformed")
    if intake is not issue_intake_allowed(status, admission_reasons):
        raise AdmissionProjectionError("closureAdmission status contradicts intake")
    if (
        admission.get("authority") != "Summer"
        or admission.get("promotionContinues") is not True
        or admission.get("remediationContinues") is not True
    ):
        raise AdmissionProjectionError("closureAdmission must preserve Summer promotion")
    projected = {
        "allowed": _require_bool(admission.get("allowed"), "closureAdmission.allowed"),
        "newIssueIntakeAllowed": intake,
        "newImplementationAllowed": _require_bool(
            admission.get("newImplementationAllowed"),
            "closureAdmission.newImplementationAllowed",
        ),
        "fallbackPrGenerationAllowed": _require_bool(
            admission.get("fallbackPrGenerationAllowed"),
            "closureAdmission.fallbackPrGenerationAllowed",
        ),
        "authority": "Summer",
        "status": status,
        "promotionContinues": True,
        "remediationContinues": True,
    }
    for field in ("allowed", "newImplementationAllowed", "fallbackPrGenerationAllowed"):
        if projected[field] is not intake:
            raise AdmissionProjectionError(f"closureAdmission.{field} contradicts intake")
    reasons = admission.get("reasons")
    if isinstance(reasons, list) and all(isinstance(reason, str) for reason in reasons):
        projected["reasons"] = list(reasons)
    products = admission.get("products")
    if isinstance(products, dict) and products:
        projected_products: dict[str, dict[str, Any]] = {}
        for product_id, row in products.items():
            if not isinstance(product_id, str) or not product_id or not isinstance(row, dict):
                raise AdmissionProjectionError("closureAdmission.products is malformed")
            product_status = row.get("status")
            product_intake = _require_bool(
                row.get("newIssueIntakeAllowed"),
                f"closureAdmission.products.{product_id}.newIssueIntakeAllowed",
            )
            if product_status not in CLOSURE_STATUSES:
                raise AdmissionProjectionError(
                    f"closureAdmission.products.{product_id}.status is invalid"
                )
            if product_intake is not issue_intake_allowed(
                product_status, row.get("reasons")
            ):
                raise AdmissionProjectionError(
                    f"closureAdmission.products.{product_id} contradicts intake"
                )
            if row.get("remediationContinues") is not True:
                raise AdmissionProjectionError(
                    f"closureAdmission.products.{product_id} must preserve remediation"
                )
            projected_products[product_id] = {
                "productId": product_id,
                "status": product_status,
                "newIssueIntakeAllowed": product_intake,
                "promotionContinues": True,
                "remediationContinues": True,
            }
            product_reasons = row.get("reasons")
            if isinstance(product_reasons, list) and all(
                isinstance(reason, str) for reason in product_reasons
            ):
                projected_products[product_id]["reasons"] = list(product_reasons)
        projected["products"] = projected_products
    return projected


def _project_cohort(value: object, promotion_mode: str, intake: bool) -> dict[str, Any]:
    cohort = _require_mapping(value, "alreadyAdmittedCohort")
    preserve = _require_bool(cohort.get("preserve"), "alreadyAdmittedCohort.preserve")
    new_intake = _require_bool(
        cohort.get("newIntakeAllowed"), "alreadyAdmittedCohort.newIntakeAllowed"
    )
    if promotion_mode == "hold-intake":
        if preserve is not True:
            raise AdmissionProjectionError(
                "hold-intake must preserve the admitted cohort"
            )
        # Runtime containment may impose a stricter intake hold than closure.
        # A receipt can narrow authority, never bypass a closure intake hold.
        if new_intake and not intake:
            raise AdmissionProjectionError(
                "alreadyAdmittedCohort.newIntakeAllowed bypasses closure intake"
            )
    projected: dict[str, Any] = {
        "preserve": preserve,
        "newIntakeAllowed": new_intake,
    }
    semantics = cohort.get("semantics")
    if isinstance(semantics, str) and semantics:
        projected["semantics"] = semantics
    return projected


def _reject_inventories(value: object, path: str) -> None:
    if isinstance(value, dict):
        leaked = DIAGNOSTIC_INVENTORY_KEYS.intersection(value)
        if leaked:
            raise AdmissionProjectionError(
                f"{path} leaked diagnostic inventories: {sorted(leaked)}"
            )
        for key, child in value.items():
            _reject_inventories(child, f"{path}.{key}")
    elif isinstance(value, list):
        for index, child in enumerate(value):
            _reject_inventories(child, f"{path}[{index}]")


def project_fleet_admission_receipt(
    receipt: object, request: object | None = None
) -> dict[str, Any]:
    """Return a bounded jovie-fleet-gate/v1 admission projection."""
    source = _require_mapping(receipt, "fleet receipt")
    if source.get("schema") != SCHEMA:
        raise AdmissionProjectionError(f"schema must be {SCHEMA}")
    promotion_mode = source.get("promotionMode")
    if promotion_mode not in PROMOTION_MODES:
        raise AdmissionProjectionError("promotionMode is missing or invalid")
    state = source.get("state")
    if state not in STATES:
        raise AdmissionProjectionError("state must be GREEN, AMBER, or RED")
    closure_admission = _project_closure_admission(source.get("closureAdmission"))
    review_admission = _project_review(source.get("reviewAdmission"))
    isolated = _project_isolated(source.get("isolatedPromotionAdmission"))
    promotion = _require_mapping(source.get("promotionAdmission"), "promotionAdmission")
    work = _require_mapping(source.get("workAdmission"), "workAdmission")
    projected: dict[str, Any] = {
        "schema": SCHEMA,
        "observedAt": _require_str(source.get("observedAt"), "observedAt"),
        "state": state,
        "promotionMode": promotion_mode,
        "reasons": _project_reasons(source.get("reasons")),
        "signals": _project_signals(source.get("signals")),
        "reviewAdmission": review_admission,
        "promotionAdmission": {
            "allowed": _require_bool(
                promotion.get("allowed"), "promotionAdmission.allowed"
            )
        },
        "isolatedPromotionAdmission": isolated,
        "productionUnboundRepairAdmission": _project_unbound_repair(
            source.get("productionUnboundRepairAdmission"), promotion_mode
        ),
        "controllerRepairAdmission": _project_controller_repair(
            source.get("controllerRepairAdmission"), promotion_mode
        ),
        "closureAdmission": closure_admission,
        "alreadyAdmittedCohort": _project_cohort(
            source.get("alreadyAdmittedCohort"),
            promotion_mode,
            closure_admission["newIssueIntakeAllowed"],
        ),
        "workAdmission": {
            "allowed": _require_bool(work.get("allowed"), "workAdmission.allowed"),
            "newIssueLeaseAllowed": _require_bool(
                work.get("newIssueLeaseAllowed"), "workAdmission.newIssueLeaseAllowed"
            ),
        },
    }
    deployment = source.get("deploymentAdmission")
    if isinstance(deployment, dict):
        projected["deploymentAdmission"] = {
            "allowed": _require_bool(
                deployment.get("allowed"), "deploymentAdmission.allowed"
            )
        }
    if (
        projected["signals"]["closureHealth"]["newIssueIntakeAllowed"]
        is not closure_admission["newIssueIntakeAllowed"]
    ):
        raise AdmissionProjectionError("closure signal and admission disagree")
    _validate_hold_intake_projection(projected)
    _validate_controller_repair_projection(projected)
    if request is not None:
        projected["scopedAdmission"] = build_scoped_admission(source, request)
    _reject_inventories(projected, "admission")
    encoded = json.dumps(projected, separators=(",", ":"), sort_keys=True)
    if len(encoded.encode("utf-8")) > MAX_ADMISSION_JSON_BYTES:
        raise AdmissionProjectionError(
            "admission projection exceeds the Auto-Enroll transport bound"
        )
    return projected


def main() -> int:
    try:
        parser = argparse.ArgumentParser()
        parser.add_argument("--request", type=Path)
        args = parser.parse_args()
        receipt = json.load(sys.stdin)
        request = json.load(args.request.open(encoding="utf-8")) if args.request else None
        projection = project_fleet_admission_receipt(receipt, request)
        json.dump(projection, sys.stdout, separators=(",", ":"), sort_keys=True)
        sys.stdout.write("\n")
        return 0
    except (AdmissionProjectionError, json.JSONDecodeError, TypeError, ValueError) as error:
        print(f"::error::Fleet admission projection failed: {error}", file=sys.stderr)
        return 2


if __name__ == "__main__":
    raise SystemExit(main())
