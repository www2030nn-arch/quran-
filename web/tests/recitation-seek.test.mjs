import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
    targetSeekSeconds,
    shouldSyncVerseFromTime,
    resolveSeekEvent,
    resolveAyaForPlayback,
} from '../src/recitation-seek.ts';

const webRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('targetSeekSeconds returns 0 for ayah 1 and adds safe Opus lead-in offset for later ayahs', () => {
    const sample = {
        '2': [
            [0, 5000],
            [5200, 12000],
            [12100, 12300], // very short 200ms ayah
        ],
    };
    assert.equal(targetSeekSeconds(sample, 2, 1), 0);
    assert.equal(targetSeekSeconds(sample, 2, 2), 5.24); // +40ms lead-in
    // Capped at 10% of ayah duration (20ms) for very short ayahs
    assert.equal(targetSeekSeconds(sample, 2, 3), 12.12);
    assert.equal(targetSeekSeconds(sample, 99, 5), 0);
});

test('shouldSyncVerseFromTime blocks sync during seek, pending seek, pause, or stopped state', () => {
    assert.equal(shouldSyncVerseFromTime({ pendingSeek: null, seeking: false, desired: true, paused: false }), true);
    assert.equal(shouldSyncVerseFromTime({ pendingSeek: { targetSec: 100, aya: 5, attempts: 0 }, seeking: false, desired: true, paused: false }), false);
    assert.equal(shouldSyncVerseFromTime({ pendingSeek: null, seeking: true, desired: true, paused: false }), false);
    assert.equal(shouldSyncVerseFromTime({ pendingSeek: null, seeking: false, desired: false, paused: false }), false);
    assert.equal(shouldSyncVerseFromTime({ pendingSeek: null, seeking: false, desired: true, paused: true }), false);
});

test('resolveSeekEvent retries when WebView drops seek to 0 and settles within tolerance', () => {
    const target = { targetSec: 6134.37, aya: 255, attempts: 0 };
    const retry = resolveSeekEvent(target, 0, 7237.15);
    assert.equal(retry.action, 'retry');
    assert.equal(retry.clampedTarget, 6134.37);

    const settled = resolveSeekEvent({ targetSec: 6134.37, aya: 255, attempts: 1 }, 6134.1, 7237.15);
    assert.equal(settled.action, 'settled');

    const exhausted = resolveSeekEvent({ targetSec: 6134.37, aya: 255, attempts: 4 }, 0, 7237.15);
    assert.equal(exhausted.action, 'settled');
});

test('resolveAyaForPlayback prevents backwards Opus undershoot during grace window', () => {
    const ranges = [
        [6054057, 6105853],
        [6106300, 6133733],
        [6134330, 6184918],
    ];
    // Undershoot by 250ms within grace keeps locked ayah 3
    assert.equal(resolveAyaForPlayback(ranges, 6134080, 3, true), 3);
    // Advancing genuinely to ayah 3+1? check boundary on next ayah (use lockedAya 2 -> advances to 3)
    assert.equal(resolveAyaForPlayback(ranges, 6134500, 2, true), 3);
    // After grace expires, follows actual audio position
    assert.equal(resolveAyaForPlayback(ranges, 6134080, 3, false), 2);
});

test('verse-regions.json has zero significant overlaps across all 604 pages', () => {
    const vr = JSON.parse(fs.readFileSync(path.join(webRoot, 'data/verse-regions.json'), 'utf8'));
    const overlaps = [];
    for (const [pg, vmap] of Object.entries(vr)) {
        const items = Object.entries(vmap);
        for (let i = 0; i < items.length; i++) {
            const [k1, r1] = items[i];
            for (let j = i + 1; j < items.length; j++) {
                const [k2, r2] = items[j];
                for (const [l1, t1, w1, h1] of r1.rects) {
                    for (const [l2, t2, w2, h2] of r2.rects) {
                        const ix = Math.min(l1 + w1, l2 + w2) - Math.max(l1, l2);
                        const iy = Math.min(t1 + h1, t2 + h2) - Math.max(t1, t2);
                        if (ix > 1.0 && iy > 1.0) {
                            overlaps.push(`${pg}: ${k1} vs ${k2} (${ix.toFixed(1)}%x${iy.toFixed(1)}%)`);
                        }
                    }
                }
            }
        }
    }
    assert.equal(overlaps.length, 0, `Found overlapping verse regions:\n${overlaps.join('\n')}`);
});

