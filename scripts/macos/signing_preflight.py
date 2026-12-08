#!/usr/bin/env python3
"""Read-only acceptance check for a device-scoped Jovie Mac staging build.

Validates codesign, embedded provisioning profile, architecture slices, and
Keychain entitlements before dogfood or release promotion. No secrets are read
or written; only public signing material and plist/profile fields are inspected.

Environment overrides (all optional except signer pin when checking certs):

  JOVIE_MAC_BUNDLE_ID           Default: ie.jov.JovieMac.Development
  JOVIE_MAC_TEAM_ID             Default: G24T327LXT (Jovie Inc.)
  JOVIE_MAC_ENVIRONMENT         Default: staging (Info.plist JovieMacEnvironment)
  JOVIE_MAC_EXPECTED_SIGNER_SHA256
      SHA-256 of the Developer ID signing certificate (hex). When unset, profile
      and per-architecture cert checks that pin a specific signer are skipped.

Setup (Apple Developer portal, not automated here):

  1. Create or refresh a **macOS Development** (or Developer ID) provisioning
     profile for the bundle id above, **single device** (this Mac's provisioning
     UDID), with Keychain Access Groups limited to the app group.
  2. Export/install the profile into the .app you pass to this script
     (`Contents/embedded.provisionprofile`).
  3. Sign the app with the same certificate named in the profile.

See JOV-6748 and docs/macos/desktop-auth.md (Touch ID / signing foundation).
"""

from __future__ import annotations

import argparse
from datetime import datetime, timezone
from hashlib import sha256
import json
import os
from pathlib import Path
import plistlib
import subprocess
import sys
import tempfile

DEFAULT_BUNDLE_ID = "ie.jov.JovieMac.Development"
DEFAULT_TEAM = "G24T327LXT"
DEFAULT_ENVIRONMENT = "staging"


class PreflightError(Exception):
    pass


def require(condition: bool, message: str) -> None:
    if not condition:
        raise PreflightError(message)


def env(name: str, default: str) -> str:
    return os.environ.get(name, default).strip() or default


def tool(label: str, *command: str, cwd: Path | None = None) -> bytes:
    result = subprocess.run(command, cwd=cwd, capture_output=True, timeout=15)
    require(result.returncode == 0, f"{label} failed")
    return result.stdout


def application_id(team: str, bundle_id: str) -> str:
    return f"{team}.{bundle_id}"


def validate_app_identity(
    entitlements: dict, label: str, team: str, bundle_id: str
) -> None:
    app_id = application_id(team, bundle_id)
    require(
        entitlements.get("com.apple.application-identifier") == app_id,
        f"{label} has the wrong application identifier",
    )
    require(
        entitlements.get("com.apple.developer.team-identifier") == team,
        f"{label} has the wrong signing team",
    )


def validate_signed_entitlements(
    entitlements: dict, label: str, team: str, bundle_id: str
) -> None:
    validate_app_identity(entitlements, label, team, bundle_id)
    app_id = application_id(team, bundle_id)
    require(
        entitlements.get("keychain-access-groups") == [app_id],
        f"{label} must grant only the isolated Keychain group",
    )


def validate_profile(
    profile: dict,
    device_udid: str,
    now: datetime,
    team: str,
    bundle_id: str,
    expected_signer: str | None,
) -> None:
    require("OSX" in profile.get("Platform", ()), "Profile is not for macOS")
    require(profile.get("TeamIdentifier") == [team], "Profile has the wrong signing team")
    allowed_entitlements = profile.get("Entitlements", {})
    validate_app_identity(allowed_entitlements, "Profile", team, bundle_id)
    app_id = application_id(team, bundle_id)
    groups = allowed_entitlements.get("keychain-access-groups")
    require(
        groups in ([app_id], [f"{team}.*"]),
        "Profile does not allow the expected Keychain entitlement",
    )
    expiry = profile.get("ExpirationDate")
    require(
        isinstance(expiry, datetime)
        and expiry.replace(tzinfo=timezone.utc) > now,
        "Profile is expired or lacks a valid expiry",
    )
    devices = profile.get("ProvisionedDevices", [])
    require(not profile.get("ProvisionsAllDevices"), "Profile authorizes all devices")
    require(
        len(devices) == 1
        and isinstance(devices[0], str)
        and devices[0].casefold() == device_udid.casefold(),
        "Profile must authorize only this Mac",
    )
    if expected_signer:
        allowed_signers = {
            sha256(certificate).hexdigest()
            for certificate in profile.get("DeveloperCertificates", ())
        }
        require(
            expected_signer in allowed_signers,
            "Profile does not include the expected signing certificate",
        )


