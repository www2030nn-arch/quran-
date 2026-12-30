import React from 'react';
import regions from '../data/verse-regions.json';
type Verse = {sura:number; aya:number; page:number; text:string};
type Region = {rects:number[][]; seal:number[]};
const pages = regions as Record<string, Record<string,Region>>;
export function VerseRegions({page, verses, activeVerse, onPlay}: {page:number; verses:Verse[]; activeVerse?:string; onPlay?:(v:Verse)=>void}) {
    if (!onPlay) return null;
    return <>{verses.map(v => {
        const key = `${v.sura}:${v.aya}`, region = pages[String(page)]?.[key];
        return region?.rects.map(([left, top, width, height], i) => <button key={`${key}:${i}`} type='button' className={`wq-verse-region ${activeVerse === key ? 'is-playing' : ''}`} data-verse-region={key} tabIndex={i===0 ? 0 : -1} aria-label={`استماع إلى الآية ${v.aya}: ${v.text}`} aria-current={activeVerse === key ? 'true' : undefined} style={{left:`${left}%`,top:`${top}%`,width:`${width}%`,height:`${height}%`}} onClick={() => onPlay(v)}/>);
    })}</>;
}
