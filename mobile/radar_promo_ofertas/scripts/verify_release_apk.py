#!/usr/bin/env python3
"""Production release gate for Radar Promo Ofertas Android APKs.

Verifies signing pin, non-debuggable manifest, clean ABI packaging,
absence of debug Flutter/Vulkan artifacts, and generates fresh
validation reports (apk-manifest.txt, apk-signature.txt, SHA256SUMS).
"""

from __future__ import annotations

import argparse
import hashlib
import os
import re
import subprocess
import sys
import zipfile
from pathlib import Path

EXPECTED_PACKAGE = "br.com.radarpromo.radar_promo_ofertas"
ALLOWED_PERMISSIONS = {
    "android.permission.INTERNET",
    "android.permission.POST_NOTIFICATIONS",
}
FORBIDDEN_DEBUG_ENTRIES = (
    "assets/flutter_assets/kernel_blob.bin",
    "assets/flutter_assets/isolate_snapshot_data",
)
FORBIDDEN_DEBUG_SUFFIXES = (
    "libVkLayer_khronos_validation.so",
)


def fail(message: str) -> None:
    print(f"ERROR: {message}", file=sys.stderr)
    sys.exit(1)


def find_android_tool(tool_name: str) -> Path | None:
    android_home = os.environ.get("ANDROID_HOME") or os.environ.get("ANDROID_SDK_ROOT")
    if not android_home:
        return None
    build_tools = Path(android_home) / "build-tools"
    if not build_tools.is_dir():
        return None
    candidates = sorted(build_tools.glob(f"*/{tool_name}"))
    return candidates[-1] if candidates else None


def sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def verify_zip_contents(apk_path: Path, expected_abi: str | None, allow_debug: bool) -> dict[str, list[str]]:
    if not zipfile.is_zipfile(apk_path):
        fail(f"Not a valid APK/ZIP archive: {apk_path}")

    abi_libs: dict[str, list[str]] = {}
    with zipfile.ZipFile(apk_path, "r") as zf:
        names = zf.namelist()
        if not allow_debug:
            for forbidden in FORBIDDEN_DEBUG_ENTRIES:
                if forbidden in names:
                    fail(f"Debug artifact found inside release APK: {forbidden}")
            for name in names:
                if any(name.endswith(suffix) for suffix in FORBIDDEN_DEBUG_SUFFIXES):
                    fail(f"Debug native layer found inside release APK: {name}")

        for name in names:
            if name.startswith("lib/") and name.endswith(".so"):
                parts = name.split("/")
                if len(parts) == 3:
                    abi, lib_name = parts[1], parts[2]
                    abi_libs.setdefault(abi, []).append(lib_name)

    if not abi_libs:
        fail("APK does not contain any native libraries under lib/<abi>/")

    for abi, libs in sorted(abi_libs.items()):
        if "libflutter.so" not in libs:
            fail(
                f"ABI directory lib/{abi}/ is missing libflutter.so (found: {', '.join(sorted(libs))}). "
                "This causes crashes on devices matching that ABI."
            )

    if expected_abi:
        found_abis = sorted(abi_libs.keys())
        if found_abis != [expected_abi]:
            fail(
                f"Expected only ABI '{expected_abi}', but APK contains: {', '.join(found_abis)}"
            )

    return abi_libs


def verify_manifest(apk_path: Path, aapt2: Path, allow_debug: bool, manifest_out: Path | None) -> str:
    badging = subprocess.run(
        [str(aapt2), "dump", "badging", str(apk_path)],
        check=True,
        capture_output=True,
        text=True,
    ).stdout

    if f"package: name='{EXPECTED_PACKAGE}'" not in badging:
        fail(f"Unexpected package name in APK manifest (expected {EXPECTED_PACKAGE})")

    if not allow_debug and "application-debuggable" in badging:
        fail("APK is marked android:debuggable=true; refusing release verification")

    found_permissions = set(re.findall(r"uses-permission: name='([^']+)'", badging))
    unexpected = found_permissions - ALLOWED_PERMISSIONS
    if unexpected:
        fail(f"Unexpected Android permissions declared: {', '.join(sorted(unexpected))}")

    xmltree = subprocess.run(
        [str(aapt2), "dump", "xmltree", str(apk_path), "--file", "AndroidManifest.xml"],
        check=True,
        capture_output=True,
        text=True,
    ).stdout

    if "usesCleartextTraffic(0x010104ec)=(type 0x12)0x0" not in xmltree:
        fail("Manifest must enforce android:usesCleartextTraffic=\"false\"")
    if "allowBackup(0x01010280)=(type 0x12)0x0" not in xmltree:
        fail("Manifest must enforce android:allowBackup=\"false\"")

    if manifest_out:
        manifest_out.parent.mkdir(parents=True, exist_ok=True)
        manifest_out.write_text(badging, encoding="utf-8")

    return badging


