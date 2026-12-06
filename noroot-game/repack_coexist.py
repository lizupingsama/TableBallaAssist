"""Repackage the coexisting embedded-guide APK with the latest payload loader.js."""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import shutil
import subprocess
import sys
import tempfile
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent
ASSET = "assets/poolguide/loader.js"
PACKAGE = "io.lizuping.poolguide.game"
LABEL = "台球大师·测试"
DEFAULT_SOURCE = ROOT / ".work" / "PoolGame-NoRoot-Coexist-3.2.1-pg5.apk"
DEFAULT_OUTPUT = ROOT.parent / "PoolGame-NoRoot-Coexist-3.2.1-pg21.apk"
DEFAULT_SDK = Path(os.environ.get(
    "ANDROID_HOME",
    r"C:\Program Files\Unity\Hub\Editor\2022.3.8f1c1\Editor\Data\PlaybackEngines\AndroidPlayer\SDK",
))


def sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(block)
    return digest.hexdigest()


def is_old_signature(name: str) -> bool:
    import re
    return bool(re.fullmatch(r"META-INF/(?:MANIFEST\.MF|[^/]+\.(?:SF|RSA|DSA|EC))", name, re.I))


def find_java() -> Path:
    candidates = []
    if os.environ.get("JAVA_HOME"):
        candidates.append(Path(os.environ["JAVA_HOME"]) / "bin" / "java.exe")
    which_java = shutil.which("java")
    if which_java:
        candidates.append(Path(which_java))
    candidates.extend([
        Path(r"C:\Program Files\Microsoft\jdk-17.0.21.102-hotspot\bin\java.exe"),
        Path(r"C:\Program Files\Unity\Hub\Editor\2022.3.8f1c1\Editor\Data\PlaybackEngines\AndroidPlayer\OpenJDK\bin\java.exe"),
    ])
    for cand in candidates:
        if cand.is_file():
            return cand
    raise FileNotFoundError("Could not find java.exe for apksigner")


def run(args: list[str | Path], timeout: int = 120) -> str:
    result = subprocess.run(
        [str(a) for a in args],
        capture_output=True,
        encoding="utf-8",
        errors="replace",
        timeout=timeout,
        creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
    )
    if result.returncode:
        raise RuntimeError(f"Command failed ({result.returncode}): {args}\n{result.stdout}\n{result.stderr}")
    return result.stdout


def clone_zipinfo(src_info: zipfile.ZipInfo) -> zipfile.ZipInfo:
    cloned = zipfile.ZipInfo(filename=src_info.filename, date_time=src_info.date_time)
    cloned.compress_type = src_info.compress_type
    cloned.comment = src_info.comment
    cloned.extra = src_info.extra
    cloned.create_system = src_info.create_system
    cloned.create_version = src_info.create_version
    cloned.extract_version = src_info.extract_version
    cloned.flag_bits = src_info.flag_bits
    cloned.volume = src_info.volume
    cloned.internal_attr = src_info.internal_attr
    cloned.external_attr = src_info.external_attr
    return cloned


