import React, {useEffect, useRef, useState} from 'react';
import {Icon} from './icons';
import {LtrNum, Shamsa16, WAVE_BARS, formatArabicTime, toArabicDigits} from './mushaf-ornaments';
import rawTimings from '../data/audio-timings.json';
import {
    type AudioTimings,
    hasAyahTimings,
    pageForVerse,
} from './recitation-timing';
import {
    type SeekTarget,
    clampSeekSeconds,
    resolveAyaForPlayback,
    resolveSeekEvent,
    shouldSyncVerseFromTime,
    targetSeekSeconds,
} from './recitation-seek';

const timings = rawTimings as unknown as AudioTimings;

export type Position = {sura: number; aya: number; page: number};
type Index = {
    suras: {number: number; name: string; count: number; page?: number}[];
    pages: {number: number; sura?: number; aya?: number}[];
};
type Status = 'idle' | 'loading' | 'playing' | 'paused' | 'error';
export type PlaybackRate = 0.75 | 1 | 1.25 | 1.5;
export type RepeatMode = 'off' | '3' | 'infinite';
export type SleepMinutes = 0 | 15 | 30 | 60;

const PLAYBACK_RATES: readonly PlaybackRate[] = [0.75, 1, 1.25, 1.5];
const REPEAT_MODES: readonly RepeatMode[] = ['off', '3', 'infinite'];
const SLEEP_OPTIONS: readonly SleepMinutes[] = [0, 15, 30, 60];

const audioURL = (sura: number) =>
    `/assets/audio/islam-sobhi/${String(sura).padStart(3, '0')}.ogg`;

