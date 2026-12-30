/** Pure helpers for RTL Mushaf horizontal swipe classification and subtle drag feedback. */

export function classifyHorizontalSwipe(dx: number, dy: number): 'next' | 'previous' | null {
    if (Math.abs(dx) < 32) return null;
    if (Math.abs(dx) <= Math.abs(dy) * 1.1) return null;
    // Natural Arabic RTL Mushaf reading order: drag right -> next page, drag left -> previous page.
    return dx > 0 ? 'next' : 'previous';
}

export function computeDragOffset(dx: number, dy: number): number {
    if (Math.abs(dx) <= 10 || Math.abs(dx) <= Math.abs(dy)) return 0;
    return Math.max(-28, Math.min(28, dx * 0.25));
}