def verify_apk(source_apk: Path, apk_path: Path, loader: bytes, tools: Path, java: Path) -> dict:
    with zipfile.ZipFile(source_apk) as before, zipfile.ZipFile(apk_path) as after:
        before_names = {n for n in before.namelist() if not is_old_signature(n)}
        after_names = {n for n in after.namelist() if not is_old_signature(n)}
        if len(after.namelist()) != len(set(after.namelist())):
            raise ValueError("Duplicate ZIP entries in output APK")
        if after_names != before_names:
            raise ValueError(f"ZIP entries mismatch: diff={after_names ^ before_names}")
        changed = sorted(n for n in before_names if before.read(n) != after.read(n))
        if changed != [ASSET]:
            raise ValueError(f"Expected only [{ASSET}] changed, got {changed}")
        if after.read(ASSET) != loader:
            raise ValueError("Embedded loader.js byte mismatch")

    with tempfile.TemporaryDirectory(prefix="poolgame-verify-") as tmpdir:
        local = Path(tmpdir) / "verify.apk"
        shutil.copy2(apk_path, local)
        badging = run([tools / "aapt.exe", "dump", "badging", local], timeout=30)
        if f"package: name='{PACKAGE}'" not in badging:
            raise ValueError("aapt badging missing expected package ID")
        if LABEL not in badging:
            raise ValueError("aapt badging missing expected app label")
        run([tools / "zipalign.exe", "-c", "-p", "4", local], timeout=60)
        run([java, "-jar", tools / "lib" / "apksigner.jar", "verify", "--verbose", local], timeout=60)

    return {
        "changed_entries": [ASSET],
        "loader_sha256": hashlib.sha256(loader).hexdigest(),
        "aapt_package_and_label": "passed",
        "zipalign_4": "passed",
        "apksigner_verify": "passed",
    }


def main() -> None:
    sys.stdout.reconfigure(encoding="utf-8")
    sys.stderr.reconfigure(encoding="utf-8")
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source-coexist", type=Path, default=DEFAULT_SOURCE)
    parser.add_argument("--output", type=Path, default=DEFAULT_OUTPUT)
    parser.add_argument("--sdk", type=Path, default=DEFAULT_SDK)
    args = parser.parse_args()

    source_apk = args.source_coexist.resolve()
    output_apk = args.output.resolve()
    if not source_apk.is_file():
        raise FileNotFoundError(f"Source coexist APK not found: {source_apk}")
    if output_apk == source_apk or output_apk.suffix.lower() != ".apk":
        raise ValueError("Output must be a distinct .apk file")

    tools = args.sdk.resolve() / "build-tools" / "34.0.0"
    for dep in (tools / "aapt.exe", tools / "zipalign.exe", tools / "lib" / "apksigner.jar"):
        if not dep.is_file():
            raise FileNotFoundError(str(dep))
    java = find_java()

    signing = ROOT / ".signing"
    key = signing / "poolgame.p12"
    password = signing / "password.txt"
    if not key.is_file() or not password.is_file():
        raise FileNotFoundError("Signing files missing in noroot-game/.signing")

    sys.path.insert(0, str(ROOT))
    from payload import build_payload
    loader = build_payload(package_name=PACKAGE).encode("utf-8")

    with tempfile.TemporaryDirectory(prefix="poolgame-pg18-") as tmpdir:
        work = Path(tmpdir)
        unsigned = work / "unsigned.apk"
        aligned = work / "aligned.apk"
        signed = work / "signed.apk"
        ks_password = work / "ks-password.txt"
        key_password = work / "key-password.txt"
        shutil.copy2(password, ks_password)
        shutil.copy2(password, key_password)

        with zipfile.ZipFile(source_apk, "r") as zin, zipfile.ZipFile(unsigned, "w") as zout:
            for info in zin.infolist():
                if is_old_signature(info.filename):
                    continue
                content = loader if info.filename == ASSET else zin.read(info.filename)
                zout.writestr(clone_zipinfo(info), content)

        run([tools / "zipalign.exe", "-f", "-p", "4", unsigned, aligned], timeout=120)
        run([
            java, "-jar", tools / "lib" / "apksigner.jar", "sign",
            "--ks", key,
            "--ks-key-alias", "poolgame",
            "--ks-pass", f"file:{ks_password}",
            "--key-pass", f"file:{key_password}",
            "--min-sdk-version", "24",
            "--out", signed,
            aligned,
        ], timeout=120)

        checks = verify_apk(source_apk, signed, loader, tools, java)
        output_apk.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(signed, output_apk)

    report = {
        "apk": str(output_apk),
        "package": PACKAGE,
        "label": LABEL,
        "bytes": output_apk.stat().st_size,
        "sha256": sha256(output_apk),
        "checks": checks,
    }
    print(json.dumps(report, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
