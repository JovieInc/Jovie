"""Unit tests for scripts/macos/signing_preflight.py (no codesign, no network)."""
from __future__ import annotations

from datetime import datetime, timedelta, timezone
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "macos"))
import signing_preflight as sp  # noqa: E402

TEAM = "G24T327LXT"
BUNDLE = "ie.jov.JovieMac.Development"
APP_ID = f"{TEAM}.{BUNDLE}"
NOW = datetime(2026, 12, 7, tzinfo=timezone.utc)
DEVICE = "00008132-000A123456789ABC"


def base_profile(**overrides):
    profile = {
        "Platform": ["OSX"],
        "TeamIdentifier": [TEAM],
        "Entitlements": {
            "com.apple.application-identifier": APP_ID,
            "com.apple.developer.team-identifier": TEAM,
            "keychain-access-groups": [APP_ID],
        },
        "ExpirationDate": NOW + timedelta(days=30),
        "ProvisionedDevices": [DEVICE],
        "ProvisionsAllDevices": False,
        "DeveloperCertificates": [b"cert-bytes"],
    }
    profile.update(overrides)
    return profile


class ProfileValidationTests(unittest.TestCase):
    def test_accepts_isolated_device_profile(self):
        sp.validate_profile(base_profile(), DEVICE, NOW, TEAM, BUNDLE, None)

    def test_rejects_multi_device_profile(self):
        with self.assertRaises(sp.PreflightError):
            sp.validate_profile(
                base_profile(ProvisionedDevices=[DEVICE, "other"]),
                DEVICE,
                NOW,
                TEAM,
                BUNDLE,
                None,
            )

    def test_rejects_expired_profile(self):
        with self.assertRaises(sp.PreflightError):
            sp.validate_profile(
                base_profile(ExpirationDate=NOW - timedelta(days=1)),
                DEVICE,
                NOW,
                TEAM,
                BUNDLE,
                None,
            )

    def test_pins_signer_when_expected_hash_set(self):
        import hashlib

        cert = b"pinned-cert"
        digest = hashlib.sha256(cert).hexdigest()
        sp.validate_profile(
            base_profile(DeveloperCertificates=[cert]),
            DEVICE,
            NOW,
            TEAM,
            BUNDLE,
            digest,
        )
        with self.assertRaises(sp.PreflightError):
            sp.validate_profile(
                base_profile(DeveloperCertificates=[b"other"]),
                DEVICE,
                NOW,
                TEAM,
                BUNDLE,
                digest,
            )


class IdentityTests(unittest.TestCase):
    def test_keychain_group_must_match_application_id(self):
        entitlements = {
            "com.apple.application-identifier": APP_ID,
            "com.apple.developer.team-identifier": TEAM,
            "keychain-access-groups": [APP_ID],
        }
        sp.validate_signed_entitlements(entitlements, "arm64 signature", TEAM, BUNDLE)

        with self.assertRaises(sp.PreflightError):
            sp.validate_signed_entitlements(
                {**entitlements, "keychain-access-groups": [f"{TEAM}.*"]},
                "arm64 signature",
                TEAM,
                BUNDLE,
            )


if __name__ == "__main__":
    unittest.main()