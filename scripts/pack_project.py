#!/usr/bin/env python3
"""Pack the clean quran-android source project (including single-copy offline assets) without APK, libs, build outputs, or signing keys."""
import hashlib
import os
import pathlib
import zipfile

ANDROID_ROOT = pathlib.Path(__file__).resolve().parents[1]
OUT_ZIP = ANDROID_ROOT.parent / "quran-android-project.zip"
OUT_SHA = ANDROID_ROOT.parent / "quran-android-project.zip.sha256"

EXCLUDED_TOP_DIRS = {
    "dist",
    "keystore",
    "audio-opus",
    "audio-opus-10k",
    "audio-opus-clean",
    "pages-compact",
    "__pycache__",
}

EXCLUDED_REL_PREFIXES = (
    "web/node_modules",
    "web/dist",
    "web/assets",
    "android/.gradle",
    "android/build",
    "android/app/build",
)

EXCLUDED_EXACT = {
    "android/local.properties",
    "signing.properties",
}

EXCLUDED_SUFFIXES = (".apk", ".jks", ".keystore", ".pyc", ".mp3")
STORED_SUFFIXES = (".ogg", ".webp")


def should_skip(rel_posix: str) -> bool:
    parts = rel_posix.split("/")
    if parts[0] in EXCLUDED_TOP_DIRS:
        return True
    if "__pycache__" in parts:
        return True
    for prefix in EXCLUDED_REL_PREFIXES:
        if rel_posix == prefix or rel_posix.startswith(prefix + "/"):
            return True
    if rel_posix in EXCLUDED_EXACT or parts[-1] in {"signing.properties", "local.properties"}:
        return True
    if rel_posix.lower().endswith(EXCLUDED_SUFFIXES):
        return True
    return False


def main() -> None:
    tmp_zip = OUT_ZIP.with_name(f".{OUT_ZIP.name}.{os.getpid()}.tmp")
    count = 0
    raw_bytes = 0
    try:
        with zipfile.ZipFile(tmp_zip, "w", allowZip64=True) as zf:
            for dirpath, dirnames, filenames in os.walk(ANDROID_ROOT):
                dirnames.sort()
                # Prune excluded directories early for speed
                kept_dirs = []
                for d in dirnames:
                    rel_d = (pathlib.Path(dirpath) / d).relative_to(ANDROID_ROOT).as_posix()
                    if not should_skip(rel_d):
                        kept_dirs.append(d)
                dirnames[:] = kept_dirs

                for fname in sorted(filenames):
                    fpath = pathlib.Path(dirpath) / fname
                    if not fpath.is_file():
                        continue
                    rel = fpath.relative_to(ANDROID_ROOT).as_posix()
                    if should_skip(rel):
                        continue
                    arcname = f"quran-android/{rel}"
                    compress = (
                        zipfile.ZIP_STORED
                        if rel.lower().endswith(STORED_SUFFIXES)
                        else zipfile.ZIP_DEFLATED
                    )
                    zf.write(fpath, arcname=arcname, compress_type=compress)
                    count += 1
                    raw_bytes += fpath.stat().st_size

        tmp_zip.replace(OUT_ZIP)
    except Exception:
        if tmp_zip.exists():
            tmp_zip.unlink()
        raise

    sha = hashlib.sha256()
    with OUT_ZIP.open("rb") as handle:
        while chunk := handle.read(1024 * 1024):
            sha.update(chunk)
    digest = sha.hexdigest()
    OUT_SHA.write_text(f"{digest}  {OUT_ZIP.name}\n", encoding="utf-8")

    zip_bytes = OUT_ZIP.stat().st_size
    print(f"Packed {count} files ({raw_bytes / 1024 / 1024:.2f} MiB raw) -> {OUT_ZIP} ({zip_bytes / 1024 / 1024:.2f} MiB)")
    print(f"SHA-256: {digest}")


if __name__ == "__main__":
    main()
