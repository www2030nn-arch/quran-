import {useCallback, useEffect, useRef, useState} from 'react';
import type {PointerEvent} from 'react';

// Hit-test the stationary spread, never the projected/animated paper bounds.
export function useBookHover(disabled: boolean, resetKey: string) {
    const [leaf, setLeaf] = useState<number | null>(null);
    const target = useRef<number | null>(null);
    const timer = useRef<number | undefined>(undefined);
    const clear = useCallback(() => {
        window.clearTimeout(timer.current); target.current = null; setLeaf(null);
    }, []);
    useEffect(() => {clear(); return () => window.clearTimeout(timer.current);}, [disabled, resetKey, clear]);
    const move = (event: PointerEvent<HTMLDivElement>) => {
        if (disabled || event.pointerType !== 'mouse' || event.buttons || !window.matchMedia('(hover:hover) and (pointer:fine) and (prefers-reduced-motion:no-preference)').matches) {clear(); return;}
        const spread = event.currentTarget, bounds = spread.getBoundingClientRect();
        const x = event.clientX - bounds.left, y = event.clientY - bounds.top;
        const pages = Array.from(spread.children) as HTMLElement[];
        const index = pages.findIndex(page => x >= page.offsetLeft && x < page.offsetLeft + page.offsetWidth);
        const page = pages[index], verses = page?.querySelector<HTMLElement>('.wq-facsimile');
        if (!page || !verses || y < 0 || y > bounds.height) {clear(); return;}
        const localX = x - page.offsetLeft, localY = y - page.offsetTop;
        if (localX >= verses.offsetLeft && localX <= verses.offsetLeft + verses.offsetWidth && localY >= verses.offsetTop && localY <= verses.offsetTop + verses.offsetHeight) {clear(); return;}
        if (target.current === index) return;
        window.clearTimeout(timer.current); target.current = index; setLeaf(null);
        // A fast pass across the book does not start competing lift animations.
        timer.current = window.setTimeout(() => setLeaf(index), 90);
    };
    return {leaf, move, clear};
}
