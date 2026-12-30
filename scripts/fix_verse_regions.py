#!/usr/bin/env python3
"""Fix starting line bounds for all 112 sura openings on pages 3..604 in verse-regions.json.

Ensures no sura:1 misses its first line (e.g. Al-Ma'idah 5:1 line 7) and no sura:1
region overlaps its decorative chapter banner or basmala.
"""
import json
import pathlib
import sys

ANDROID_ROOT = pathlib.Path(__file__).resolve().parents[1]
REGIONS_PATH = ANDROID_ROOT / "web" / "data" / "verse-regions.json"
READER_PATH = ANDROID_ROOT / "android" / "app" / "src" / "main" / "assets" / "data" / "reader.json"

LINE_HEIGHT = 100.0 / 15.0
RIGHT_EDGE = 98.6667
LEFT_EDGE = 1.3333
FULL_WIDTH = 97.3333


def line_of(top_pct: float) -> int:
    return round(top_pct / LINE_HEIGHT)


def main() -> int:
    regions = json.loads(REGIONS_PATH.read_text(encoding="utf-8"))
    reader = json.loads(READER_PATH.read_text(encoding="utf-8"))

    page_verses: dict[int, list[dict]] = {}
    for v in reader["verses"]:
        page_verses.setdefault(v["page"], []).append(v)

    # Identify pages whose last verse ends on line 13 and the next page starts a new sura (aya == 1).
    bottom_banner_pages: set[int] = set()
    for pg in range(3, 604):
        vs = page_verses.get(pg, [])
        next_vs = page_verses.get(pg + 1, [])
        if not vs or not next_vs:
            continue
        last_v = vs[-1]
        last_k = f"{last_v['sura']}:{last_v['aya']}"
        last_rects = regions[str(pg)][last_k]["rects"]
        last_line = max(line_of(r[1]) for r in last_rects)
        if last_line == 13 and next_vs[0]["aya"] == 1:
            bottom_banner_pages.add(pg)

    fixed_count = 0
    for pg in range(3, 605):
        vs = page_verses[pg]
        reg = regions[str(pg)]
        for idx, v in enumerate(vs):
            if v["aya"] != 1:
                continue
            sura = v["sura"]
            key = f"{sura}:1"
            rects = reg[key]["rects"]
            assert rects, f"Empty rects for page {pg} {key}"
            actual_first = line_of(rects[0][1])
            last_rect = rects[-1]
            end_line = line_of(last_rect[1])

            if idx == 0:
                prev_has_banner = (pg - 1) in bottom_banner_pages
                if sura == 9:
                    expected_first = 0 if prev_has_banner else 1
                else:
                    expected_first = 1 if prev_has_banner else 2
            else:
                prev_v = vs[idx - 1]
                prev_k = f"{prev_v['sura']}:{prev_v['aya']}"
                prev_last = max(line_of(r[1]) for r in reg[prev_k]["rects"])
                expected_first = prev_last + (2 if sura == 9 else 3)

            if expected_first > end_line:
                raise RuntimeError(
                    f"Page {pg} {key}: expected_first ({expected_first}) > end_line ({end_line})"
                )

            if actual_first != expected_first:
                new_rects: list[list[float]] = []
                for ln in range(expected_first, end_line):
                    new_rects.append([LEFT_EDGE, round(ln * LINE_HEIGHT, 4), FULL_WIDTH, round(LINE_HEIGHT, 4)])
                last_left = last_rect[0]
                last_width = round(RIGHT_EDGE - last_left, 4)
                assert last_width > 0, f"Invalid last width for page {pg} {key}: {last_width}"
                new_rects.append([last_left, round(end_line * LINE_HEIGHT, 4), last_width, round(LINE_HEIGHT, 4)])
                reg[key]["rects"] = new_rects
                fixed_count += 1

    # Verify invariants: 6236 ayahs, valid bounds, zero significant overlaps
    total_ayahs = sum(len(v) for v in regions.values())
    assert total_ayahs == 6236, f"Expected 6236 ayahs, got {total_ayahs}"

    overlaps = []
    for pg_str, vmap in regions.items():
        items = list(vmap.items())
        for i in range(len(items)):
            k1, r1 = items[i]
            for l1, t1, w1, h1 in r1["rects"]:
                assert 0 <= l1 <= 100 and 0 <= t1 <= 100 and w1 > 0 and h1 > 0
                assert l1 + w1 <= 100.001 and t1 + h1 <= 100.001
            for j in range(i + 1, len(items)):
                k2, r2 = items[j]
                for l1, t1, w1, h1 in r1["rects"]:
                    for l2, t2, w2, h2 in r2["rects"]:
                        ix = min(l1 + w1, l2 + w2) - max(l1, l2)
                        iy = min(t1 + h1, t2 + h2) - max(t1, t2)
                        if ix > 1.0 and iy > 1.0:
                            overlaps.append(f"{pg_str}: {k1} vs {k2} ({ix:.1f}%x{iy:.1f}%)")
    assert not overlaps, f"Found overlaps after fix: {overlaps[:10]}"

    REGIONS_PATH.write_text(json.dumps(regions, separators=(",", ":")) + "\n", encoding="utf-8")
    print(f"Fixed {fixed_count} sura opening regions across {len(bottom_banner_pages)} bottom-banner pages; "
          f"verified {total_ayahs} ayahs and 0 overlaps.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
