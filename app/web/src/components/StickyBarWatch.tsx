'use client';
import { usePathname } from 'next/navigation';
import { useEffect } from 'react';

/** The page's hero (home: `.home-hero` in home-mix.tsx). */
export const STICKY_HERO_SELECTOR = '.home-hero';

/**
 * R9 (B1/H, owner 2026-12-01): the home page's sticky «جرّب بيتك الذكي» bar repeats the hero's primary button, so it
 * shows only once the visitor has scrolled past the hero. Renders nothing; sets <html data-sticky-bar="show|wait">
 * from an IntersectionObserver on the hero, and v2.css (R9 nav block) hides the bar unless it says "show".
 * Without the observer (or without a hero) the bar is simply shown.
 */
export function StickyBarWatch() {
  const pathname = usePathname();
  useEffect(() => {
    const root = document.documentElement;
    const hero = document.querySelector(STICKY_HERO_SELECTOR);
    if (!hero || typeof IntersectionObserver === 'undefined') {
      root.dataset.stickyBar = 'show';
      return;
    }
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry) return;
      // past the hero = the whole hero is above the top of the screen
      root.dataset.stickyBar = !entry.isIntersecting && entry.boundingClientRect.bottom <= 0 ? 'show' : 'wait';
    });
    observer.observe(hero);
    return () => {
      observer.disconnect();
      delete root.dataset.stickyBar;
    };
  }, [pathname]);
  return null;
}
