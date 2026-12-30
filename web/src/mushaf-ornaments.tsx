import React from 'react';

const ARABIC_DIGIT_MAP = ['٠', '١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩'];

/** Deterministic conversion of Western ASCII digits to Eastern Arabic-Indic digits. */
export function toArabicDigits(value: number | string): string {
    return String(value).replace(/\d/g, d => ARABIC_DIGIT_MAP[Number(d)]);
}

/** Isolates percentages, clock times, and compound numbers inside RTL Arabic text. */
export function LtrNum({children, className = ''}: {children: React.ReactNode; className?: string}) {
    return (
        <bdi dir='ltr' className={className ? `qm-bdi-num ${className}` : 'qm-bdi-num'}>
            {children}
        </bdi>
    );
}

/** Formats seconds into Arabic clock notation (M:SS or H:MM:SS). */
export function formatArabicTime(sec: number): string {
    if (!Number.isFinite(sec) || sec < 0) return '٠:٠٠';
    const whole = Math.floor(sec);
    const h = Math.floor(whole / 3600);
    const m = Math.floor((whole % 3600) / 60);
    const s = whole % 60;
    const pad = (n: number) => toArabicDigits(String(n).padStart(2, '0'));
    return h > 0 ? `${toArabicDigits(h)}:${pad(m)}:${pad(s)}` : `${toArabicDigits(m)}:${pad(s)}`;
}

function starPolygon(cx: number, cy: number, rOuter: number, rInner: number, points: number): string {
    const pts: string[] = [];
    for (let i = 0; i < points * 2; i++) {
        const r = i % 2 === 0 ? rOuter : rInner;
        const a = (Math.PI * i) / points - Math.PI / 2;
        pts.push(`${(cx + r * Math.cos(a)).toFixed(2)},${(cy + r * Math.sin(a)).toFixed(2)}`);
    }
    return pts.join(' ');
}

/** Mathematical 16-pointed Islamic shamsa rosette ornament. */
export function Shamsa16({
    size = 170,
    color = '#E4C578',
    opacity = 0.22,
    className = '',
}: {
    size?: number;
    color?: string;
    opacity?: number;
    className?: string;
}) {
    const c = size / 2;
    const r = c * 0.94;
    const rays: React.ReactElement[] = [];
    for (let i = 0; i < 16; i++) {
        const a = (i * 22.5 * Math.PI) / 180;
        rays.push(
            <line
                key={i}
                x1={(c + r * 0.3 * Math.cos(a)).toFixed(1)}
                y1={(c + r * 0.3 * Math.sin(a)).toFixed(1)}
                x2={(c + r * 0.85 * Math.cos(a)).toFixed(1)}
                y2={(c + r * 0.85 * Math.sin(a)).toFixed(1)}
                stroke={color}
                strokeWidth='0.65'
                opacity='0.45'
            />,
        );
    }
    return (
        <svg
            width={size}
            height={size}
            viewBox={`0 0 ${size} ${size}`}
            className={className}
            style={{opacity, pointerEvents: 'none'}}
            aria-hidden='true'
            focusable='false'
        >
            <circle cx={c} cy={c} r={(r * 0.97).toFixed(1)} fill='none' stroke={color} strokeWidth='0.8' />
            <circle cx={c} cy={c} r={(r * 0.78).toFixed(1)} fill='none' stroke={color} strokeWidth='0.55' strokeDasharray='2.5 2.5' />
            <polygon points={starPolygon(c, c, r * 0.95, r * 0.71, 16)} fill='none' stroke={color} strokeWidth='1' />
            <polygon points={starPolygon(c, c, r * 0.71, r * 0.47, 16)} fill='none' stroke={color} strokeWidth='0.85' />
            <polygon points={starPolygon(c, c, r * 0.47, r * 0.29, 8)} fill='none' stroke={color} strokeWidth='1' />
            <circle cx={c} cy={c} r={(r * 0.19).toFixed(1)} fill='none' stroke={color} strokeWidth='0.9' />
            <circle cx={c} cy={c} r={(r * 0.08).toFixed(1)} fill={color} />
            {rays}
        </svg>
    );
}