export function useRecitation(index: Index | undefined, follow: (v: Position) => void) {
    const audio = useRef<HTMLAudioElement>(null);
    const current = useRef<Position | undefined>(undefined);
    const currentSura = useRef<number | undefined>(undefined);
    const pendingSeek = useRef<SeekTarget | null>(null);
    const lockedPosition = useRef<Position | undefined>(undefined);
    const seekGraceUntil = useRef(0);
    const request = useRef(0);
    const desired = useRef(false);
    const latest = useRef({index, follow});
    latest.current = {index, follow};

    const [position, setPosition] = useState<Position>();
    const [status, setStatus] = useState<Status>('idle');
    const [time, setTime] = useState(0);
    const [duration, setDuration] = useState(0);
    const [error, setError] = useState('');
    const [playbackRate, setPlaybackRateState] = useState<PlaybackRate>(1);
    const [repeatMode, setRepeatModeState] = useState<RepeatMode>('off');
    const [sleepMinutes, setSleepMinutesState] = useState<SleepMinutes>(0);

    const playbackRateRef = useRef<PlaybackRate>(1);
    const repeatModeRef = useRef<RepeatMode>('off');
    const repeatCompletedRef = useRef(0);
    const sleepTimerRef = useRef<number | null>(null);

    const setPlaybackRate = (rate: PlaybackRate) => {
        playbackRateRef.current = rate;
        setPlaybackRateState(rate);
        if (audio.current) {
            audio.current.playbackRate = rate;
        }
    };

    const cyclePlaybackRate = () => {
        const order: readonly PlaybackRate[] = [1, 1.25, 1.5, 0.75];
        const next = order[(order.indexOf(playbackRateRef.current) + 1) % order.length];
        setPlaybackRate(next);
    };

    const setRepeatMode = (mode: RepeatMode) => {
        repeatModeRef.current = mode;
        repeatCompletedRef.current = 0;
        setRepeatModeState(mode);
    };

    const cycleRepeatMode = () => {
        const next = REPEAT_MODES[(REPEAT_MODES.indexOf(repeatModeRef.current) + 1) % REPEAT_MODES.length];
        setRepeatMode(next);
    };

    const clearSleepTimer = () => {
        if (sleepTimerRef.current !== null) {
            window.clearTimeout(sleepTimerRef.current);
            sleepTimerRef.current = null;
        }
    };

    const fail = () => {
        desired.current = false;
        pendingSeek.current = null;
        lockedPosition.current = undefined;
        seekGraceUntil.current = 0;
        setStatus('error');
        setError('تعذر تشغيل التلاوة. أعد المحاولة.');
    };

    const startPlayback = (el: HTMLAudioElement, token: number) => {
        if (request.current !== token || !desired.current) return;
        el.playbackRate = playbackRateRef.current;
        void el.play().catch(e => {
            if (request.current === token && e.name !== 'AbortError' && desired.current) fail();
        });
    };

    const applySeek = (el: HTMLAudioElement, targetSec: number) => {
        const clamped = clampSeekSeconds(targetSec, el.duration);
        try {
            el.currentTime = clamped;
            setTime(clamped);
            return true;
        } catch {
            return false;
        }
    };

    const play = (v?: Position) => {
        const target = v || current.current;
        const el = audio.current;
        if (!el || !target) return;
        const token = ++request.current;
        const prev = current.current;
        const hasLoadedSrc = Boolean(el.getAttribute('src')) && !el.error;
        const sameSura = hasLoadedSrc && currentSura.current === target.sura;
        const samePosition = sameSura && prev?.sura === target.sura && prev?.aya === target.aya;

        if (!samePosition) {
            repeatCompletedRef.current = 0;
        }

        const targetTimed = hasAyahTimings(timings, target.sura);
        const targetSec = targetTimed ? targetSeekSeconds(timings, target.sura, target.aya) : 0;

        current.current = target;
        currentSura.current = target.sura;
        lockedPosition.current = targetTimed ? target : undefined;
        seekGraceUntil.current = targetTimed ? Date.now() + 1500 : 0;
        setPosition(target);
        setError('');
        desired.current = true;
        el.playbackRate = playbackRateRef.current;
        setStatus('loading');
        latest.current.follow(target);

        if (!sameSura) {
            el.pause();
            pendingSeek.current = targetSec > 0 ? {targetSec, aya: target.aya, attempts: 0} : null;
            el.src = audioURL(target.sura);
            setTime(targetSec);
            setDuration(0);
            if (pendingSeek.current === null) {
                startPlayback(el, token);
            } else {
                el.load();
            }
            return;
        }

        if (!samePosition && targetTimed) {
            // Pause before seeking so stale timeupdate events cannot jump back to the previous ayah/page.
            el.pause();
            if (targetSec === 0) {
                if (el.readyState >= 1 && Number.isFinite(el.currentTime) && el.currentTime > 0.5) {
                    pendingSeek.current = {targetSec: 0, aya: target.aya, attempts: 1};
                    setTime(0);
                    applySeek(el, 0);
                } else {
                    pendingSeek.current = null;
                    if (el.readyState >= 1) applySeek(el, 0);
                    startPlayback(el, token);
                }
            } else {
                pendingSeek.current = {targetSec, aya: target.aya, attempts: 0};
                setTime(targetSec);
                if (el.readyState >= 1) {
                    pendingSeek.current.attempts = 1;
                    applySeek(el, targetSec);
                }
            }
            return;
        }
        startPlayback(el, token);
    };

    const pause = () => {
        ++request.current;
        desired.current = false;
        audio.current?.pause();
        setStatus('paused');
    };

    const setSleepMinutes = (mins: SleepMinutes) => {
        clearSleepTimer();
        setSleepMinutesState(mins);
        if (mins > 0) {
            sleepTimerRef.current = window.setTimeout(() => {
                sleepTimerRef.current = null;
                setSleepMinutesState(0);
                pause();
            }, mins * 60_000);
        }
    };

    const cycleSleepMinutes = () => {
        const idx = SLEEP_OPTIONS.indexOf(sleepMinutes);
        const next = SLEEP_OPTIONS[(idx + 1) % SLEEP_OPTIONS.length];
        setSleepMinutes(next);
    };

    const stop = () => {
        ++request.current;
        desired.current = false;
        pendingSeek.current = null;
        lockedPosition.current = undefined;
        seekGraceUntil.current = 0;
        repeatCompletedRef.current = 0;
        currentSura.current = undefined;
        if (audio.current) {
            audio.current.pause();
            audio.current.removeAttribute('src');
            audio.current.load();
        }
        current.current = undefined;
        setPosition(undefined);
        setTime(0);
        setDuration(0);
        setStatus('idle');
        setError('');
    };

    const seek = (value: number) => {
        const el = audio.current;
        if (!el || !Number.isFinite(el.duration) || el.duration <= 0) return;
        const clamped = clampSeekSeconds(value, el.duration);
        pendingSeek.current = null;
        lockedPosition.current = undefined;
        seekGraceUntil.current = 0;
        repeatCompletedRef.current = 0;
        try {
            el.currentTime = clamped;
            setTime(clamped);
        } catch {
            // Ignore seek failure while stream is not ready.
        }
    };

    const skipSeconds = (delta: number) => {
        const el = audio.current;
        if (!el || !Number.isFinite(el.duration) || el.duration <= 0) return;
        const base = Number.isFinite(el.currentTime) ? el.currentTime : time;
        const target = Math.max(0, Math.min(Math.max(0, el.duration - 0.05), base + delta));
        seek(target);
    };

    const adjacent = (direction: number) => {
        const v = current.current;
        const data = latest.current.index;
        if (!v || !data) return;
        let sura = v.sura;
        let aya = v.aya + direction;
        if (aya > data.suras[sura - 1].count) {
            sura++;
            aya = 1;
        }
        if (aya < 1) {
            sura--;
            aya = data.suras[sura - 1]?.count || 1;
        }
        if (sura < 1 || sura > 114) return;
        return {sura, aya, page: pageForVerse(data, sura, aya)};
    };

    const stepAya = (direction: -1 | 1, fallbackVerse?: Position) => {
        const basePos = current.current || fallbackVerse;
        const data = latest.current.index;
        if (!basePos || !data) return;
        if (!current.current) {
            play(basePos);
            return;
        }
        const next = adjacent(direction);
        if (next) play(next);
    };

    const callbacks = useRef({play, startPlayback, applySeek, fail});
    callbacks.current = {play, startPlayback, applySeek, fail};

    useEffect(() => {
        return () => clearSleepTimer();
    }, []);

    useEffect(() => {
        const el = audio.current;
        if (!el) return;

        const maybeRepeatActiveAya = (): boolean => {
            const mode = repeatModeRef.current;
            if (mode === 'off') return false;
            if (!shouldSyncVerseFromTime({
                pendingSeek: pendingSeek.current,
                seeking: el.seeking,
                desired: desired.current,
                paused: el.paused,
            })) {
                return false;
            }
            const pos = current.current;
            const sura = currentSura.current;
            if (!pos || !sura || pos.sura !== sura || !hasAyahTimings(timings, sura)) return false;
            const range = timings[String(sura)]?.[pos.aya - 1];
            if (!range || !Number.isFinite(el.currentTime)) return false;
            const [, endMs] = range;
            const nowMs = el.currentTime * 1000;
            if (nowMs >= endMs - 60) {
                if (mode === 'infinite' || repeatCompletedRef.current < 2) {
                    if (mode === '3') repeatCompletedRef.current += 1;
                    const startSec = targetSeekSeconds(timings, sura, pos.aya);
                    lockedPosition.current = pos;
                    seekGraceUntil.current = Date.now() + 900;
                    callbacks.current.applySeek(el, startSec);
                    return true;
                }
                repeatCompletedRef.current = 0;
            }
            return false;
        };

        const syncVerseFromTime = () => {
            if (!shouldSyncVerseFromTime({
                pendingSeek: pendingSeek.current,
                seeking: el.seeking,
                desired: desired.current,
                paused: el.paused,
            })) {
                return;
            }
            const sura = currentSura.current;
            const data = latest.current.index;
            if (!sura || !data || !hasAyahTimings(timings, sura)) return;
            if (!Number.isFinite(el.currentTime)) return;
            const lockedAya = lockedPosition.current?.sura === sura ? lockedPosition.current.aya : undefined;
            const withinGrace = Date.now() < seekGraceUntil.current;
            const nextAya = resolveAyaForPlayback(
                timings[String(sura)],
                Math.round(el.currentTime * 1000),
                lockedAya,
                withinGrace,
            );
            if (!nextAya) return;
            if (lockedAya && nextAya > lockedAya) {
                lockedPosition.current = undefined;
                seekGraceUntil.current = 0;
            }
            const prev = current.current;
            if (prev && prev.sura === sura && prev.aya === nextAya) return;
            const nextPos = {sura, aya: nextAya, page: pageForVerse(data, sura, nextAya)};
            current.current = nextPos;
            repeatCompletedRef.current = 0;
            setPosition(nextPos);
            if (!prev || prev.page !== nextPos.page) {
                latest.current.follow(nextPos);
            }
        };

        const attemptPendingSeek = () => {
            const pending = pendingSeek.current;
            if (!pending || el.readyState < 1) return;
            if (pending.attempts >= 4) return;
            const res = resolveSeekEvent(pending, el.currentTime, el.duration);
            if (res.action === 'retry') {
                pending.attempts += 1;
                callbacks.current.applySeek(el, res.clampedTarget);
            } else {
                pendingSeek.current = null;
                seekGraceUntil.current = Date.now() + 1500;
                if (desired.current) {
                    callbacks.current.startPlayback(el, request.current);
                }
            }
        };

        const playing = () => {
            el.playbackRate = playbackRateRef.current;
            if (desired.current && !el.paused) setStatus('playing');
        };
        const waiting = () => {
            if (desired.current) setStatus('loading');
        };
        const paused = () => {
            if (!desired.current && current.current) setStatus(s => (s === 'error' ? s : 'paused'));
        };
        const loadedMetadata = () => {
            el.playbackRate = playbackRateRef.current;
            setDuration(Number.isFinite(el.duration) ? el.duration : 0);
            if (pendingSeek.current !== null) {
                attemptPendingSeek();
                return;
            }
            setTime(Number.isFinite(el.currentTime) ? el.currentTime : 0);
        };
        const onCanPlay = () => {
            if (pendingSeek.current !== null) {
                attemptPendingSeek();
            }
        };
        const update = () => {
            if (maybeRepeatActiveAya()) return;
            if (pendingSeek.current === null) {
                setTime(Number.isFinite(el.currentTime) ? el.currentTime : 0);
            }
            setDuration(Number.isFinite(el.duration) ? el.duration : 0);
            syncVerseFromTime();
        };
        const onSeeked = () => {
            const pending = pendingSeek.current;
            if (pending !== null) {
                const res = resolveSeekEvent(pending, el.currentTime, el.duration);
                if (res.action === 'retry') {
                    pending.attempts += 1;
                    callbacks.current.applySeek(el, res.clampedTarget);
                    return;
                }
                pendingSeek.current = null;
                seekGraceUntil.current = Date.now() + 1500;
                setTime(Number.isFinite(el.currentTime) ? el.currentTime : res.action === 'settled' ? pending.targetSec : 0);
                if (desired.current) {
                    callbacks.current.startPlayback(el, request.current);
                }
                return;
            }
            setTime(Number.isFinite(el.currentTime) ? el.currentTime : 0);
            syncVerseFromTime();
        };
        const ended = () => {
            if (!desired.current) return;
            const mode = repeatModeRef.current;
            const pos = current.current;
            const sura = currentSura.current;
            if (mode !== 'off' && pos && sura && pos.sura === sura && hasAyahTimings(timings, sura)) {
                if (mode === 'infinite' || repeatCompletedRef.current < 2) {
                    if (mode === '3') repeatCompletedRef.current += 1;
                    callbacks.current.play(pos);
                    return;
                }
                repeatCompletedRef.current = 0;
            }
            const data = latest.current.index;
            if (sura && data && sura < 114) {
                const nextSura = sura + 1;
                const nextPage = data.suras[nextSura - 1]?.page || pageForVerse(data, nextSura, 1);
                callbacks.current.play({sura: nextSura, aya: 1, page: nextPage});
            } else {
                desired.current = false;
                setStatus('idle');
            }
        };
        const onError = () => {
            if (desired.current) callbacks.current.fail();
        };

        el.addEventListener('playing', playing);
        el.addEventListener('waiting', waiting);
        el.addEventListener('pause', paused);
        el.addEventListener('ended', ended);
        el.addEventListener('error', onError);
        el.addEventListener('timeupdate', update);
        el.addEventListener('seeked', onSeeked);
        el.addEventListener('loadedmetadata', loadedMetadata);
        el.addEventListener('loadeddata', onCanPlay);
        el.addEventListener('canplay', onCanPlay);
        return () => {
            ++request.current;
            desired.current = false;
            pendingSeek.current = null;
            lockedPosition.current = undefined;
            seekGraceUntil.current = 0;
            el.removeEventListener('playing', playing);
            el.removeEventListener('waiting', waiting);
            el.removeEventListener('pause', paused);
            el.removeEventListener('ended', ended);
            el.removeEventListener('error', onError);
            el.removeEventListener('timeupdate', update);
            el.removeEventListener('seeked', onSeeked);
            el.removeEventListener('loadedmetadata', loadedMetadata);
            el.removeEventListener('loadeddata', onCanPlay);
            el.removeEventListener('canplay', onCanPlay);
            el.pause();
            el.removeAttribute('src');
            el.load();
        };
    }, []);

    const activeKey = position && hasAyahTimings(timings, position.sura) ? `${position.sura}:${position.aya}` : undefined;

    return {
        audio,
        position,
        key: activeKey,
        status,
        time,
        duration,
        error,
        playbackRate,
        setPlaybackRate,
        cyclePlaybackRate,
        repeatMode,
        setRepeatMode,
        cycleRepeatMode,
        sleepMinutes,
        setSleepMinutes,
        cycleSleepMinutes,
        play,
        pause,
        stop,
        adjacent,
        stepAya,
        seek,
        skipSeconds,
    };
}

