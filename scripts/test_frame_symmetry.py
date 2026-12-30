#!/usr/bin/env python3
"""TDD test verifying horizontal symmetry of the Mushaf frame WebP and mobile CSS layout."""
import pathlib
import re
import sys

from PIL import Image, ImageChops

ANDROID_ROOT = pathlib.Path(__file__).resolve().parents[1]
FRAME_WEBP = ANDROID_ROOT / "web/assets/mushaf-frame.webp"
DESIGN_CSS = ANDROID_ROOT / "web/src/design-mobile.css"


def extract_rule_block(css: str, selector: str) -> str:
    pattern = re.compile(re.escape(selector) + r"\s*\{([^}]*)\}", re.S)
    match = pattern.search(css)
    assert match is not None, f"CSS selector not found: {selector}"
    return match.group(1)


def extract_prop(block: str, prop: str) -> str:
    match = re.search(rf"\b{re.escape(prop)}\s*:\s*([^;]+);", block)
    assert match is not None, f"CSS property '{prop}' not found in block:\n{block}"
    return match.group(1).strip()


def test_frame_webp_symmetry() -> None:
    assert FRAME_WEBP.is_file(), f"Missing frame WebP: {FRAME_WEBP}"
    im = Image.open(FRAME_WEBP).convert("RGB")
    w, h = im.size
    assert (w, h) == (1252, 1800), f"Unexpected frame size: {(w, h)}"

    bg = Image.new("RGB", (w, h), (255, 255, 255))
    diff = ImageChops.difference(im, bg).convert("L")
    mask = diff.point(lambda v: 255 if v > 10 else 0)
    bbox = mask.getbbox()
    assert bbox is not None, "Frame image appears blank"
    ol, _ot, or_, _ob = bbox
    left_margin = ol
    right_margin = w - or_
    assert abs(left_margin - right_margin) <= 2, (
        f"Outer ornament margins are asymmetric: left={left_margin}px, right={right_margin}px "
        f"(bbox x=[{ol}..{or_}])"
    )

    # Check inner white cutout symmetry along vertical midpoint cy = 900
    px = im.load()

    def is_white(x: int, y: int) -> bool:
        r, g, b = px[x, y]
        return r >= 245 and g >= 245 and b >= 245

    cx, cy = w // 2, h // 2
    assert is_white(cx, cy), f"Center pixel ({cx}, {cy}) is not white: {px[cx, cy]}"
    il = cx
    while il > 0 and is_white(il, cy):
        il -= 1
    ir = cx
    while ir < w - 1 and is_white(ir, cy):
        ir += 1
    inner_left = il + 1
    inner_right = w - ir
    assert abs(inner_left - inner_right) <= 2, (
        f"Inner cutout margins are asymmetric: left={inner_left}px, right={inner_right}px"
    )


def test_design_css_symmetry() -> None:
    css = DESIGN_CSS.read_text(encoding="utf-8")

    fac_block = extract_rule_block(css, ".wq-facsimile")
    fac_left = extract_prop(fac_block, "left")
    fac_right = extract_prop(fac_block, "right")
    assert fac_left == "19.7%", f".wq-facsimile left={fac_left!r}, expected '19.7%'"
    assert fac_right == "19.7%", f".wq-facsimile right={fac_right!r}, expected '19.7%'"

    heading_block = extract_rule_block(css, ".qm-book .wq-paper-heading")
    h_left = extract_prop(heading_block, "left")
    h_right = extract_prop(heading_block, "right")
    assert h_left == "14.85%", f".qm-book .wq-paper-heading left={h_left!r}, expected '14.85%'"
    assert h_right == "14.85%", f".qm-book .wq-paper-heading right={h_right!r}, expected '14.85%'"

    single_after = extract_rule_block(css, ".qm-single .qm-book-pages > .wq-text-page::after")
    single_bg = extract_prop(single_after, "background")
    assert single_bg == "none", f"Single page ::after background={single_bg!r}, expected 'none'"


def main() -> int:
    failures: list[str] = []
    for test in (test_frame_webp_symmetry, test_design_css_symmetry):
        try:
            test()
            print(f"PASS: {test.__name__}")
        except AssertionError as exc:
            print(f"FAIL: {test.__name__}: {exc}")
            failures.append(test.__name__)
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())
