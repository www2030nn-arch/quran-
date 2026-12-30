#!/usr/bin/env python3
"""Package quran-android source code into a tiny clean ZIP outside the project directory."""
import hashlib
import os
import pathlib
import zipfile

ANDROID_ROOT = pathlib.Path(__file__).resolve().parents[1]
OUT_DIR = ANDROID_ROOT.parent
OUT_ZIP = OUT_DIR / "quran-android-source.zip"
OUT_SHA = OUT_DIR / "quran-android-source.zip.sha256"

EXCLUDED_DIRS = {
    "node_modules",
    ".gradle",
    "keystore",
    "dist",
    "audio-opus",
    "__pycache__",
}
EXCLUDED_REL_DIRS = {
    pathlib.PurePosixPath("web/dist"),
    pathlib.PurePosixPath("android/build"),
    pathlib.PurePosixPath("android/app/build"),
    pathlib.PurePosixPath("android/app/src/main/assets"),
}
EXCLUDED_FILENAMES = {
    "local.properties",
    "signing.properties",
}
EXCLUDED_SUFFIXES = (".jks", ".keystore", ".pyc", ".apk", ".ogg")
STORED_SUFFIXES = {".webp", ".png", ".ttf", ".jpg", ".jpeg"}


def should_skip_dir(rel_dir: pathlib.PurePosixPath, name: str) -> bool:
    return name in EXCLUDED_DIRS or rel_dir in EXCLUDED_REL_DIRS


def should_skip_file(path: pathlib.Path) -> bool:
    return path.name in EXCLUDED_FILENAMES or path.suffix.lower() in EXCLUDED_SUFFIXES


def sha256_file(path: pathlib.Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    tmp_zip = OUT_DIR / f".{OUT_ZIP.name}.{os.getpid()}.tmp"
    file_count = 0

    try:
        with zipfile.ZipFile(tmp_zip, "w", allowZip64=True) as zf:
            for dirpath, dirnames, filenames in os.walk(ANDROID_ROOT):
                cur = pathlib.Path(dirpath)
                rel_cur = pathlib.PurePosixPath(cur.relative_to(ANDROID_ROOT).as_posix())

                dirnames[:] = sorted(
                    d for d in dirnames
                    if not should_skip_dir(
                        pathlib.PurePosixPath(d) if rel_cur == pathlib.PurePosixPath(".") else rel_cur / d,
                        d,
                    )
                )

                for fname in sorted(filenames):
                    fpath = cur / fname
                    if should_skip_file(fpath) or not fpath.is_file():
                        continue
                    rel_file = fpath.relative_to(ANDROID_ROOT).as_posix()
                    arcname = f"quran-android/{rel_file}"
                    if fpath.suffix.lower() in STORED_SUFFIXES:
                        zf.write(fpath, arcname=arcname, compress_type=zipfile.ZIP_STORED)
                    else:
                        zf.write(fpath, arcname=arcname, compress_type=zipfile.ZIP_DEFLATED, compresslevel=9)
                    file_count += 1

        tmp_zip.replace(OUT_ZIP)
    finally:
        if tmp_zip.exists():
            tmp_zip.unlink()

    digest = sha256_file(OUT_ZIP)
    OUT_SHA.write_text(f"{digest}  {OUT_ZIP.name}\n", encoding="utf-8")
    size = OUT_ZIP.stat().st_size
    print(f"Created {OUT_ZIP} ({size:,} bytes / {size / 1024 / 1024:.2f} MiB) | files={file_count}")
    print(f"SHA-256: {digest}")


if __name__ == "__main__":
    main()