/** 12-pointed surah/juz/hizb seal medallion with centered Arabic numeral. */
export function SurahSeal12({
    label,
    stroke = '#9A7226',
    text = '#5E4314',
    fill = 'rgba(154,114,38,0.08)',
    size = 34,
}: {
    label: string;
    stroke?: string;
    text?: string;
    fill?: string;
    size?: number;
}) {
    const c = size / 2;
    const fontSize = label.length >= 3 ? 9.5 : 11;
    return (
        <svg
            width={size}
            height={size}
            viewBox={`0 0 ${size} ${size}`}
            style={{flexShrink: 0}}
            aria-hidden='true'
            focusable='false'
        >
            <polygon
                points={starPolygon(c, c, c * 0.94, c * 0.77, 12)}
                fill={fill}
                stroke={stroke}
                strokeWidth='1.15'
                strokeLinejoin='round'
            />
            <circle cx={c} cy={c} r={(c * 0.65).toFixed(2)} fill='none' stroke={stroke} strokeWidth='0.7' opacity='0.65' />
            <text
                x={c}
                y={(c + 3.6).toFixed(2)}
                textAnchor='middle'
                fontFamily='Thmanyah Sans, IBMPlexArabic, sans-serif'
                fontSize={fontSize}
                fontWeight='700'
                fill={text}
            >
                {label}
            </text>
        </svg>
    );
}

/** Crisp 15px Kaaba emblem for Makki suras. */
export function KaabaIcon({size = 15}: {size?: number}) {
    return (
        <svg width={size} height={size} viewBox='0 0 18 18' fill='none' style={{flexShrink: 0}} aria-hidden='true' focusable='false'>
            <path d='M9 2L15.5 5.6v6.8L9 16l-6.5-3.6V5.6L9 2z' fill='#231E18' />
            <path d='M2.5 7.6L9 11.2l6.5-3.6' stroke='#E4C578' strokeWidth='1.35' />
            <path d='M9 11.2V16' stroke='#000' strokeWidth='0.6' opacity='0.4' />
            <path d='M9 2L15.5 5.6 9 9.2 2.5 5.6 9 2z' fill='#322B22' />
        </svg>
    );
}

/** Crisp 15px Green Dome emblem for Madani suras. */
export function MadinahIcon({size = 15}: {size?: number}) {
    return (
        <svg width={size} height={size} viewBox='0 0 18 18' fill='none' style={{flexShrink: 0}} aria-hidden='true' focusable='false'>
            <path d='M3.5 14.2V11c0-3.2 2.4-5.7 5.5-6.6 3.1.9 5.5 3.4 5.5 6.6v3.2h-11z' fill='#145840' />
            <path d='M9 2.2v2.2' stroke='#C8A04A' strokeWidth='1.3' strokeLinecap='round' />
            <circle cx='9' cy='2' r='0.9' fill='#C8A04A' />
            <path d='M2 14.2h14' stroke='#8C6722' strokeWidth='1.35' strokeLinecap='round' />
        </svg>
    );
}

/** 38-bar acoustic waveform heights for the expanded recitation sheet. */
export const WAVE_BARS: readonly number[] = [
    20, 34, 26, 48, 66, 42, 32, 76, 90, 58,
    46, 84, 98, 72, 54, 40, 80, 94, 66, 50,
    68, 86, 60, 44, 30, 72, 82, 56, 38, 62,
    50, 34, 46, 68, 40, 28, 52, 34,
];

/** All 86 Makki suras per standard King Fahd / Tanzil Madani classification (28 Madani). */
export const MAKKI_SURAS: ReadonlySet<number> = new Set([
    1, 6, 7, 10, 11, 12, 14, 15, 16, 17, 18, 19, 20, 21, 23, 25, 26, 27, 28, 29,
    30, 31, 32, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45, 46, 50, 51, 52,
    53, 54, 56, 67, 68, 69, 70, 71, 72, 73, 74, 75, 77, 78, 79, 80, 81, 82, 83,
    84, 85, 86, 87, 88, 89, 90, 91, 92, 93, 94, 95, 96, 97, 100, 101, 102, 103,
    104, 105, 106, 107, 108, 109, 111, 112, 113, 114,
]);

export type SajdahVerse = {
    sura: number;
    aya: number;
    page: number;
    name: string;
};

