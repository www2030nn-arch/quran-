import React, {useEffect, useLayoutEffect, useRef, useState} from 'react';
import {ExpandedRecitationSheet, MobileAudioDock, useRecitation} from './recitation';
import {VerseRegions} from './verse-regions';
import {Icon} from './icons';
import {
    HIZB_START_PAGES,
    KaabaIcon,
    LtrNum,
    MAKKI_SURAS,
    MadinahIcon,
    SAJDAH_VERSES,
    Shamsa16,
    SurahSeal12,
    hizbForPage,
    highlightArabicMatch,
    toArabicDigits,
} from './mushaf-ornaments';
import {classifyHorizontalSwipe, computeDragOffset} from './swipe-gesture';

declare global {
    interface Window {
        AndroidBridge?: {
            setPlaying: (playing: boolean) => void;
        };
        __quranHandleBack?: () => boolean;
    }
}

type NavTab = 'mushaf' | 'index' | 'search' | 'bookmarks';
type IndexSubTab = 'suras' | 'juz' | 'hizb' | 'sajdah';
type Sura = {number: number; name: string; count: number; page: number};
type Boundary = {number: number; page?: number; sura?: number; aya?: number};
type Index = {suras: Sura[]; juz: Boundary[]; pages: Boundary[]};
type ReaderState = {page: number; bookmarks: number[]};
type Verse = {sura: number; aya: number; page: number; text: string; bismillah?: string};
type PageData = {number: number; verses: Verse[]};
type Turn = {direction: 'next' | 'previous'; from: PageData[]; to: PageData[]; duration: number};
type RecentSura = {number: number; name: string; page: number};

const ar = (n: number) => toArabicDigits(n);

const SEARCH_SUGGESTIONS = ['آية الكرسي', 'الصلاة', 'الرحمن', 'الصبر', 'القيامة'];
const WIRD_DAY_LABELS = ['س', 'ح', 'ن', 'ث', 'ر', 'خ', 'ج'] as const;
const RECENT_SURAS_KEY = 'qm_recent_suras';
const WIRD_DAYS_KEY = 'qm_wird_days';

function readRecentSuras(): RecentSura[] {
    try {
        const raw = window.localStorage.getItem(RECENT_SURAS_KEY);
        if (!raw) return [];
        const parsed = JSON.parse(raw);
        if (!Array.isArray(parsed)) return [];
        return parsed
            .filter((x): x is RecentSura => x && Number.isInteger(x.number) && typeof x.name === 'string' && Number.isInteger(x.page))
            .slice(0, 3);
    } catch {
        return [];
    }
}

function writeRecentSuras(items: RecentSura[]) {
    try {
        window.localStorage.setItem(RECENT_SURAS_KEY, JSON.stringify(items.slice(0, 3)));
    } catch {
        // Ignore storage quota errors in restricted WebViews.
    }
}

function readWirdDays(): boolean[] {
    try {
        const raw = window.localStorage.getItem(WIRD_DAYS_KEY);
        if (!raw) return Array(7).fill(false);
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length === 7) {
            return parsed.map(Boolean);
        }
    } catch {
        // Ignore malformed storage.
    }
    return Array(7).fill(false);
}

function writeWirdDays(days: boolean[]) {
    try {
        window.localStorage.setItem(WIRD_DAYS_KEY, JSON.stringify(days));
    } catch {
        // Ignore storage errors.
    }
}

/** Maps JS getDay() (0=Sun..6=Sat) to our Saturday-first index (0=Sat..6=Fri). */
function todayWirdIndex(): number {
    return (new Date().getDay() + 1) % 7;
}

