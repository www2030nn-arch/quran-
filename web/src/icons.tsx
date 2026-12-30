import React from 'react';
import {
    IconBook2,
    IconBookmark,
    IconBookmarkFilled,
    IconCheck,
    IconChevronDown,
    IconChevronLeft,
    IconChevronRight,
    IconChevronUp,
    IconClock,
    IconList,
    IconMaximize,
    IconMinimize,
    IconPlayerPauseFilled,
    IconPlayerPlayFilled,
    IconPlayerSkipBackFilled,
    IconPlayerSkipForwardFilled,
    IconRepeat,
    IconRotate2,
    IconRotateClockwise2,
    IconSearch,
    IconTrash,
    IconX,
} from '@tabler/icons-react';

export function Icon({name, size = 20}: {name: string; size?: number}) {
    const props = {size, stroke: 1.75, 'aria-hidden': true as const, focusable: false};
    if (name === 'book') return <IconBook2 {...props} />;
    if (name === 'list') return <IconList {...props} />;
    if (name === 'search') return <IconSearch {...props} />;
    if (name === 'bookmark') return <IconBookmark {...props} />;
    if (name === 'bookmark-filled') return <IconBookmarkFilled size={size} aria-hidden focusable={false} />;
    if (name === 'close') return <IconX {...props} />;
    if (name === 'previous') return <IconChevronRight {...props} />;
    if (name === 'next') return <IconChevronLeft {...props} />;
    if (name === 'chevron-up') return <IconChevronUp {...props} />;
    if (name === 'chevron-down') return <IconChevronDown {...props} />;
    if (name === 'expand') return <IconMaximize {...props} />;
    if (name === 'collapse') return <IconMinimize {...props} />;
    if (name === 'timer') return <IconClock {...props} />;
    if (name === 'trash') return <IconTrash {...props} />;
    if (name === 'repeat') return <IconRepeat {...props} />;
    if (name === 'rewind-10') return <IconRotate2 {...props} />;
    if (name === 'forward-10') return <IconRotateClockwise2 {...props} />;
    if (name === 'check') return <IconCheck {...props} />;
    if (name === 'play') return <IconPlayerPlayFilled size={size} aria-hidden focusable={false} />;
    if (name === 'pause') return <IconPlayerPauseFilled size={size} aria-hidden focusable={false} />;
    if (name === 'skip-prev') return <IconPlayerSkipBackFilled size={size} aria-hidden focusable={false} />;
    if (name === 'skip-next') return <IconPlayerSkipForwardFilled size={size} aria-hidden focusable={false} />;
    return null;
}