/** All 15 standard sajdah positions verified against this mushaf's reader.json. */
export const SAJDAH_VERSES: readonly SajdahVerse[] = [
    {sura: 7, aya: 206, page: 176, name: 'الأعراف'},
    {sura: 13, aya: 15, page: 251, name: 'الرعد'},
    {sura: 16, aya: 50, page: 272, name: 'النحل'},
    {sura: 17, aya: 109, page: 293, name: 'الإسراء'},
    {sura: 19, aya: 58, page: 309, name: 'مريم'},
    {sura: 22, aya: 18, page: 334, name: 'الحج'},
    {sura: 22, aya: 77, page: 341, name: 'الحج'},
    {sura: 25, aya: 60, page: 365, name: 'الفرقان'},
    {sura: 27, aya: 26, page: 379, name: 'النمل'},
    {sura: 32, aya: 15, page: 416, name: 'السجدة'},
    {sura: 38, aya: 24, page: 454, name: 'ص'},
    {sura: 41, aya: 38, page: 480, name: 'فصلت'},
    {sura: 53, aya: 62, page: 528, name: 'النجم'},
    {sura: 84, aya: 21, page: 589, name: 'الإنشقاق'},
    {sura: 96, aya: 19, page: 597, name: 'العلق'},
];

/** Exact 60 hizb start pages for the 604-page Madani mushaf (verified against reader.json). */
export const HIZB_START_PAGES: readonly number[] = [
    1, 11, 22, 32, 42, 51, 62, 72, 82, 92,
    102, 112, 121, 132, 142, 151, 162, 173, 182, 192,
    201, 212, 222, 231, 242, 252, 262, 272, 282, 292,
    302, 312, 322, 332, 342, 352, 362, 371, 382, 392,
    402, 413, 422, 431, 442, 451, 462, 472, 482, 491,
    502, 513, 522, 531, 542, 553, 562, 572, 582, 591,
];

/** Returns the 1..60 hizb number containing the given mushaf page. */
export function hizbForPage(page: number): number {
    const safePage = Math.max(1, Math.min(604, Math.floor(page) || 1));
    let low = 0;
    let high = HIZB_START_PAGES.length - 1;
    let candidate = 0;
    while (low <= high) {
        const mid = (low + high) >> 1;
        if (HIZB_START_PAGES[mid] <= safePage) {
            candidate = mid;
            low = mid + 1;
        } else {
            high = mid - 1;
        }
    }
    return candidate + 1;
}

const AR_SKIP_MARKS_RE = /[\u0610-\u061a\u064b-\u065f\u06d6-\u06e6\u06e8-\u06ed\u0640]/;

function normalizeArabicChar(ch: string): string {
    if (ch === '\u0671' || ch === '\u0622' || ch === '\u0623' || ch === '\u0625') return '\u0627';
    if (ch === '\u0624' || ch === '\u0626') return '\u0621';
    if (ch === '\u0649') return '\u064a';
    if (ch === '\u0629') return '\u0647';
    return ch;
}

function nextNonSkipChar(text: string, from: number): string {
    for (let j = from; j < text.length; j++) {
        if (!AR_SKIP_MARKS_RE.test(text[j])) return text[j];
    }
    return '';
}

type NormTokens = {chars: string[]; origStarts: number[]; origEnds: number[]};

function replaceSequence(
    tokens: NormTokens,
    from: string,
    to: string,
    mergeToPrevIndex: number,
): NormTokens {
    const outChars: string[] = [];
    const outStarts: number[] = [];
    const outEnds: number[] = [];
    const src = tokens.chars.join('');
    let i = 0;
    while (i < tokens.chars.length) {
        if (src.startsWith(from, i)) {
            const kept: number[] = [];
            for (let k = 0; k < from.length; k++) {
                if (k !== mergeToPrevIndex) kept.push(i + k);
            }
            if (to.length === kept.length) {
                for (let k = 0; k < kept.length; k++) {
                    const idx = kept[k];
                    outChars.push(to[k]);
                    outStarts.push(tokens.origStarts[idx]);
                    let end = tokens.origEnds[idx];
                    if (idx === i + mergeToPrevIndex - 1) {
                        end = tokens.origEnds[i + mergeToPrevIndex];
                    }
                    outEnds.push(end);
                }
                if (mergeToPrevIndex === 0 && outEnds.length > 0) {
                    // Nothing before in sequence to merge into; keep start from skipped index.
                    outStarts[outStarts.length - kept.length] = tokens.origStarts[i];
                }
                i += from.length;
                continue;
            }
        }
        outChars.push(tokens.chars[i]);
        outStarts.push(tokens.origStarts[i]);
        outEnds.push(tokens.origEnds[i]);
        i++;
    }
    return {chars: outChars, origStarts: outStarts, origEnds: outEnds};
}

