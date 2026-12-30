import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {readFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

async function loadTiming() {
    const out = await build({
        entryPoints: [path.join(root, 'src/recitation-timing.ts')],
        bundle: true,
        write: false,
        format: 'esm',
        platform: 'node',
        target: 'es2022',
    });
    return import('data:text/javascript;base64,' + Buffer.from(out.outputFiles[0].text).toString('base64'));
}

test('standalone android web timings cover all 114 surahs and 6236 ayahs', async () => {
    const mod = await loadTiming();
    const timings = JSON.parse(await readFile(path.join(root, 'data/audio-timings.json'), 'utf8'));
    assert.equal(Object.keys(timings).length, 114);
    let total = 0;
    for (let s = 1; s <= 114; s++) {
        assert.equal(mod.hasAyahTimings(timings, s), true);
        total += timings[String(s)].length;
    }
    assert.equal(total, 6236);
    assert.equal(mod.findAyaAtTime(timings['2'], 0), 1);
    assert.equal(mod.verseStartSeconds(timings, 37, 2) > 0, true);
});

test('all 6236 ayah timings are monotonic with no silence gap > 3000ms or duration < 600ms', async () => {
    const timings = JSON.parse(await readFile(path.join(root, 'data/audio-timings.json'), 'utf8'));
    const issues = [];
    for (let s = 1; s <= 114; s++) {
        const list = timings[String(s)];
        let prevStart = -1;
        let prevEnd = -1;
        for (let i = 0; i < list.length; i++) {
            const [start, end] = list[i];
            if (start < 0 || end - start < 600) {
                issues.push(`${s}:${i + 1} invalid range [${start}, ${end}]`);
            }
            if (start < prevStart) {
                issues.push(`${s}:${i + 1} non-monotonic start ${start} < ${prevStart}`);
            }
            if (prevEnd > 0 && start - prevEnd > 3000) {
                issues.push(`${s}:${i + 1} gap ${start - prevEnd}ms (${prevEnd} -> ${start})`);
            }
            prevStart = start;
            prevEnd = end;
        }
    }
    assert.ok(timings['54'][54][0] <= 422000, `Expected 54:55 start <= 422000ms, got ${timings['54'][54][0]}ms`);
    assert.equal(issues.length, 0, `Timing issues:\n${issues.join('\n')}`);
});