def validate_app(app: Path) -> None:
    team = env("JOVIE_MAC_TEAM_ID", DEFAULT_TEAM)
    bundle_id = env("JOVIE_MAC_BUNDLE_ID", DEFAULT_BUNDLE_ID)
    environment = env("JOVIE_MAC_ENVIRONMENT", DEFAULT_ENVIRONMENT)
    expected_signer = os.environ.get("JOVIE_MAC_EXPECTED_SIGNER_SHA256", "").strip() or None

    contents = app / "Contents"
    info = plistlib.loads((contents / "Info.plist").read_bytes())
    require(info.get("CFBundleIdentifier") == bundle_id, "Wrong Mac build bundle identifier")
    require(
        info.get("JovieMacEnvironment") == environment,
        f"Build is not configured for {environment}",
    )
    embedded = contents / "embedded.provisionprofile"
    require(embedded.is_file(), "Build has no embedded macOS provisioning profile")

    tool("Application signature verification", "/usr/bin/codesign", "--verify", "--deep", "--strict", str(app))
    profile = plistlib.loads(
        tool("Profile decoding", "/usr/bin/security", "cms", "-D", "-i", str(embedded))
    )
    hardware = json.loads(
        tool("Local Mac provisioning identity", "/usr/sbin/system_profiler", "SPHardwareDataType", "-json")
    )
    device = hardware["SPHardwareDataType"][0].get("provisioning_UDID")
    require(isinstance(device, str) and bool(device), "Local Mac provisioning identity is unavailable")
    validate_profile(profile, device, datetime.now(timezone.utc), team, bundle_id, expected_signer)

    executable_name = info.get("CFBundleExecutable")
    require(
        isinstance(executable_name, str)
        and bool(executable_name)
        and Path(executable_name).name == executable_name,
        "Bundle executable name is invalid",
    )
    executable = contents / "MacOS" / executable_name
    architectures = tool("Executable architectures", "/usr/bin/lipo", "-archs", str(executable)).decode().split()
    require(
        set(architectures) == {"arm64", "x86_64"},
        "Build does not contain both released Mac architectures",
    )
    for architecture in architectures:
        signed = ["/usr/bin/codesign", "--display", "--architecture", architecture]
        raw = tool(f"{architecture} entitlement extraction", *signed, "--entitlements", "-", str(app))
        validate_signed_entitlements(plistlib.loads(raw) if raw else {}, f"{architecture} signature", team, bundle_id)
        if expected_signer:
            with tempfile.TemporaryDirectory(prefix="jovie-public-signer-") as scratch:
                prefix = Path(scratch) / "public"
                tool(
                    f"{architecture} certificate extraction",
                    *signed,
                    f"--extract-certificates={prefix}",
                    str(app),
                )
                certificate = Path(f"{prefix}0")
                require(certificate.is_file(), f"{architecture} public signing certificate is unavailable")
                require(
                    sha256(certificate.read_bytes()).hexdigest() == expected_signer,
                    f"{architecture} is signed with a different certificate",
                )


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("app", type=Path, help="Path to JovieMac.app")
    args = parser.parse_args()
    try:
        validate_app(args.app.resolve(strict=True))
    except PreflightError as error:
        print(f"Signing preflight failed: {error}", file=sys.stderr)
        return 1
    except (
        OSError,
        ValueError,
        KeyError,
        IndexError,
        subprocess.TimeoutExpired,
    ) as error:
        print(
            f"Signing preflight could not read local evidence ({type(error).__name__})",
            file=sys.stderr,
        )
        return 1
    print("Signing preflight passed for this Mac. Authenticated device verification is still required.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())