export type Recitation = ReturnType<typeof useRecitation>;

/** Compact 44px sculpted emerald + gold audio dock matching the Ultimate Edition design. */
export function MobileAudioDock({
    recitation: r,
    verses,
    index,
    bookmarked,
    onToggleBookmark,
    onExpand,
}: {
    recitation: Recitation;
    verses: Position[];
    index: Index;
    bookmarked?: boolean;
    onToggleBookmark?: () => void;
    onExpand?: () => void;
}) {
    const running = r.status === 'playing' || r.status === 'loading';
    const activePos = r.position || verses[0];
    const suraName = activePos ? index.suras[activePos.sura - 1]?.name : '';
    const pct = r.duration > 0 ? Math.min(100, Math.max(0, (r.time / r.duration) * 100)) : 0;
    const ringCircumference = 2 * Math.PI * 14.5;
    const ringOffset = ringCircumference * (1 - pct / 100);
    const titleLabel = activePos
        ? activePos.sura === 2 && activePos.aya === 255
            ? 'آية الكرسي'
            : `سورة ${suraName}`
        : '';
    const subLabel =
        r.status === 'error'
            ? 'تعذر التشغيل — أعد المحاولة'
            : r.status === 'loading'
              ? 'جارٍ التحميل…'
              : activePos
                ? r.duration > 0
                    ? (
                        <>
                            آية {toArabicDigits(activePos.aya)}
                            <span className='qm-sep-dot' aria-hidden='true' />
                            <LtrNum>{formatArabicTime(r.time)}</LtrNum> من <LtrNum>{formatArabicTime(r.duration)}</LtrNum>
                        </>
                    )
                    : `آية ${toArabicDigits(activePos.aya)}`
                : '';

    return (
        <div className='qm-audio-row'>
            <section className={`qm-audio-dock ${running ? 'is-running' : ''}`} aria-label='مشغل تلاوة إسلام صبحي'>
                <button
                    type='button'
                    className='qm-play-ring'
                    aria-label={running ? 'إيقاف التلاوة مؤقتًا' : r.status === 'error' ? 'إعادة تشغيل التلاوة' : 'تشغيل تلاوة إسلام صبحي'}
                    disabled={!verses.length && !r.position}
                    onClick={() => (running ? r.pause() : r.play(r.position || verses[0]))}
                >
                    <svg width='32' height='32' viewBox='0 0 32 32' aria-hidden='true' focusable='false'>
                        <circle cx='16' cy='16' r='14.5' fill='none' stroke='rgba(232,201,126,0.22)' strokeWidth='2' />
                        <circle
                            cx='16'
                            cy='16'
                            r='14.5'
                            fill='none'
                            stroke='#EDD28C'
                            strokeWidth='2'
                            strokeDasharray={ringCircumference.toFixed(2)}
                            strokeDashoffset={ringOffset.toFixed(2)}
                            strokeLinecap='round'
                            transform='rotate(-90 16 16)'
                        />
                    </svg>
                    <span className='qm-play-core'>
                        <Icon name={running ? 'pause' : 'play'} size={11} />
                    </span>
                </button>

                <button
                    type='button'
                    className='qm-audio-meta'
                    onClick={onExpand}
                    aria-label='فتح مشغل التلاوة الموسّع'
                    role='status'
                >
                    <b>
                        إسلام صبحي
                        {titleLabel ? (
                            <>
                                <span className='qm-sep-dot' aria-hidden='true' />
                                {titleLabel}
                            </>
                        ) : null}
                    </b>
                    <span>{subLabel}</span>
                </button>

                <span className='qm-dock-sep' aria-hidden='true' />

                <button
                    type='button'
                    className='qm-dock-ico'
                    aria-label='توسيع مشغل التلاوة'
                    onClick={onExpand}
                >
                    <Icon name='chevron-up' size={16} />
                </button>

                {onToggleBookmark && (
                    <button
                        type='button'
                        className={`qm-dock-ico ${bookmarked ? 'is-gold' : ''}`}
                        aria-pressed={Boolean(bookmarked)}
                        aria-label={bookmarked ? 'إزالة علامة الصفحة' : 'حفظ علامة الصفحة'}
                        onClick={onToggleBookmark}
                    >
                        <Icon name={bookmarked ? 'bookmark-filled' : 'bookmark'} size={15} />
                    </button>
                )}
            </section>
        </div>
    );
}