async function api<T>(path: string, signal?: AbortSignal, body?: unknown): Promise<T> {
    const response = await fetch(`/api/v1/${path}`, {
        credentials: 'same-origin',
        signal,
        ...(body
            ? {
                  method: 'POST',
                  headers: {'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest'},
                  body: JSON.stringify(body),
              }
            : {}),
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'تعذر تحميل البيانات');
    return data;
}

function QuranPage({
    data,
    decorative = false,
    activeVerse,
    onPlay,
}: {
    data: PageData;
    decorative?: boolean;
    activeVerse?: string;
    onPlay?: (v: Verse) => void;
}) {
    const [imageError, setImageError] = useState(false);
    const [imageAttempt, setImageAttempt] = useState(0);

    useEffect(() => {
        setImageError(false);
        setImageAttempt(0);
    }, [data.number]);

    return (
        <article
            className={`wq-text-page wq-image-page ${data.number <= 2 ? 'wq-opening-page' : ''}`}
            data-page={data.number}
            aria-label={decorative ? undefined : `صفحة ${ar(data.number)} من المصحف`}
        >
            <div className='wq-facsimile'>
                <img
                    key={imageAttempt}
                    onError={() => setImageError(true)}
                    className='wq-page-image'
                    src={`/assets/pages/${String(data.number).padStart(3, '0')}.webp${imageAttempt ? `?retry=${imageAttempt}` : ''}`}
                    alt={`صفحة ${ar(data.number)} من المصحف`}
                    draggable={false}
                />
                {imageError && !decorative && (
                    <div className='wq-image-error' role='alert'>
                        <p>تعذر تحميل صورة الصفحة</p>
                        <button
                            type='button'
                            onClick={() => {
                                setImageError(false);
                                setImageAttempt(n => n + 1);
                            }}
                        >
                            إعادة التحميل
                        </button>
                    </div>
                )}
                <VerseRegions page={data.number} verses={data.verses} activeVerse={activeVerse} onPlay={decorative ? undefined : onPlay} />
            </div>
        </article>
    );
}

export function App() {
    const [index, setIndex] = useState<Index>();
    const [page, setPage] = useState(1);
    const [bookmarks, setBookmarks] = useState<number[]>([]);
    const [ready, setReady] = useState(false);
    const [error, setError] = useState('');
    const [saveError, setSaveError] = useState('');
    const [activeNav, setActiveNav] = useState<NavTab>('mushaf');
    const [indexSubTab, setIndexSubTab] = useState<IndexSubTab>('suras');
    const [immersive, setImmersive] = useState(false);
    const [playerExpanded, setPlayerExpanded] = useState(false);
    const [jumpSheet, setJumpSheet] = useState(false);
    const [jumpValue, setJumpValue] = useState('1');
    const [jumpError, setJumpError] = useState('');
    const [scrubPage, setScrubPage] = useState<number | null>(null);
    const scrubTimerRef = useRef<number | null>(null);
    const [recentSuras, setRecentSuras] = useState<RecentSura[]>(() => readRecentSuras());
    const [wirdDays, setWirdDays] = useState<boolean[]>(() => readWirdDays());
    const [bookmarkSnippets, setBookmarkSnippets] = useState<Record<number, string>>({});
    const [filter, setFilter] = useState('');
    const [query, setQuery] = useState('');
    const [results, setResults] = useState<{results: Verse[]; total: number; query: string}>();
    const [searching, setSearching] = useState(false);
    const [searchError, setSearchError] = useState('');
    const [bookPages, setBookPages] = useState<PageData[]>([]);
    const bookRef = useRef<PageData[]>([]);
    const pageCache = useRef(new Map<number, PageData>());
    const imageCache = useRef(new Map<number, Promise<void>>());
    const [turn, setTurn] = useState<Turn>();
    const [loading, setLoading] = useState(false);
    const busy = useRef(false);
    const pendingNavigation = useRef<{page: number; animate: boolean} | null>(null);
    const navigationTarget = useRef(1);
    const animateNavigation = useRef(false);
    const [layout, setLayout] = useState({spread: false, width: 340, height: 486});
    const [pageError, setPageError] = useState('');
    const [pageRetry, setPageRetry] = useState(0);
    const [savingBookmark, setSavingBookmark] = useState(false);
    const queue = useRef<Promise<unknown>>(Promise.resolve());
    const mounted = useRef(true);
    const searchController = useRef<AbortController | null>(null);
    const stageRef = useRef<HTMLDivElement>(null);
    const bookElRef = useRef<HTMLDivElement>(null);
    const suppressClickUntil = useRef(0);
    const pointerStart = useRef<{id: number; x: number; y: number; startedOnVerse: boolean; startedInsideBook: boolean; moved: boolean} | null>(null);

    const recitation = useRecitation(index, v => {
        const first = layout.spread ? page - ((page - 1) % 2) : page;
        if (v.page < first || v.page > first + (layout.spread ? 1 : 0)) go(v.page, false, true);
    });

    // Sync Android RecitationService state.
    useEffect(() => {
        const isPlaying = recitation.status === 'playing' || recitation.status === 'loading';
        try {
            window.AndroidBridge?.setPlaying(isPlaying);
        } catch {
            // Optional on non-Android preview.
        }
    }, [recitation.status]);

    // Android back button handler (close ExpandedRecitationSheet first!).
    useEffect(() => {
        window.__quranHandleBack = () => {
            if (playerExpanded) {
                setPlayerExpanded(false);
                return true;
            }
            if (jumpSheet) {
                setJumpSheet(false);
                return true;
            }
            if (immersive) {
                setImmersive(false);
                return true;
            }
            if (activeNav !== 'mushaf') {
                setActiveNav('mushaf');
                return true;
            }
            return false;
        };
        return () => {
            delete window.__quranHandleBack;
        };
    }, [playerExpanded, jumpSheet, immersive, activeNav]);

    useEffect(() => {
        mounted.current = true;
        const c = new AbortController();
        Promise.all([api<Index>('index', c.signal), api<ReaderState>('me', c.signal)])
            .then(([data, state]) => {
                setIndex(data);
                navigationTarget.current = state.page;
                setPage(state.page);
                setJumpValue(String(state.page));
                setBookmarks(state.bookmarks);
                setReady(true);
            })
            .catch(e => {
                if (!c.signal.aborted) setError(e.message);
            });
        return () => {
            mounted.current = false;
            c.abort();
            searchController.current?.abort();
            if (scrubTimerRef.current !== null) window.clearTimeout(scrubTimerRef.current);
        };
    }, []);

    const save = (kind: string, target: number) => {
        const next = queue.current.catch(() => undefined).then(() => api<ReaderState>('me', undefined, {kind, page: target}));
        queue.current = next;
        return next
            .then(state => {
                if (mounted.current) {
                    setBookmarks(state.bookmarks);
                    setSaveError('');
                }
            })
            .catch(e => {
                if (mounted.current) setSaveError(e.message);
            });
    };

    const toggleBookmark = (targetPage: number) => {
        if (savingBookmark) return;
        setSavingBookmark(true);
        void save('bookmark', targetPage).finally(() => {
            if (mounted.current) setSavingBookmark(false);
        });
    };

    useEffect(() => {
        if (!ready) return;
        const timeout = window.setTimeout(() => {
            void save('progress', page);
        }, 600);
        return () => window.clearTimeout(timeout);
    }, [page, ready]);

    // Record recently visited suras (max 3 unique).
    useEffect(() => {
        if (!ready || !index) return;
        const pgInfo = index.pages[page - 1];
        const visited = index.suras.find(s => s.number === pgInfo?.sura);
        if (!visited) return;
        setRecentSuras(prev => {
            const next = [
                {number: visited.number, name: visited.name, page},
                ...prev.filter(item => item.number !== visited.number),
            ].slice(0, 3);
            writeRecentSuras(next);
            return next;
        });
    }, [page, ready, index]);

    useLayoutEffect(() => {
        const area = stageRef.current;
        if (!area || activeNav !== 'mushaf') return;
        const PAGE_RATIO = 900 / 1437;
        const resize = () => {
            const spread = area.clientWidth >= 760;
            const ratio = spread ? PAGE_RATIO * 2 : PAGE_RATIO;
            const padX = spread ? 96 : 24;
            const padY = immersive ? 20 : 12;
            const maxW = Math.max(180, area.clientWidth - padX);
            const maxH = Math.max(240, area.clientHeight - padY);
            const width = Math.min(maxW, maxH * ratio);
            const height = width / ratio;
            setLayout(old =>
                old.spread === spread && Math.abs(old.width - width) < 1 && Math.abs(old.height - height) < 1
                    ? old
                    : {spread, width, height},
            );
        };
        resize();
        const observer = new ResizeObserver(resize);
        observer.observe(area);
        return () => observer.disconnect();
    }, [ready, activeNav, immersive]);

    const finishTurn = () => {
        if (turn) {
            bookRef.current = turn.to;
            setBookPages(turn.to);
            setTurn(undefined);
        }
        busy.current = false;
    };

    useEffect(() => {
        if (!turn) return;
        const timer = window.setTimeout(finishTurn, turn.duration + 80);
        return () => window.clearTimeout(timer);
    }, [turn]);

    const prepareImage = (n: number) => {
        const cached = imageCache.current.get(n);
        if (cached) return cached;
        const image = new Image();
        image.decoding = 'async';
        image.src = `/assets/pages/${String(n).padStart(3, '0')}.webp`;
        const task = image.decode().catch(() => undefined);
        imageCache.current.set(n, task);
        while (imageCache.current.size > 16) imageCache.current.delete(imageCache.current.keys().next().value!);
        return task;
    };

    const loadPage = async (n: number, signal?: AbortSignal) => {
        const cached = pageCache.current.get(n);
        if (cached) return cached;
        const data = await api<PageData>(`pages/${n}`, signal);
        pageCache.current.set(n, data);
        while (pageCache.current.size > 16) pageCache.current.delete(pageCache.current.keys().next().value!);
        return data;
    };

    // Load real first-verse snippets for bookmarked pages from offline /api/v1/pages/<n>.
    useEffect(() => {
        if (activeNav !== 'bookmarks' || !bookmarks.length) return;
        const c = new AbortController();
        for (const n of bookmarks) {
            if (bookmarkSnippets[n]) continue;
            const cached = pageCache.current.get(n);
            if (cached?.verses?.[0]?.text) {
                setBookmarkSnippets(prev => (prev[n] ? prev : {...prev, [n]: cached.verses[0].text}));
                continue;
            }
            void loadPage(n, c.signal)
                .then(d => {
                    const snippet = d.verses?.[0]?.text;
                    if (snippet && !c.signal.aborted) {
                        setBookmarkSnippets(prev => (prev[n] ? prev : {...prev, [n]: snippet}));
                    }
                })
                .catch(() => undefined);
        }
        return () => c.abort();
    }, [activeNav, bookmarks]);

    useEffect(() => {
        if (!bookPages.length) return;
        const c = new AbortController();
        const first = bookPages[0].number;
        const last = bookPages[bookPages.length - 1].number;
        for (const n of [first - 1, first - 2, last + 1, last + 2]) {
            if (n >= 1 && n <= 604) {
                void loadPage(n, c.signal).catch(() => undefined);
                void prepareImage(n);
            }
        }
        return () => c.abort();
    }, [bookPages]);

    useEffect(() => {
        if (!ready) return;
        const c = new AbortController();
        const first = layout.spread ? page - ((page - 1) % 2) : page;
        const numbers = layout.spread ? [first, first + 1] : [first];
        setLoading(true);
        setPageError('');
        busy.current = true;
        setTurn(undefined);
        Promise.all(numbers.map(n => loadPage(n, c.signal)))
            .then(async data => {
                await Promise.all(data.map(d => prepareImage(d.number)));
                if (c.signal.aborted) return;
                const previous = bookRef.current;
                const animate =
                    animateNavigation.current &&
                    previous.length === data.length &&
                    previous[0].number !== data[0].number &&
                    !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
                if (animate) {
                    setTurn({
                        direction: data[0].number > previous[0].number ? 'next' : 'previous',
                        from: previous,
                        to: data,
                        duration: pendingNavigation.current ? 220 : 480,
                    });
                } else {
                    bookRef.current = data;
                    setBookPages(data);
                    busy.current = false;
                }
                setLoading(false);
            })
            .catch(e => {
                if (!c.signal.aborted) {
                    pendingNavigation.current = null;
                    setPageError(e.message);
                    setLoading(false);
                    busy.current = false;
                }
            });
        return () => c.abort();
    }, [page, ready, pageRetry, layout.spread]);

    const go = (n: number, animate = false, followingAudio = false, fromQueue = false) => {
        if (!Number.isInteger(n) || n < 1 || n > 604) return;
        if (busy.current && fromQueue) return;
        if (!fromQueue) pendingNavigation.current = null;
        if (n === page) {
            setActiveNav('mushaf');
            setJumpSheet(false);
            return;
        }
        if (!followingAudio) recitation.stop();
        busy.current = true;
        animateNavigation.current = animate;
        navigationTarget.current = n;
        setPage(n);
        setJumpValue(String(n));
        setJumpError('');
        setActiveNav('mushaf');
        setJumpSheet(false);
    };

    const spreadFirst = layout.spread ? page - ((page - 1) % 2) : page;
    const previousPage = layout.spread ? spreadFirst - 2 : page - 1;
    const nextPage = layout.spread ? spreadFirst + 2 : page + 1;

    const navigate = (direction: 'next' | 'previous', animate = true) => {
        const origin = pendingNavigation.current?.page ?? navigationTarget.current;
        const first = layout.spread ? origin - ((origin - 1) % 2) : origin;
        const target = Math.max(1, Math.min(layout.spread ? 603 : 604, first + (direction === 'next' ? 1 : -1) * (layout.spread ? 2 : 1)));
        if (busy.current) {
            pendingNavigation.current = {page: target, animate};
            return;
        }
        go(target, animate);
    };

    useEffect(() => {
        if (loading || turn || busy.current) return;
        const pending = pendingNavigation.current;
        if (!pending) return;
        if (pending.page === page) {
            pendingNavigation.current = null;
            return;
        }
        const first = layout.spread ? page - ((page - 1) % 2) : page;
        const next = first + Math.sign(pending.page - first) * (layout.spread ? 2 : 1);
        if (next === pending.page) pendingNavigation.current = null;
        go(next, pending.animate, false, true);
    }, [loading, turn, bookPages]);

    const playAndOpen = (pos: {sura: number; aya: number; page: number}) => {
        if (pos.page !== page) go(pos.page, false, true);
        else setActiveNav('mushaf');
        recitation.play(pos);
    };

    const runSearch = async (text: string) => {
        const trimmed = text.trim();
        if (trimmed.length < 2) {
            setResults(undefined);
            setSearchError('اكتب حرفين على الأقل للبحث');
            return;
        }
        searchController.current?.abort();
        const c = new AbortController();
        searchController.current = c;
        setSearching(true);
        setSearchError('');
        setResults(undefined);
        try {
            const data = await api<{results: Verse[]; total: number}>(`search?q=${encodeURIComponent(trimmed)}`, c.signal);
            setResults({...data, query: trimmed});
        } catch (err) {
            if (!c.signal.aborted) setSearchError((err as Error).message);
        } finally {
            if (!c.signal.aborted) setSearching(false);
        }
    };

    const toggleWirdDay = (idx: number) => {
        setWirdDays(prev => {
            const next = [...prev];
            next[idx] = !next[idx];
            writeWirdDays(next);
            return next;
        });
    };

    const commitScrubPage = (target: number) => {
        if (scrubTimerRef.current !== null) {
            window.clearTimeout(scrubTimerRef.current);
            scrubTimerRef.current = null;
        }
        setScrubPage(null);
        go(target, false);
    };

    const handleScrubChange = (val: number) => {
        const target = Math.max(1, Math.min(604, Math.round(val)));
        setScrubPage(target);
        if (scrubTimerRef.current !== null) window.clearTimeout(scrubTimerRef.current);
        scrubTimerRef.current = window.setTimeout(() => {
            scrubTimerRef.current = null;
            go(target, false);
        }, 120);
    };

    const current = index?.pages[page - 1];
    const sura = index?.suras.find(s => s.number === current?.sura);
    const juz = index?.juz.filter(j => (j.page || 0) <= page).at(-1);
    const currentHizb = hizbForPage(page);
    const bookmarked = bookmarks.includes(page);
    const normalize = (value: string) =>
        value
            .normalize('NFD')
            .replace(/[\u0610-\u061a\u064b-\u065f\u0670\u06d6-\u06ed\u0640]/g, '')
            .replace(/[\u0671\u0622\u0623\u0625]/g, '\u0627')
            .replace(/\u0629/g, '\u0647')
            .replace(/\u0649/g, '\u064a')
            .replace(/\s+/g, ' ')
            .trim();
    const normalizedFilter = normalize(filter).replace(/^سوره\s+/, '');
    const filteredSuras = index?.suras.filter(s => normalize(s.name).includes(normalizedFilter)) || [];
    const khatmahPct = Math.round((page / 604) * 100);
    const remainingPages = Math.max(0, 604 - page);
    const currentJuzNum = juz?.number || 1;
    const remainingJuz = Math.max(0, 30 - currentJuzNum);
    const completedWirdCount = wirdDays.filter(Boolean).length;
    const todayIdx = todayWirdIndex();
    const displayedScrubPage = scrubPage ?? page;
    const scrubPct = ((displayedScrubPage - 1) / 603) * 100;

    const previewPageNum = Math.max(1, Math.min(604, Number(jumpValue.replace(/[٠-٩]/g, c => String('٠١٢٣٤٥٦٧٨٩'.indexOf(c)))) || page));
    const previewSura = index?.suras.find(s => s.number === index.pages[previewPageNum - 1]?.sura);
    const previewJuz = index?.juz.filter(j => (j.page || 0) <= previewPageNum).at(-1);

    const visibleVerses = bookPages.flatMap(p => p.verses);
    const activeAudioPos = recitation.position || visibleVerses[0];
    const activeVerseText = activeAudioPos
        ? visibleVerses.find(v => v.sura === activeAudioPos.sura && v.aya === activeAudioPos.aya)?.text
            ?? pageCache.current.get(activeAudioPos.page)?.verses.find(v => v.sura === activeAudioPos.sura && v.aya === activeAudioPos.aya)?.text
        : undefined;

    const ringCircumference = 2 * Math.PI * 38;
    const ringOffset = ringCircumference * (1 - khatmahPct / 100);

    return (
        <section className={`qm-app ${immersive && activeNav === 'mushaf' ? 'is-immersive' : ''}`} dir='rtl' aria-label='القرآن الكريم'>
            <audio ref={recitation.audio} preload='none' aria-label='تلاوة إسلام صبحي' />
            <h1 className='qm-sr-only'>القرآن الكريم</h1>

            {error ? (
                <div role='alert' className='qm-status-banner'>
                    <strong>{error}</strong>
                    <button
                        type='button'
                        className='qm-search-submit'
                        onClick={() => window.location.reload()}
                    >
                        إعادة المحاولة
                    </button>
                </div>
            ) : !ready ? (
                <div role='status' className='qm-status-banner'>
                    <strong>جارٍ تجهيز المصحف الشريف…</strong>
                </div>
            ) : (
                <>
                    {/* Silk bookmark ribbon when current page is bookmarked */}
                    {activeNav === 'mushaf' && !immersive && bookmarked && (
                        <div className='qm-ribbon' aria-hidden='true' />
                    )}

                    {/* Quiet Topbar (shown on Mushaf view) */}
                    {activeNav === 'mushaf' && (
                        <header className={`qm-topbar ${bookmarked ? 'has-ribbon' : ''}`}>
                            <button
                                type='button'
                                className='qm-sura-trigger'
                                aria-label='الانتقال السريع إلى صفحة'
                                onClick={() => {
                                    setJumpValue(String(page));
                                    setJumpError('');
                                    setJumpSheet(true);
                                }}
                            >
                                <span>سورة {sura?.name}</span>
                            </button>

                            <div className='qm-top-actions'>
                                <span className='qm-juz-label'>
                                    الجزء {ar(currentJuzNum)}
                                    <span className='qm-sep-dot' aria-hidden='true' />
                                    الحزب {ar(currentHizb)}
                                </span>
                                <button
                                    type='button'
                                    className='qm-top-icon'
                                    aria-label='وضع القراءة الكاملة'
                                    onClick={() => setImmersive(v => !v)}
                                >
                                    <Icon name={immersive ? 'collapse' : 'expand'} size={15} />
                                </button>
                            </div>
                        </header>
                    )}

                    {saveError && (
                        <div role='alert' className='qm-toast-error'>
                            <span>{saveError}</span>
                            <button type='button' onClick={() => void save('progress', page)}>
                                إعادة
                            </button>
                        </div>
                    )}

                    {/* Main View */}
                    <main className='qm-main'>
                        {/* 1. Mushaf Reader Screen */}
                        <div
                            style={{display: activeNav === 'mushaf' ? 'flex' : 'none', flexDirection: 'column', flex: 1, minHeight: 0}}
                            aria-hidden={activeNav !== 'mushaf'}
                        >
                            {immersive && (
                                <button
                                    type='button'
                                    className='qm-immersive-exit'
                                    aria-label='الخروج من القراءة الكاملة'
                                    onClick={() => setImmersive(false)}
                                >
                                    <Icon name='collapse' size={16} />
                                    إظهار الأدوات
                                </button>
                            )}

                            <div
                                className='qm-reader-stage'
                                ref={stageRef}
                                aria-label='كتاب المصحف؛ اسحب يمينًا أو يسارًا للتقليب'
                                onPointerDown={e => {
                                    if (e.button !== 0 || !(e.target instanceof Element)) {
                                        pointerStart.current = null;
                                        return;
                                    }
                                    if (e.target.closest('button:not(.wq-verse-region)')) {
                                        pointerStart.current = null;
                                        return;
                                    }
                                    pointerStart.current = {
                                        id: e.pointerId,
                                        x: e.clientX,
                                        y: e.clientY,
                                        startedOnVerse: Boolean(e.target.closest('.wq-verse-region')),
                                        startedInsideBook: Boolean(e.target.closest('.qm-book')),
                                        moved: false,
                                    };
                                }}
                                onPointerMove={e => {
                                    const start = pointerStart.current;
                                    if (!start || start.id !== e.pointerId) return;
                                    const dx = e.clientX - start.x;
                                    const dy = e.clientY - start.y;
                                    if (!start.moved && Math.hypot(dx, dy) > 12) {
                                        start.moved = true;
                                        suppressClickUntil.current = Date.now() + 450;
                                        try {
                                            e.currentTarget.setPointerCapture(e.pointerId);
                                        } catch {
                                            // Ignore if capture is unavailable.
                                        }
                                    }
                                    if (start.moved && bookElRef.current) {
                                        const offset = computeDragOffset(dx, dy);
                                        bookElRef.current.style.transition = 'none';
                                        bookElRef.current.style.transform = offset ? `translate3d(${offset}px, 0, 0)` : '';
                                    }
                                }}
                                onPointerUp={e => {
                                    const start = pointerStart.current;
                                    pointerStart.current = null;
                                    if (bookElRef.current) {
                                        bookElRef.current.style.transition = '';
                                        bookElRef.current.style.transform = '';
                                    }
                                    if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
                                        try {
                                            e.currentTarget.releasePointerCapture(e.pointerId);
                                        } catch {
                                            // Ignore.
                                        }
                                    }
                                    if (!start || start.id !== e.pointerId) return;
                                    const dx = e.clientX - start.x;
                                    const dy = e.clientY - start.y;
                                    const dir = classifyHorizontalSwipe(dx, dy);
                                    if (dir) {
                                        suppressClickUntil.current = Date.now() + 450;
                                        navigate(dir);
                                    } else if (!start.startedOnVerse && !start.moved && Math.hypot(dx, dy) < 10) {
                                        if (start.startedInsideBook) {
                                            setImmersive(v => !v);
                                        } else {
                                            const rect = e.currentTarget.getBoundingClientRect();
                                            const rel = (e.clientX - rect.left) / rect.width;
                                            if (rel < 0.25) navigate('next');
                                            else if (rel > 0.75) navigate('previous');
                                            else setImmersive(v => !v);
                                        }
                                    }
                                }}
                                onPointerCancel={e => {
                                    pointerStart.current = null;
                                    if (bookElRef.current) {
                                        bookElRef.current.style.transition = '';
                                        bookElRef.current.style.transform = '';
                                    }
                                    if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
                                        try {
                                            e.currentTarget.releasePointerCapture(e.pointerId);
                                        } catch {
                                            // Ignore.
                                        }
                                    }
                                }}
                                onClickCapture={e => {
                                    if (Date.now() < suppressClickUntil.current) {
                                        e.preventDefault();
                                        e.stopPropagation();
                                    }
                                }}
                            >
                                <button
                                    type='button'
                                    className='qm-page-flip-hint is-prev'
                                    disabled={previousPage < 1}
                                    aria-label='الصفحة السابقة'
                                    onClick={() => navigate('previous')}
                                >
                                    <Icon name='previous' size={20} />
                                </button>
                                <button
                                    type='button'
                                    className='qm-page-flip-hint is-next'
                                    disabled={nextPage > 604}
                                    aria-label='الصفحة التالية'
                                    onClick={() => navigate('next')}
                                >
                                    <Icon name='next' size={20} />
                                </button>

                                {pageError && (
                                    <div role='alert' className='qm-toast-error' style={{marginBottom: 8}}>
                                        <span>{pageError}</span>
                                        <button type='button' onClick={() => setPageRetry(n => n + 1)}>
                                            إعادة
                                        </button>
                                    </div>
                                )}

                                {/* Book shell wraps book + 4-layer stacked paper edge OUTSIDE .qm-book so mix-blend-mode stays pure */}
                                <div className='qm-book-shell'>
                                    <div
                                        ref={bookElRef}
                                        className={`qm-book ${layout.spread ? 'qm-spread' : 'qm-single'} ${turn ? `is-turning turn-${turn.direction}` : ''}`}
                                        style={{width: layout.width, height: layout.height}}
                                    >
                                        <div className='qm-book-pages'>
                                            {(turn
                                                ? layout.spread
                                                    ? [turn.direction === 'next' ? turn.from[0] : turn.to[0], turn.direction === 'next' ? turn.to[1] : turn.from[1]]
                                                    : turn.to
                                                : bookPages
                                            ).map(data => (
                                                <QuranPage
                                                    key={data.number}
                                                    data={data}
                                                    activeVerse={recitation.status === 'playing' ? recitation.key : undefined}
                                                    onPlay={recitation.play}
                                                />
                                            ))}
                                        </div>
                                        {turn && (
                                            <div
                                                className='wq-flip-leaf'
                                                aria-hidden='true'
                                                inert
                                                style={{'--wq-turn-duration': `${turn.duration}ms`} as React.CSSProperties}
                                                onAnimationEnd={e => {
                                                    if (e.target === e.currentTarget) finishTurn();
                                                }}
                                            >
                                                <div className='wq-leaf-front'>
                                                    <QuranPage
                                                        data={turn.direction === 'next' ? turn.from[turn.from.length - 1] : turn.from[0]}
                                                        decorative
                                                    />
                                                </div>
                                                <div className='wq-leaf-back'>
                                                    <QuranPage
                                                        data={turn.direction === 'next' ? turn.to[0] : turn.to[turn.to.length - 1]}
                                                        decorative
                                                    />
                                                </div>
                                            </div>
                                        )}
                                    </div>
                                    {!immersive && (
                                        <div className='qm-paper-stack' aria-hidden='true'>
                                            <i />
                                            <i />
                                            <i />
                                            <i />
                                        </div>
                                    )}
                                </div>
                            </div>

                            {/* Quick Page Scrubber beneath the Mushaf page */}
                            {!immersive && (
                                <div className='qm-scrubber-row' aria-label='شريط تمرير الصفحات'>
                                    <button
                                        type='button'
                                        className='qm-pg-chip'
                                        onClick={() => {
                                            setJumpValue(String(page));
                                            setJumpError('');
                                            setJumpSheet(true);
                                        }}
                                        aria-label='الانتقال إلى صفحة'
                                    >
                                        ص {ar(displayedScrubPage)}
                                    </button>
                                    <div className='qm-scrub-track'>
                                        <span className='qm-scrub-fill' style={{width: `${scrubPct}%`}} />
                                        <span className='qm-scrub-thumb' style={{insetInlineStart: `${scrubPct}%`}} />
                                        <input
                                            type='range'
                                            className='qm-scrub-range'
                                            aria-label='شريط تمرير سريع للصفحات'
                                            min={1}
                                            max={604}
                                            value={displayedScrubPage}
                                            onChange={e => handleScrubChange(Number(e.target.value))}
                                            onPointerUp={e => commitScrubPage(Number((e.target as HTMLInputElement).value))}
                                            onKeyUp={e => commitScrubPage(Number((e.target as HTMLInputElement).value))}
                                        />
                                    </div>
                                    <span className='qm-scrub-max'>{ar(604)}</span>
                                </div>
                            )}

                            {!immersive && (
                                <MobileAudioDock
                                    recitation={recitation}
                                    verses={visibleVerses}
                                    index={index!}
                                    bookmarked={bookmarked}
                                    onToggleBookmark={() => toggleBookmark(page)}
                                    onExpand={() => setPlayerExpanded(true)}
                                />
                            )}
                        </div>

                        {/* 2. Royal Index Screen */}
                        {activeNav === 'index' && (
                            <section className='qm-tab-screen' aria-label='فهرس المصحف'>
                                <div className='qm-sec-top'>
                                    <h2>فهرس المصحف</h2>
                                    <button type='button' className='qm-sec-back' onClick={() => setActiveNav('mushaf')}>
                                        <Icon name='book' size={15} />
                                        <span>المصحف</span>
                                    </button>
                                </div>

                                <div className='qm-idx-cover'>
                                    <div className='qm-idx-shamsa' aria-hidden='true'>
                                        <Shamsa16 size={156} color='#E4C578' opacity={0.24} />
                                    </div>
                                    <div className='qm-idx-cov-in'>
                                        <div className='qm-idx-cov-lbl'>
                                            ختمتي
                                            <span className='qm-sep-dot' aria-hidden='true' />
                                            <LtrNum>{ar(khatmahPct)}٪</LtrNum> منجز
                                        </div>
                                        <div className='qm-idx-cov-row'>
                                            <h3>سورة {sura?.name}</h3>
                                            <button type='button' className='qm-idx-cov-btn' onClick={() => setActiveNav('mushaf')}>
                                                استكمل التلاوة
                                            </button>
                                        </div>
                                        <div className='qm-idx-cov-meta'>
                                            الجزء {ar(currentJuzNum)}
                                            <span className='qm-sep-dot' aria-hidden='true' />
                                            الحزب {ar(currentHizb)}
                                            <span className='qm-sep-dot' aria-hidden='true' />
                                            ص {ar(page)} من {ar(604)}
                                        </div>
                                        <div className='qm-idx-pbar' aria-hidden='true'>
                                            <i style={{width: `${khatmahPct}%`}} />
                                        </div>
                                        <div className='qm-idx-cov-foot'>
                                            <span>بقيت {ar(remainingPages)} صفحة</span>
                                            <span>
                                                أيام الورد: {ar(completedWirdCount)} من {ar(7)}
                                            </span>
                                        </div>
                                    </div>
                                </div>

                                {recentSuras.length > 0 && (
                                    <div className='qm-recent-row' aria-label='آخر السور زيارة'>
                                        {recentSuras.map(rs => (
                                            <button
                                                type='button'
                                                key={rs.number}
                                                className='qm-recent-card'
                                                onClick={() => go(rs.page)}
                                            >
                                                <b>{rs.name}</b>
                                                <span>ص {ar(rs.page)}</span>
                                            </button>
                                        ))}
                                    </div>
                                )}

                                <div className='qm-idx-tabs' role='tablist' aria-label='أقسام الفهرس'>
                                    {(
                                        [
                                            ['suras', 'السور'],
                                            ['juz', 'الأجزاء'],
                                            ['hizb', 'الأحزاب'],
                                            ['sajdah', 'السجدات'],
                                        ] as const
                                    ).map(([id, label]) => (
                                        <button
                                            type='button'
                                            role='tab'
                                            key={id}
                                            aria-selected={indexSubTab === id}
                                            className={`qm-idx-tab ${indexSubTab === id ? 'is-on' : ''}`}
                                            onClick={() => setIndexSubTab(id)}
                                        >
                                            {label}
                                        </button>
                                    ))}
                                </div>

                                {indexSubTab === 'suras' && (
                                    <div className='qm-search-box qm-index-search'>
                                        <Icon name='search' size={15} />
                                        <input
                                            type='search'
                                            value={filter}
                                            onChange={e => setFilter(e.target.value)}
                                            placeholder='ابحث باسم السورة…'
                                            aria-label='ابحث عن سورة'
                                        />
                                        {filter && (
                                            <button
                                                type='button'
                                                className='qm-search-clear'
                                                aria-label='مسح تصفية السور'
                                                onClick={() => setFilter('')}
                                            >
                                                <Icon name='close' size={14} />
                                            </button>
                                        )}
                                    </div>
                                )}

                                <div className='qm-scroll-list'>
                                    {indexSubTab === 'suras' && (
                                        <>
                                            {filteredSuras.map(s => {
                                                const isCur = s.number === current?.sura;
                                                const isMakki = MAKKI_SURAS.has(s.number);
                                                const lenPct = Math.max(6, Math.round((s.count / 286) * 100));
                                                return (
                                                    <div key={s.number} className={`qm-sura-row ${isCur ? 'is-cur' : ''}`}>
                                                        <button
                                                            type='button'
                                                            className='qm-sura-open'
                                                            onClick={() => go(s.page)}
                                                        >
                                                            <SurahSeal12
                                                                label={ar(s.number)}
                                                                stroke={isCur ? '#0C3628' : '#9A7226'}
                                                                text={isCur ? '#0C3628' : '#5E4314'}
                                                                fill={isCur ? 'rgba(12,54,40,0.09)' : 'rgba(154,114,38,0.08)'}
                                                            />
                                                            <span className='qm-sura-info'>
                                                                <strong>سورة {s.name}</strong>
                                                                <span className='qm-sura-meta'>
                                                                    <span className='qm-sura-type'>
                                                                        {isMakki ? <KaabaIcon /> : <MadinahIcon />}
                                                                        {isMakki ? 'مكية' : 'مدنية'}
                                                                    </span>
                                                                    <span>
                                                                        <span className='qm-sep-dot' aria-hidden='true' />
                                                                        {ar(s.count)} آية
                                                                    </span>
                                                                    <span className='qm-sura-len' aria-hidden='true'>
                                                                        <i style={{width: `${lenPct}%`}} />
                                                                    </span>
                                                                </span>
                                                            </span>
                                                            <span className='qm-page-label'>ص {ar(s.page)}</span>
                                                        </button>
                                                        <button
                                                            type='button'
                                                            className='qm-miniplay'
                                                            aria-label={`تشغيل سورة ${s.name}`}
                                                            onClick={() => playAndOpen({sura: s.number, aya: 1, page: s.page})}
                                                        >
                                                            <Icon name='play' size={11} />
                                                        </button>
                                                    </div>
                                                );
                                            })}
                                            {filteredSuras.length === 0 && (
                                                <div className='qm-empty-state'>
                                                    <Icon name='search' size={28} />
                                                    <strong>لا توجد سورة مطابقة</strong>
                                                    <span>جرّب البحث باسم آخر</span>
                                                </div>
                                            )}
                                        </>
                                    )}

                                    {indexSubTab === 'juz' &&
                                        index?.juz.map(j => {
                                            const isCur = j.number === currentJuzNum;
                                            const startSura = index.suras.find(s => s.number === index.pages[j.page! - 1]?.sura);
                                            return (
                                                <div key={j.number} className={`qm-sura-row ${isCur ? 'is-cur' : ''}`}>
                                                    <button type='button' className='qm-sura-open' onClick={() => go(j.page!)}>
                                                        <SurahSeal12
                                                            label={ar(j.number)}
                                                            stroke={isCur ? '#0C3628' : '#9A7226'}
                                                            text={isCur ? '#0C3628' : '#5E4314'}
                                                            fill={isCur ? 'rgba(12,54,40,0.09)' : 'rgba(154,114,38,0.08)'}
                                                        />
                                                        <span className='qm-sura-info'>
                                                            <strong>الجزء {ar(j.number)}</strong>
                                                            <span className='qm-sura-meta'>
                                                                <span>يبدأ من سورة {startSura?.name}</span>
                                                            </span>
                                                        </span>
                                                        <span className='qm-page-label'>ص {ar(j.page!)}</span>
                                                    </button>
                                                </div>
                                            );
                                        })}

                                    {indexSubTab === 'hizb' &&
                                        HIZB_START_PAGES.map((hPage, idx) => {
                                            const hNum = idx + 1;
                                            const isCur = hNum === currentHizb;
                                            const startSura = index?.suras.find(s => s.number === index.pages[hPage - 1]?.sura);
                                            const juzOfHizb = Math.ceil(hNum / 2);
                                            return (
                                                <div key={hNum} className={`qm-sura-row ${isCur ? 'is-cur' : ''}`}>
                                                    <button type='button' className='qm-sura-open' onClick={() => go(hPage)}>
                                                        <SurahSeal12
                                                            label={ar(hNum)}
                                                            stroke={isCur ? '#0C3628' : '#9A7226'}
                                                            text={isCur ? '#0C3628' : '#5E4314'}
                                                            fill={isCur ? 'rgba(12,54,40,0.09)' : 'rgba(154,114,38,0.08)'}
                                                        />
                                                        <span className='qm-sura-info'>
                                                            <strong>الحزب {ar(hNum)}</strong>
                                                            <span className='qm-sura-meta'>
                                                                <span>
                                                                    الجزء {ar(juzOfHizb)}
                                                                    <span className='qm-sep-dot' aria-hidden='true' />
                                                                    سورة {startSura?.name}
                                                                </span>
                                                            </span>
                                                        </span>
                                                        <span className='qm-page-label'>ص {ar(hPage)}</span>
                                                    </button>
                                                </div>
                                            );
                                        })}

                                    {indexSubTab === 'sajdah' &&
                                        SAJDAH_VERSES.map((sv, idx) => (
                                            <div key={`${sv.sura}:${sv.aya}`} className={`qm-sura-row ${sv.page === page ? 'is-cur' : ''}`}>
                                                <button type='button' className='qm-sura-open' onClick={() => go(sv.page)}>
                                                    <SurahSeal12
                                                        label={ar(idx + 1)}
                                                        stroke={sv.page === page ? '#0C3628' : '#9A7226'}
                                                        text={sv.page === page ? '#0C3628' : '#5E4314'}
                                                        fill={sv.page === page ? 'rgba(12,54,40,0.09)' : 'rgba(154,114,38,0.08)'}
                                                    />
                                                    <span className='qm-sura-info'>
                                                        <strong>سورة {sv.name}</strong>
                                                        <span className='qm-sura-meta'>
                                                            <span>
                                                                سجدة التلاوة
                                                                <span className='qm-sep-dot' aria-hidden='true' />
                                                                الآية {ar(sv.aya)}
                                                            </span>
                                                        </span>
                                                    </span>
                                                    <span className='qm-page-label'>ص {ar(sv.page)}</span>
                                                </button>
                                                <button
                                                    type='button'
                                                    className='qm-miniplay'
                                                    aria-label={`تشغيل سجدة سورة ${sv.name}`}
                                                    onClick={() => playAndOpen({sura: sv.sura, aya: sv.aya, page: sv.page})}
                                                >
                                                    <Icon name='play' size={11} />
                                                </button>
                                            </div>
                                        ))}
                                </div>
                            </section>
                        )}

                        {/* 3. Live Quran Search Screen */}
                        {activeNav === 'search' && (
                            <section className='qm-tab-screen' aria-label='البحث القرآني'>
                                <div className='qm-sec-top'>
                                    <h2>البحث القرآني</h2>
                                    <button type='button' className='qm-sec-back' onClick={() => setActiveNav('mushaf')}>
                                        <Icon name='book' size={15} />
                                        <span>المصحف</span>
                                    </button>
                                </div>

                                <form
                                    className='qm-search-form'
                                    noValidate
                                    onSubmit={e => {
                                        e.preventDefault();
                                        void runSearch(query);
                                    }}
                                >
                                    <div className='qm-search-box qm-search-gold'>
                                        <Icon name='search' size={17} />
                                        <input
                                            type='search'
                                            maxLength={120}
                                            value={query}
                                            onChange={e => {
                                                setQuery(e.target.value);
                                                setSearchError('');
                                            }}
                                            placeholder='كلمة أو جزء من آية…'
                                            aria-label='ابحث في الآيات'
                                        />
                                        {query && (
                                            <button
                                                type='button'
                                                className='qm-search-clear'
                                                aria-label='مسح البحث'
                                                onClick={() => {
                                                    searchController.current?.abort();
                                                    setQuery('');
                                                    setResults(undefined);
                                                    setSearchError('');
                                                }}
                                            >
                                                <Icon name='close' size={14} />
                                            </button>
                                        )}
                                    </div>
                                    <button type='submit' className='qm-search-submit' disabled={searching}>
                                        {searching ? '…' : 'بحث'}
                                    </button>
                                </form>

                                <div className='qm-chips-row' aria-label='اقتراحات سريعة'>
                                    {SEARCH_SUGGESTIONS.map(word => (
                                        <button
                                            type='button'
                                            key={word}
                                            className='qm-chip'
                                            onClick={() => {
                                                setQuery(word);
                                                void runSearch(word);
                                            }}
                                        >
                                            {word}
                                        </button>
                                    ))}
                                </div>

                                <div className='qm-scroll-list'>
                                    {searchError && (
                                        <p className='qm-toast-error' role='alert'>
                                            {searchError}
                                        </p>
                                    )}
                                    {searching ? (
                                        <div className='qm-empty-state'>
                                            <strong>جارٍ البحث في الآيات…</strong>
                                        </div>
                                    ) : results ? (
                                        <>
                                            <p className='qm-search-count'>
                                                عُثر على <b>{ar(results.total)} آية</b> لـ «{results.query}»
                                                {results.total > 80 ? ' (عرض أول ٨٠)' : ''}
                                            </p>
                                            {results.total === 0 ? (
                                                <div className='qm-empty-state'>
                                                    <Icon name='search' size={32} />
                                                    <strong>لا توجد نتائج مطابقة</strong>
                                                    <span>جرّب كلمة أخرى أو جزءًا أقصر من الآية</span>
                                                </div>
                                            ) : (
                                                results.results.map(v => (
                                                    <article key={`${v.sura}:${v.aya}`} className='qm-result-card'>
                                                        <div className='qm-result-head'>
                                                            <b>سورة {index?.suras[v.sura - 1].name}</b>
                                                            <span>
                                                                الآية {ar(v.aya)}
                                                                <span className='qm-sep-dot' aria-hidden='true' />
                                                                ص {ar(v.page)}
                                                            </span>
                                                        </div>
                                                        <div className='qm-result-verse'>
                                                            {highlightArabicMatch(v.text, results.query)}
                                                        </div>
                                                        <div className='qm-result-acts'>
                                                            <button type='button' className='qm-res-btn is-pri' onClick={() => go(v.page)}>
                                                                <Icon name='book' size={13} />
                                                                <span>فتح الصفحة</span>
                                                            </button>
                                                            <button
                                                                type='button'
                                                                className='qm-res-btn is-sec'
                                                                onClick={() => playAndOpen({sura: v.sura, aya: v.aya, page: v.page})}
                                                            >
                                                                <Icon name='play' size={10} />
                                                                <span>استماع</span>
                                                            </button>
                                                        </div>
                                                    </article>
                                                ))
                                            )}
                                        </>
                                    ) : (
                                        <div className='qm-empty-state'>
                                            <Icon name='search' size={34} />
                                            <strong>ابحث عن أي آية</strong>
                                            <span>اكتب ما تتذكره من الآية أو اختر من الاقتراحات أعلاه</span>
                                        </div>
                                    )}
                                </div>
                            </section>
                        )}

                        {/* 4. Khatmah & Bookmarks Screen */}
                        {activeNav === 'bookmarks' && (
                            <section className='qm-tab-screen' aria-label='الختمة والعلامات'>
                                <div className='qm-sec-top'>
                                    <h2>الختمة والعلامات</h2>
                                    <button type='button' className='qm-sec-back' onClick={() => setActiveNav('mushaf')}>
                                        <Icon name='book' size={15} />
                                        <span>المصحف</span>
                                    </button>
                                </div>

                                <div className='qm-scroll-list qm-khatmah-scroll'>
                                    <div className='qm-khatmah-hero'>
                                        <div className='qm-khatmah-ring'>
                                            <svg width='88' height='88' viewBox='0 0 88 88' aria-hidden='true' focusable='false'>
                                                <circle cx='44' cy='44' r='38' fill='none' stroke='rgba(255,255,255,0.16)' strokeWidth='5.5' />
                                                <circle cx='44' cy='44' r='31.5' fill='none' stroke='rgba(232,201,126,0.24)' strokeWidth='1' strokeDasharray='2.5 3' />
                                                <circle
                                                    cx='44'
                                                    cy='44'
                                                    r='38'
                                                    fill='none'
                                                    stroke='#EDD28C'
                                                    strokeWidth='5.5'
                                                    strokeDasharray={ringCircumference.toFixed(1)}
                                                    strokeDashoffset={ringOffset.toFixed(1)}
                                                    strokeLinecap='round'
                                                    transform='rotate(-90 44 44)'
                                                />
                                            </svg>
                                            <div className='qm-ring-pct'>
                                                <b><LtrNum>{ar(khatmahPct)}٪</LtrNum></b>
                                                <span><LtrNum>{ar(page)} / {ar(604)}</LtrNum></span>
                                            </div>
                                        </div>

                                        <div className='qm-khatmah-hinfo'>
                                            <small>
                                                {completedWirdCount > 0
                                                    ? `أنجزت ${ar(completedWirdCount)} أيام هذا الأسبوع`
                                                    : 'تابع وردك الأسبوعي'}
                                            </small>
                                            <h3>سورة {sura?.name}</h3>
                                            <p>
                                                الجزء {ar(currentJuzNum)}
                                                <span className='qm-sep-dot' aria-hidden='true' />
                                                الحزب {ar(currentHizb)}
                                            </p>
                                            <div className='qm-wird-days' role='group' aria-label='متابع الورد الأسبوعي'>
                                                {WIRD_DAY_LABELS.map((lbl, idx) => {
                                                    const done = wirdDays[idx];
                                                    const isToday = idx === todayIdx;
                                                    return (
                                                        <button
                                                            type='button'
                                                            key={lbl}
                                                            className={`qm-wird-day ${done ? 'is-done' : ''} ${isToday ? 'is-today' : ''}`}
                                                            aria-pressed={done}
                                                            aria-label={`ورد يوم ${lbl}${done ? ' مكتمل' : ''}`}
                                                            onClick={() => toggleWirdDay(idx)}
                                                        >
                                                            {done ? <Icon name='check' size={11} /> : lbl}
                                                        </button>
                                                    );
                                                })}
                                            </div>
                                        </div>
                                    </div>

                                    {/* Interactive 30-Juz Grid */}
                                    <div className='qm-juz-box'>
                                        <div className='qm-juz-head'>
                                            <b>خريطة الأجزاء الثلاثين</b>
                                            <span>
                                                الجزء {ar(currentJuzNum)}
                                                <span className='qm-sep-dot' aria-hidden='true' />
                                                بقيت {ar(remainingJuz)}
                                            </span>
                                        </div>
                                        <div className='qm-juz-grid' role='group' aria-label='الانتقال إلى جزء'>
                                            {index?.juz.map(j => {
                                                const stateClass =
                                                    j.number < currentJuzNum
                                                        ? 'is-done'
                                                        : j.number === currentJuzNum
                                                          ? 'is-now'
                                                          : '';
                                                return (
                                                    <button
                                                        type='button'
                                                        key={j.number}
                                                        className={`qm-juz-cell ${stateClass}`}
                                                        aria-label={`الجزء ${ar(j.number)}، صفحة ${ar(j.page || 1)}`}
                                                        onClick={() => go(j.page!)}
                                                    >
                                                        {ar(j.number)}
                                                    </button>
                                                );
                                            })}
                                        </div>
                                    </div>

                                    <p className='qm-section-label'>المواضع المحفوظة ({ar(bookmarks.length)})</p>
                                    {bookmarks.length === 0 ? (
                                        <div className='qm-empty-state'>
                                            <Icon name='bookmark' size={32} />
                                            <strong>لا توجد علامات محفوظة</strong>
                                            <span>اضغط على أيقونة العلامة في مشغّل التلاوة لحفظ موضعك</span>
                                        </div>
                                    ) : (
                                        [...bookmarks]
                                            .sort((a, b) => a - b)
                                            .map(n => {
                                                const bmSura = index?.suras.find(s => s.number === index.pages[n - 1]?.sura);
                                                const bmJuz = index?.juz.filter(j => (j.page || 0) <= n).at(-1);
                                                const bmHizb = hizbForPage(n);
                                                const snippet = bookmarkSnippets[n] || pageCache.current.get(n)?.verses?.[0]?.text;
                                                return (
                                                    <article key={n} className='qm-bookmark-card'>
                                                        <div className='qm-bm-top'>
                                                            <button type='button' className='qm-bm-name' onClick={() => go(n)}>
                                                                <Icon name='bookmark-filled' size={15} />
                                                                <span>سورة {bmSura?.name}</span>
                                                            </button>
                                                            <div className='qm-bm-right'>
                                                                <span className='qm-bm-tag'>ص {ar(n)}</span>
                                                                <button
                                                                    type='button'
                                                                    className='qm-bm-del'
                                                                    aria-label={`إزالة علامة صفحة ${ar(n)}`}
                                                                    onClick={() => void save('bookmark', n)}
                                                                >
                                                                    <Icon name='trash' size={15} />
                                                                </button>
                                                            </div>
                                                        </div>
                                                        <button type='button' className='qm-bm-body' onClick={() => go(n)}>
                                                            {snippet && <div className='qm-bm-verse'>{snippet}</div>}
                                                            <div className='qm-bm-meta'>
                                                                الجزء {ar(bmJuz?.number || 1)}
                                                                <span className='qm-sep-dot' aria-hidden='true' />
                                                                الحزب {ar(bmHizb)}
                                                                <span className='qm-sep-dot' aria-hidden='true' />
                                                                الصفحة {ar(n)}
                                                            </div>
                                                        </button>
                                                    </article>
                                                );
                                            })
                                    )}
                                </div>
                            </section>
                        )}
                    </main>

                    {/* Quiet 50px Bottom Navigation Bar */}
                    {!(immersive && activeNav === 'mushaf') && (
                        <nav className='qm-bottom-nav' aria-label='التنقل الرئيسي'>
                            {(
                                [
                                    ['mushaf', 'المصحف', 'book'],
                                    ['index', 'الفهرس', 'list'],
                                    ['search', 'البحث', 'search'],
                                    ['bookmarks', 'الختمة', 'bookmark'],
                                ] as const
                            ).map(([id, label, icon]) => (
                                <button
                                    type='button'
                                    key={id}
                                    className={`qm-nav-item ${activeNav === id ? 'is-active' : ''}`}
                                    aria-current={activeNav === id ? 'page' : undefined}
                                    onClick={() => setActiveNav(id)}
                                >
                                    <Icon name={icon} size={18} />
                                    <span>{label}</span>
                                </button>
                            ))}
                        </nav>
                    )}

                    {/* Expanded Recitation Sheet */}
                    {playerExpanded && index && (
                        <ExpandedRecitationSheet
                            recitation={recitation}
                            index={index}
                            fallbackVerse={visibleVerses[0]}
                            activeVerseText={activeVerseText}
                            onClose={() => setPlayerExpanded(false)}
                        />
                    )}

                    {/* Quick Jump Bottom Sheet */}
                    {jumpSheet && (
                        <div
                            className='qm-sheet-backdrop'
                            role='dialog'
                            aria-modal='true'
                            aria-label='الانتقال السريع إلى صفحة'
                            onClick={e => {
                                if (e.target === e.currentTarget) setJumpSheet(false);
                            }}
                        >
                            <div className='qm-sheet'>
                                <div className='qm-sheet-handle' aria-hidden='true' />
                                <h3>الانتقال السريع</h3>
                                <p className='qm-sheet-sub'>
                                    سورة {previewSura?.name}
                                    <span className='qm-sep-dot' aria-hidden='true' />
                                    الجزء {ar(previewJuz?.number || 1)}
                                    <span className='qm-sep-dot' aria-hidden='true' />
                                    صفحة {ar(previewPageNum)} من {ar(604)}
                                </p>
                                <input
                                    type='range'
                                    className='qm-sheet-range'
                                    aria-label='شريط اختيار الصفحة'
                                    min={1}
                                    max={604}
                                    value={previewPageNum}
                                    onChange={e => {
                                        setJumpValue(e.target.value);
                                        setJumpError('');
                                    }}
                                />
                                <form
                                    className='qm-sheet-form'
                                    onSubmit={e => {
                                        e.preventDefault();
                                        const n = Number(jumpValue.replace(/[٠-٩]/g, c => String('٠١٢٣٤٥٦٧٨٩'.indexOf(c))));
                                        if (!Number.isInteger(n) || n < 1 || n > 604) {
                                            setJumpError('أدخل رقمًا من ١ إلى ٦٠٤');
                                            return;
                                        }
                                        go(n);
                                    }}
                                >
                                    <input
                                        type='text'
                                        inputMode='numeric'
                                        maxLength={3}
                                        aria-label='رقم الصفحة'
                                        value={jumpValue}
                                        onChange={e => {
                                            setJumpValue(e.target.value);
                                            setJumpError('');
                                        }}
                                    />
                                    <button type='submit'>انتقال</button>
                                </form>
                                {jumpError && (
                                    <p className='qm-toast-error' role='alert' style={{marginInline: 0, marginTop: 10}}>
                                        {jumpError}
                                    </p>
                                )}
                            </div>
                        </div>
                    )}
                </>
            )}
        </section>
    );
}
