import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { classifyHorizontalSwipe, computeDragOffset } from '../src/swipe-gesture.ts';

const webRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(p, 'utf8');

function extractRule(css, selector) {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`${escaped}\\s*\\{([^}]*)\\}`, 's');
    const m = re.exec(css);
    assert.ok(m, `Missing CSS rule for ${selector}`);
    return m[1];
}

test('classifyHorizontalSwipe detects RTL page turns including diagonal thumb swipes', () => {
    assert.equal(classifyHorizontalSwipe(60, 10), 'next');
    assert.equal(classifyHorizontalSwipe(-60, -12), 'previous');
    assert.equal(classifyHorizontalSwipe(80, 60), 'next');
    assert.equal(classifyHorizontalSwipe(15, 80), null);
    assert.equal(classifyHorizontalSwipe(5, 4), null);
    assert.equal(classifyHorizontalSwipe(-32, 0), 'previous');
    assert.equal(classifyHorizontalSwipe(31, 0), null);
});

test('computeDragOffset provides bounded visual drag feedback', () => {
    assert.equal(computeDragOffset(100, 5), 25);
    assert.equal(computeDragOffset(200, 5), 28);
    assert.equal(computeDragOffset(-200, 5), -28);
    assert.equal(computeDragOffset(6, 2), 0);
    assert.equal(computeDragOffset(20, 40), 0);
});

test('design-mobile.css disables native touch hijacking on reader stage and verse regions', () => {
    const css = read(path.join(webRoot, 'src/design-mobile.css')).toLowerCase();
    const stageRule = extractRule(css, '.qm-reader-stage');
    assert.match(stageRule, /touch-action\s*:\s*none/, '.qm-reader-stage must set touch-action: none');

    const verseRule = extractRule(css, '.qm-app .wq-verse-region');
    assert.match(verseRule, /touch-action\s*:\s*none/, '.wq-verse-region must set touch-action: none');
});

test('App.tsx allows swipe gestures starting on verse buttons', () => {
    const tsx = read(path.join(webRoot, 'src/App.tsx'));
    assert.match(tsx, /button:not\(\.wq-verse-region\)/, 'onPointerDown must allow dragging over .wq-verse-region');
    assert.match(tsx, /classifyHorizontalSwipe/, 'App.tsx must use classifyHorizontalSwipe');
    assert.match(tsx, /onPointerMove=/, 'App.tsx must handle onPointerMove for capture and drag feedback');
    assert.match(tsx, /onClickCapture=/, 'App.tsx must suppress accidental ayah click after swipe');
});

test('App.tsx prevents accidental page flips when tapping inside .qm-book outside a verse region', () => {
    const tsx = read(path.join(webRoot, 'src/App.tsx'));
    assert.match(tsx, /startedInsideBook/, 'pointerStart must track startedInsideBook');
    assert.match(tsx, /closest\(\s*['"]\.qm-book['"]\s*\)/, 'App.tsx must detect taps starting inside .qm-book');
    assert.match(tsx, /if\s*\(\s*start\.startedInsideBook\s*\)/, 'onPointerUp must handle startedInsideBook without navigating');
});
