export type AyahRange = readonly [number, number];
export type AudioTimings = Record<string, readonly AyahRange[]>;
export type PageIndex = {
    suras: {number: number; name: string; count: number; page?: number}[];
    pages: {number: number; sura?: number; aya?: number}[];
};

export function hasAyahTimings(timings: AudioTimings, sura: number): boolean {
    const ranges = timings[String(sura)];
    return Array.isArray(ranges) && ranges.length > 0;
}

export function findAyaAtTime(ranges: readonly AyahRange[] | undefined, timeMs: number): number | undefined {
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

export function verseStartSeconds(timings: AudioTimings, sura: number, aya: number): number {
    if (aya <= 1) return 0;
    const ranges = timings[String(sura)];
    const range = ranges?.[aya - 1];
    if (!range) return 0;
    return range[0] / 1000;
}

export function pageForVerse(index: PageIndex, sura: number, aya: number): number {
    let low = 0;
    let high = index.pages.length - 1;
    let candidate = 1;
    while (low <= high) {
        const mid = (low + high) >> 1;
        const p = index.pages[mid];
        const pSura = p.sura ?? 0;
        const pAya = p.aya ?? 0;
        if (pSura < sura || (pSura === sura && pAya <= aya)) {
            candidate = p.number;
            low = mid + 1;
        } else {
            high = mid - 1;
        }
    }
    return candidate;
}
