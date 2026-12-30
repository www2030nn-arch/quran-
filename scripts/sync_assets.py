#!/usr/bin/env python3
"""Sync balanced compact offline Quran assets into Android assets.

Works both inside the author workspace (syncing from pages-compact/, audio-opus-clean/, and workspace-quran)
and standalone after extracting quran-android-project.zip (preserving the bundled single-copy assets).
"""
import os
import pathlib
import shutil

SRC_QURAN = pathlib.Path("/home/marwan/المستندات/workspace-plugin/workspace-quran")
ANDROID_ROOT = pathlib.Path(__file__).resolve().parents[1]
ASSETS_OUT = ANDROID_ROOT / "android/app/src/main/assets"


def link_or_copy(src: pathlib.Path, dst: pathlib.Path) -> None:
    dst.parent.mkdir(parents=True, exist_ok=True)
    if dst.exists() or dst.is_symlink():
        if dst.stat().st_ino == src.stat().st_ino and dst.stat().st_dev == src.stat().st_dev:
            return
        dst.unlink()
    try:
        os.link(src, dst)
    except OSError:
        shutil.copy2(src, dst)


def sync_if_present(src: pathlib.Path, dst: pathlib.Path, label: str) -> None:
    if src.is_file():
        link_or_copy(src, dst)
        return
    assert dst.is_file(), f"Missing {label}: neither {src} nor bundled {dst} exists"


def main() -> None:
    # Remove superseded or unused assets so APK stays lean
    old_audio_dir = ASSETS_OUT / "assets/audio/islam-sobhi"
    if old_audio_dir.is_dir():
        for p in old_audio_dir.glob("*.mp3"):
            p.unlink()
    for obsolete in [
        ASSETS_OUT / "assets/decorations/mushaf-frame.png",
        ASSETS_OUT / "assets/decorations/mushaf-frame.webp",
        ASSETS_OUT / "assets/audio-timings.json",
    ]:
        if obsolete.exists():
            obsolete.unlink()

    # Web bundle (embeds audio-timings.json & verse-regions.json)
    web_dist = ANDROID_ROOT / "web/dist"
    assert (web_dist / "index.html").is_file(), "Run web build first"
    assert (web_dist / "app.js").is_file(), "Run web build first"
    link_or_copy(web_dist / "index.html", ASSETS_OUT / "web/index.html")
    link_or_copy(web_dist / "app.js", ASSETS_OUT / "web/app.js")

    # Core data and Quran font (fallback to bundled copy when extracted standalone)
    sync_if_present(SRC_QURAN / "server/data/reader.json", ASSETS_OUT / "data/reader.json", "reader.json")
    sync_if_present(
        SRC_QURAN / "assets/AmiriQuran-Regular.ttf",
        ASSETS_OUT / "assets/AmiriQuran-Regular.ttf",
        "AmiriQuran-Regular.ttf",
    )

    # IBM Plex Sans Arabic UI fonts (OFL)
    for fname in [
        "IBMPlexSansArabic-Regular.ttf",
        "IBMPlexSansArabic-Medium.ttf",
        "IBMPlexSansArabic-SemiBold.ttf",
        "IBMPlexSansArabic-Bold.ttf",
    ]:
        sync_if_present(ANDROID_ROOT / "web/fonts" / fname, ASSETS_OUT / "assets/fonts" / fname, f"UI font {fname}")

    # Thmanyah Sans UI fonts (.otf)
    for fname in [
        "thmanyahsans-Regular.otf",
        "thmanyahsans-Medium.otf",
        "thmanyahsans-Bold.otf",
    ]:
        sync_if_present(ANDROID_ROOT / "web/fonts" / fname, ASSETS_OUT / "assets/fonts" / fname, f"UI font {fname}")

    # 604 balanced compact lossless WebP page images
    pages_dir = ANDROID_ROOT / "pages-compact"
    total_page_bytes = 0
    for n in range(1, 605):
        name = f"{n:03d}.webp"
        dst = ASSETS_OUT / "assets/pages" / name
        sync_if_present(pages_dir / name, dst, f"page {name}")
        total_page_bytes += dst.stat().st_size

    # 114 Islam Sobhi clean single-gen Opus 16k VBR audio (.ogg) surahs
    opus_dir = ANDROID_ROOT / "audio-opus-clean"
    total_audio_bytes = 0
    for s in range(1, 115):
        name = f"{s:03d}.ogg"
        dst = ASSETS_OUT / "assets/audio/islam-sobhi" / name
        sync_if_present(opus_dir / name, dst, f"audio {name}")
        total_audio_bytes += dst.stat().st_size

    print(
        f"Synced clean bundle: 604 WebP pages ({total_page_bytes / 1024 / 1024:.1f} MiB), "
        f"8 fonts (AmiriQuran + 4 IBM Plex Sans Arabic .ttf + 3 Thmanyah Sans .otf), "
        f"reader.json, and 114 clean Opus 16k (.ogg) surahs ({total_audio_bytes / 1024 / 1024:.1f} MiB)"
    )


if __name__ == "__main__":
    main()
