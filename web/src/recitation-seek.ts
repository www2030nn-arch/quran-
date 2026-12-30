/** Pure state-machine helpers for rock-solid ayah click seeking on Ogg/Opus in Android WebView. */

import type {AudioTimings, AyahRange} from './recitation-timing';

function findAyaLocal(ranges: readonly AyahRange[] | undefined, timeMs: number): number | undefined {
    if (!ranges || ranges.length === 0) return undefined;
    if (timeMs < ranges[0][0]) return 1;
    let low = 0;
    let high = ranges.length - 1;
    let candidate = 0;
    while (low <= high) {
        const mid = (low + high) >> 1;
        if (ranges[mid][0] <= timeMs) {
            candidate = mid;
            low = mid + 1;
        } else {
            high = mid - 1;
        }
    }
    return candidate + 1;
}

export type SeekTarget = {
    targetSec: number;
    aya: number;
    attempts: number;
};

export type SeekResolution =
    | {action: 'settled'}
    | {action: 'retry'; clampedTarget: number};

const MAX_SEEK_ATTEMPTS = 4;
const SEEK_SETTLE_TOLERANCE_SEC = 1.2;
const OPUS_LEAD_IN_SEC = 0.04;
const OPUS_UNDERSHOOT_GRACE_MS = 500;

export function clampSeekSeconds(targetSec: number, duration: number): number {
    const safeTarget = Number.isFinite(targetSec) ? Math.max(0, targetSec) : 0;
    if (Number.isFinite(duration) && duration > 0) {
        return Math.min(safeTarget, Math.max(0, duration - 0.05));
    }
    return safeTarget;
}

export function targetSeekSeconds(timings: AudioTimings, sura: number, aya: number): number {
    if (aya <= 1) return 0;
    const range = timings[String(sura)]?.[aya - 1];
    if (!range) return 0;
    const [startMs, endMs] = range;
    const durSec = Math.max(0, (endMs - startMs) / 1000);
    const leadIn = Math.min(OPUS_LEAD_IN_SEC, durSec * 0.1);
    return Math.round((startMs / 1000 + leadIn) * 1000) / 1000;
}

export function shouldSyncVerseFromTime(state: {
    pendingSeek: SeekTarget | null;
    seeking: boolean;
    desired: boolean;
    paused: boolean;
}): boolean {
    return state.pendingSeek === null && !state.seeking && state.desired && !state.paused;
}

export function resolveSeekEvent(
    pending: SeekTarget,
    currentTime: number,
    duration: number,
): SeekResolution {
    const clampedTarget = clampSeekSeconds(pending.targetSec, duration);
    const safeCurrent = Number.isFinite(currentTime) ? currentTime : 0;
    if (Math.abs(safeCurrent - clampedTarget) <= SEEK_SETTLE_TOLERANCE_SEC) {
        return {action: 'settled'};
    }
    if (pending.attempts < MAX_SEEK_ATTEMPTS) {
        return {action: 'retry', clampedTarget};
    }
    return {action: 'settled'};
}

export function resolveAyaForPlayback(
    ranges: readonly AyahRange[] | undefined,
    timeMs: number,
    lockedAya: number | undefined,
    withinGrace: boolean,
): number | undefined {
    const found = findAyaLocal(ranges, timeMs);
    if (!found || !ranges || !withinGrace || !lockedAya) return found;
    if (found < lockedAya) {
        const lockedRange = ranges[lockedAya - 1];
        if (lockedRange && lockedRange[0] - timeMs <= OPUS_UNDERSHOOT_GRACE_MS) {
            return lockedAya;
        }
    }
    return found;
}