function normalizeUthmaniTokens(text: string): NormTokens {
    const chars: string[] = [];
    const origStarts: number[] = [];
    const origEnds: number[] = [];

    for (let i = 0; i < text.length; i++) {
        const ch = text[i];
        if (AR_SKIP_MARKS_RE.test(ch)) {
            if (origEnds.length > 0) origEnds[origEnds.length - 1] = i + 1;
            continue;
        }
        if (/\s/.test(ch)) {
            if (chars.length > 0 && chars[chars.length - 1] !== ' ') {
                chars.push(' ');
                origStarts.push(i);
                origEnds.push(i + 1);
            } else if (chars.length > 0 && chars[chars.length - 1] === ' ') {
                origEnds[origEnds.length - 1] = i + 1;
            }
            continue;
        }
        if (ch === '\u06e7') {
            chars.push('\u064a');
            origStarts.push(i);
            origEnds.push(i + 1);
            continue;
        }
        if (ch === '\u0670') {
            const nextCh = normalizeArabicChar(nextNonSkipChar(text, i + 1));
            if (chars.length > 0 && chars[chars.length - 1] === '\u0648' && nextCh === '\u0647') {
                chars[chars.length - 1] = '\u0627';
                origEnds[origEnds.length - 1] = i + 1;
            } else {
                chars.push('\u0627');
                origStarts.push(i);
                origEnds.push(i + 1);
            }
            continue;
        }
        chars.push(normalizeArabicChar(ch));
        origStarts.push(i);
        origEnds.push(i + 1);
    }

    if (chars.length > 0 && chars[chars.length - 1] === ' ') {
        chars.pop();
        origStarts.pop();
        origEnds.pop();
    }

    let tokens: NormTokens = {chars, origStarts, origEnds};
    // ءا ↔ ا (e.g. ٱلْقُرْءَانُ ↔ القرآن)
    tokens = replaceSequence(tokens, '\u0621\u0627', '\u0627', 0);
    // يا ايها ↔ ياايها (e.g. يَٰٓأَيُّهَا ↔ يا أيها)
    tokens = replaceSequence(tokens, '\u064a\u0627 \u0627\u064a\u0647\u0627', '\u064a\u0627\u0627\u064a\u0647\u0627', 2);
    // رحمان ↔ رحمن (e.g. ٱلرَّحْمَٰنِ ↔ الرحمن)
    tokens = replaceSequence(tokens, '\u0631\u062d\u0645\u0627\u0646', '\u0631\u062d\u0645\u0646', 3);
    // سماوات ↔ سموات (e.g. ٱلسَّمَٰوَٰتِ ↔ السماوات / السموات)
    tokens = replaceSequence(tokens, '\u0633\u0645\u0627\u0648\u0627\u062a', '\u0633\u0645\u0648\u0627\u062a', 2);
    return tokens;
}

/**
 * Highlights matches of `query` inside diacritized Uthmani Arabic `text`
 * while handling Uthmani orthography (dagger alef, small high yeh, waw+dagger+taa,
 * hamza-alef, alef/yaa/taa marbuta variants, spaces, and common Qur'anic spellings).
 */
export function highlightArabicMatch(text: string, query: string): React.ReactNode {
    const trimmed = query.trim();
    if (!trimmed || !text) return text;

    const normQuery = normalizeUthmaniTokens(trimmed).chars.join('');
    if (!normQuery) return text;

    const {chars: normChars, origStarts, origEnds} = normalizeUthmaniTokens(text);
    const normText = normChars.join('');
    const nodes: React.ReactNode[] = [];
    let cursor = 0;
    let searchFrom = 0;
    let key = 0;

    while (searchFrom <= normText.length - normQuery.length) {
        const idx = normText.indexOf(normQuery, searchFrom);
        if (idx === -1) break;
        const start = origStarts[idx];
        const end = origEnds[idx + normQuery.length - 1];
        if (start > cursor) nodes.push(text.slice(cursor, start));
        nodes.push(<mark key={key++}>{text.slice(start, end)}</mark>);
        cursor = end;
        searchFrom = idx + normQuery.length;
    }

    if (nodes.length === 0) return text;
    if (cursor < text.length) nodes.push(text.slice(cursor));
    return nodes;
}