def verify_signature(
    apk_path: Path,
    expected_sha256: str,
    apksigner: Path | None,
    apksigner_jar: Path | None,
    signature_out: Path | None,
) -> str:
    if apksigner_jar and apksigner_jar.is_file():
        cmd = ["java", "-jar", str(apksigner_jar), "verify", "--verbose", "--print-certs", str(apk_path)]
    elif apksigner and apksigner.is_file():
        cmd = [str(apksigner), "verify", "--verbose", "--print-certs", str(apk_path)]
    else:
        fail("Neither apksigner nor apksigner.jar was found")

    result = subprocess.run(cmd, check=False, capture_output=True, text=True)
    if result.returncode != 0:
        fail(f"apksigner verification failed:\n{result.stderr.strip() or result.stdout.strip()}")

    output = result.stdout
    expected_line = f"certificate SHA-256 digest: {expected_sha256.lower()}"
    if expected_line not in output.lower():
        fail("APK signing certificate SHA-256 does not match the preserved release pin")

    if signature_out:
        signature_out.parent.mkdir(parents=True, exist_ok=True)
        signature_out.write_text(output, encoding="utf-8")

    return output


def main() -> None:
    parser = argparse.ArgumentParser(description="Verify Radar Promo Ofertas release APK.")
    parser.add_argument("apk", type=Path, help="Path to the APK to verify")
    parser.add_argument("--expected-abi", default=None, help="Require an exact single ABI (e.g. arm64-v8a)")
    parser.add_argument("--cert-pin-file", type=Path, default=None, help="Path to signing-certificate.sha256")
    parser.add_argument("--cert-sha256", default=None, help="Expected signing certificate SHA-256 digest")
    parser.add_argument("--aapt2", type=Path, default=None, help="Path to aapt2 binary")
    parser.add_argument("--apksigner", type=Path, default=None, help="Path to apksigner binary")
    parser.add_argument("--apksigner-jar", type=Path, default=None, help="Path to apksigner.jar")
    parser.add_argument("--manifest-out", type=Path, default=None, help="Write fresh apk-manifest.txt")
    parser.add_argument("--signature-out", type=Path, default=None, help="Write fresh apk-signature.txt")
    parser.add_argument("--sha256-out", type=Path, default=None, help="Write SHA-256 checksum line")
    parser.add_argument("--allow-debug", action="store_true", help="Allow debug APK (test builds only)")
    args = parser.parse_args()

    apk_path: Path = args.apk
    if not apk_path.is_file():
        fail(f"APK file not found: {apk_path}")

    expected_pin = args.cert_sha256
    if not expected_pin and args.cert_pin_file:
        expected_pin = args.cert_pin_file.read_text(encoding="utf-8").strip().lower()
    if not expected_pin or not re.fullmatch(r"[0-9a-f]{64}", expected_pin.lower()):
        fail("A valid 64-char hex signing certificate SHA-256 pin is required")

    abi_libs = verify_zip_contents(apk_path, args.expected_abi, args.allow_debug)

    aapt2 = args.aapt2 or find_android_tool("aapt2")
    if not aapt2 or not aapt2.is_file():
        fail("aapt2 binary not found; set ANDROID_HOME or pass --aapt2")
    verify_manifest(apk_path, aapt2, args.allow_debug, args.manifest_out)

    apksigner = args.apksigner or find_android_tool("apksigner")
    apksigner_jar = args.apksigner_jar or find_android_tool("lib/apksigner.jar")
    verify_signature(apk_path, expected_pin, apksigner, apksigner_jar, args.signature_out)

    checksum = sha256_file(apk_path)
    if args.sha256_out:
        args.sha256_out.parent.mkdir(parents=True, exist_ok=True)
        args.sha256_out.write_text(f"{checksum}  {apk_path.name}\n", encoding="utf-8")

    print(
        f"OK: Verified {apk_path.name} ({apk_path.stat().st_size:,} bytes) | "
        f"ABIs={','.join(sorted(abi_libs))} | SHA-256={checksum}"
    )


if __name__ == "__main__":
    main()