/** Full-height emerald expanded recitation sheet over a blurred mushaf page backdrop. */
export function ExpandedRecitationSheet({
    recitation: r,
    index,
    fallbackVerse,
    activeVerseText,
    onClose,
}: {
    recitation: Recitation;
    index: Index;
    fallbackVerse?: Position;
    activeVerseText?: string;
    onClose: () => void;
}) {
    const running = r.status === 'playing' || r.status === 'loading';
    const activePos = r.position || fallbackVerse;
    const activePage = activePos?.page || 1;
    const suraName = activePos ? index.suras[activePos.sura - 1]?.name : '';
    const pct = r.duration > 0 ? Math.min(100, Math.max(0, (r.time / r.duration) * 100)) : 0;
    const filledBars = Math.round((pct / 100) * WAVE_BARS.length);

    const repeatLabel =
        r.repeatMode === 'infinite'
            ? 'تكرار ∞'
            : r.repeatMode === '3'
              ? <>تكرار <LtrNum>٣×</LtrNum></>
              : 'تكرار';

    const rateDisplay = toArabicDigits(String(r.playbackRate).replace('.', '٫'));
    const sleepLabel = r.sleepMinutes > 0 ? `${toArabicDigits(r.sleepMinutes)} دقيقة` : 'مؤقت النوم';

    const handleWaveSeek = (e: React.MouseEvent<HTMLDivElement>) => {
        if (!r.duration) return;
        const rect = e.currentTarget.getBoundingClientRect();
        // Waveform progresses strictly LTR so elapsed time, filled gold bars, playhead, and click seek always match.
        const rel = (e.clientX - rect.left) / rect.width;
        const ratio = Math.max(0, Math.min(1, rel));
        r.seek(ratio * r.duration);
    };

    const handleWaveKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
        if (!r.duration) return;
        if (e.key === 'ArrowRight') {
            e.preventDefault();
            r.skipSeconds(5);
        } else if (e.key === 'ArrowLeft') {
            e.preventDefault();
            r.skipSeconds(-5);
        }
    };

    return (
        <div
            className='qm-player-overlay'
            role='dialog'
            aria-modal='true'
            aria-label='مشغل التلاوة الموسّع'
        >
            <div className='qm-player-bg' aria-hidden='true'>
                <img src={`/assets/pages/${String(activePage).padStart(3, '0')}.webp`} alt='' />
            </div>
            <button
                type='button'
                className='qm-player-veil'
                aria-label='إغلاق مشغل التلاوة'
                onClick={onClose}
            />

            <div className='qm-player-sheet'>
                <div className='qm-player-shamsa' aria-hidden='true'>
                    <Shamsa16 size={200} color='#E4C578' opacity={0.14} />
                </div>
                <div className='qm-player-grab' aria-hidden='true' />

                <div className='qm-player-top'>
                    <button
                        type='button'
                        className='qm-player-close'
                        aria-label='تصغير مشغل التلاوة'
                        onClick={onClose}
                    >
                        <Icon name='chevron-down' size={17} />
                    </button>
                </div>

                <div className='qm-player-vcard'>
                    <div className='qm-player-vtext'>
                        {activeVerseText || `سورة ${suraName}`}
                    </div>
                    {activePos && (
                        <div className='qm-player-vref'>
                            سورة {suraName}
                            <span className='qm-sep-dot' aria-hidden='true' />
                            الآية {toArabicDigits(activePos.aya)}
                            <span className='qm-sep-dot' aria-hidden='true' />
                            ص {toArabicDigits(activePos.page)}
                        </div>
                    )}
                </div>

                <div className='qm-player-rec'>
                    <h3>الشيخ إسلام صبحي</h3>
                </div>

                <div
                    className='qm-wave-wrap'
                    dir='ltr'
                    role='slider'
                    tabIndex={0}
                    aria-label='موضع التلاوة'
                    aria-valuemin={0}
                    aria-valuemax={Math.round(r.duration)}
                    aria-valuenow={Math.round(r.time)}
                    onClick={handleWaveSeek}
                    onKeyDown={handleWaveKeyDown}
                >
                    <div className='qm-wave' dir='ltr' aria-hidden='true'>
                        {WAVE_BARS.map((h, i) => (
                            <i
                                key={i}
                                style={{
                                    height: `${h}%`,
                                    background: i < filledBars ? '#EDD28C' : 'rgba(255,255,255,0.22)',
                                }}
                            />
                        ))}
                    </div>
                    <div
                        className='qm-playhead'
                        aria-hidden='true'
                        style={{left: `${pct}%`}}
                    />
                </div>

                <div className='qm-player-times' dir='ltr'>
                    <span><LtrNum>{formatArabicTime(r.time)}</LtrNum></span>
                    <span><LtrNum>{formatArabicTime(r.duration)}</LtrNum></span>
                </div>

                <div className='qm-player-ctrls' dir='ltr'>
                    <button
                        type='button'
                        className='qm-player-cbtn'
                        aria-label='الآية السابقة'
                        disabled={!activePos}
                        onClick={() => r.stepAya(-1, fallbackVerse)}
                    >
                        <Icon name='skip-prev' size={19} />
                    </button>
                    <button
                        type='button'
                        className='qm-player-cbtn'
                        aria-label='رجوع ١٠ ثوانٍ'
                        disabled={!r.duration}
                        onClick={() => r.skipSeconds(-10)}
                    >
                        <Icon name='rewind-10' size={20} />
                        <small>١٠ث</small>
                    </button>
                    <button
                        type='button'
                        className='qm-player-main'
                        aria-label={running ? 'إيقاف مؤقت' : 'تشغيل التلاوة'}
                        disabled={!activePos}
                        onClick={() => (running ? r.pause() : r.play(activePos))}
                    >
                        <Icon name={running ? 'pause' : 'play'} size={22} />
                    </button>
                    <button
                        type='button'
                        className='qm-player-cbtn'
                        aria-label='تقديم ١٠ ثوانٍ'
                        disabled={!r.duration}
                        onClick={() => r.skipSeconds(10)}
                    >
                        <Icon name='forward-10' size={20} />
                        <small>١٠ث</small>
                    </button>
                    <button
                        type='button'
                        className='qm-player-cbtn'
                        aria-label='الآية التالية'
                        disabled={!activePos}
                        onClick={() => r.stepAya(1, fallbackVerse)}
                    >
                        <Icon name='skip-next' size={19} />
                    </button>
                </div>

                <div className='qm-player-opts'>
                    <button
                        type='button'
                        className={`qm-player-opt ${r.repeatMode !== 'off' ? 'is-on' : ''}`}
                        aria-pressed={r.repeatMode !== 'off'}
                        onClick={r.cycleRepeatMode}
                    >
                        <Icon name='repeat' size={14} />
                        <span>{repeatLabel}</span>
                    </button>
                    <button
                        type='button'
                        className={`qm-player-opt ${r.playbackRate !== 1 ? 'is-on' : ''}`}
                        onClick={r.cyclePlaybackRate}
                    >
                        <span>السرعة <LtrNum>{rateDisplay}×</LtrNum></span>
                    </button>
                    <button
                        type='button'
                        className={`qm-player-opt ${r.sleepMinutes > 0 ? 'is-on' : ''}`}
                        aria-pressed={r.sleepMinutes > 0}
                        onClick={r.cycleSleepMinutes}
                    >
                        <Icon name='timer' size={14} />
                        <span>{sleepLabel}</span>
                    </button>
                </div>
            </div>
        </div>
    );
}

// Keep unused constant referenced only if needed by callers for type safety.
export const SUPPORTED_RATES = PLAYBACK_RATES;