test('all 112 sura openings on pages 3..604 cover exact lines without missing top lines or banners', () => {
    const vr = JSON.parse(fs.readFileSync(path.join(webRoot, 'data/verse-regions.json'), 'utf8'));
    const readerPath = path.resolve(webRoot, '../android/app/src/main/assets/data/reader.json');
    const reader = JSON.parse(fs.readFileSync(readerPath, 'utf8'));

    const pageVerses = new Map();
    for (const v of reader.verses) {
        if (!pageVerses.has(v.page)) pageVerses.set(v.page, []);
        pageVerses.get(v.page).push(v);
    }

    const lineOf = (topPct) => Math.round(topPct / (100 / 15));
    const bottomBannerPages = new Set();
    for (let pg = 3; pg < 604; pg++) {
        const vs = pageVerses.get(pg) || [];
        const nextVs = pageVerses.get(pg + 1) || [];
        if (!vs.length || !nextVs.length) continue;
        const last = vs[vs.length - 1];
        const lastRects = vr[String(pg)]?.[`${last.sura}:${last.aya}`]?.rects || [];
        const lastLine = Math.max(...lastRects.map((r) => lineOf(r[1])));
        if (lastLine === 13 && nextVs[0].aya === 1) {
            bottomBannerPages.add(pg);
        }
    }

    const errors = [];
    for (let pg = 3; pg <= 604; pg++) {
        const vs = pageVerses.get(pg) || [];
        const reg = vr[String(pg)] || {};
        for (let i = 0; i < vs.length; i++) {
            const v = vs[i];
            if (v.aya !== 1) continue;
            const key = `${v.sura}:1`;
            const rects = reg[key]?.rects || [];
            if (!rects.length) {
                errors.push(`pg ${pg} ${key}: empty rects`);
                continue;
            }
            const actualFirst = lineOf(rects[0][1]);
            const actualLast = lineOf(rects[rects.length - 1][1]);
            let expectedFirst;
            if (i === 0) {
                const prevHasBanner = bottomBannerPages.has(pg - 1);
                if (v.sura === 9) expectedFirst = prevHasBanner ? 0 : 1;
                else expectedFirst = prevHasBanner ? 1 : 2;
            } else {
                const prev = vs[i - 1];
                const prevRects = reg[`${prev.sura}:${prev.aya}`]?.rects || [];
                const prevLast = Math.max(...prevRects.map((r) => lineOf(r[1])));
                expectedFirst = prevLast + (v.sura === 9 ? 2 : 3);
            }
            if (actualFirst !== expectedFirst) {
                errors.push(`pg ${pg} ${key}: actualFirst=${actualFirst}, expectedFirst=${expectedFirst}`);
            }
            const covered = rects.map((r) => lineOf(r[1]));
            for (let ln = expectedFirst; ln <= actualLast; ln++) {
                if (!covered.includes(ln)) {
                    errors.push(`pg ${pg} ${key}: missing line ${ln}`);
                }
            }
        }
    }

    // Explicit sanity checks for Al-Ma'idah (5:1) and Al-An'am (6:1)
    assert.equal(lineOf(vr['106']['5:1'].rects[0][1]), 7, 'Al-Ma\'idah 5:1 must start on line 7');
    assert.equal(lineOf(vr['128']['6:1'].rects[0][1]), 2, 'Al-An\'am 6:1 must start on line 2');
    assert.equal(errors.length, 0, `Sura opening region errors (${errors.length}):\n${errors.slice(0, 20).join('\n')}`);
});
