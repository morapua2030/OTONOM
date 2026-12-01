'use client';
import { usePathname } from 'next/navigation';
import { useCallback, useEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react';

export const MOBILE_MENU_ID = 'mobile-menu';

/**
 * Locks the page behind the open menu, also on iOS Safari (where `overflow: hidden` on the body does not stop the
 * scroll): the body is pinned with `position: fixed` at the saved offset, and the offset is restored on close.
 * Returns the function that unlocks; `restore` false skips the scroll-back (the route changed under the menu).
 */
export function lockPageScroll(): (restore: boolean) => void {
  const body = document.body;
  const root = document.documentElement;
  const y = window.scrollY;
  const saved = { position: body.style.position, top: body.style.top, left: body.style.left, right: body.style.right, width: body.style.width };
  body.style.position = 'fixed';
  body.style.top = `-${y}px`;
  body.style.left = '0';
  body.style.right = '0';
  body.style.width = '100%';
  root.dataset.menuOpen = 'true';
  return (restore) => {
    Object.assign(body.style, saved);
    delete root.dataset.menuOpen;
    // `instant`: the site sets `scroll-behavior: smooth` on <html>, which would animate the jump back
    if (restore) window.scrollTo({ top: y, left: 0, behavior: 'instant' });
  };
}

/**
 * R9 (A1, owner 2026-12-01): the mobile menu. A native <details> (it still opens and closes without JavaScript);
 * once hydrated, the open state is React's: the button says «افتح القائمة» / «اقفل القائمة» with `aria-expanded`,
 * the page behind does not scroll, and the menu closes on an outside tap, Escape, a link tap and a route change.
 * While it is open, <html data-menu-open> hides the home page's sticky bar (v2.css, R9 nav block).
 */
export function MobileMenu({ className, openLabel, closeLabel, navLabel, children }: { className?: string; openLabel: string; closeLabel: string; navLabel: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const details = useRef<HTMLDetailsElement>(null);
  const restoreScroll = useRef(true);
  const pathname = usePathname();
  const lastPath = useRef(pathname);

  const close = useCallback((focusButton = false) => {
    setOpen(false);
    // preventScroll: the page is still pinned here, and the site's smooth scrolling would otherwise animate a
    // scroll-into-view that lands after the unlock and moves the page away from its saved offset
    if (focusButton) details.current?.querySelector<HTMLElement>(':scope > summary')?.focus({ preventScroll: true });
  }, []);

  // Route change (a link, back/forward): close without scrolling the new page back to the old offset.
  useEffect(() => {
    if (lastPath.current === pathname) return;
    lastPath.current = pathname;
    restoreScroll.current = false;
    close();
  }, [pathname, close]);

  useEffect(() => {
    if (!open) return;
    restoreScroll.current = true;
    const unlock = lockPageScroll();
    const el = details.current;
    // The panel fills the screen under the header (the header may sit below an announcement bar).
    const fit = () => {
      // turned or resized to the desktop header (v2.css: 1000px), where the menu is hidden: unlock the page
      if (window.matchMedia('(min-width: 1000px)').matches) { close(); return; }
      const header = el?.closest('header');
      if (!el || !header) return;
      const bottom = Math.max(0, header.getBoundingClientRect().bottom);
      el.style.setProperty('--menu-height', `${Math.max(0, window.innerHeight - bottom)}px`);
    };
    fit();
    const outside = (event: PointerEvent) => {
      if (el && event.target instanceof Node && !el.contains(event.target)) close();
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      close(true);
    };
    window.addEventListener('resize', fit);
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('keydown', escape);
    return () => {
      window.removeEventListener('resize', fit);
      document.removeEventListener('pointerdown', outside, true);
      document.removeEventListener('keydown', escape);
      unlock(restoreScroll.current);
    };
  }, [open, close]);

  const toggle = (event: MouseEvent<HTMLElement>) => {
    event.preventDefault();
    setOpen((value) => !value);
  };
  // A tap on any link in the menu closes it (the page is unlocked before the navigation scrolls the new page).
  const linkTap = (event: MouseEvent<HTMLElement>) => {
    if (event.target instanceof Element && event.target.closest('a')) close();
  };

  return (
    <details ref={details} className={className} open={open} onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary aria-label={open ? closeLabel : openLabel} aria-expanded={open} aria-controls={MOBILE_MENU_ID} onClick={toggle} data-testid="menu-toggle">
        <span className="hamburger" aria-hidden="true"><span /><span /><span /></span>
      </summary>
      <nav id={MOBILE_MENU_ID} className="nav nav-mobile" aria-label={navLabel} onClick={linkTap} data-testid="mobile-menu">
        {children}
      </nav>
    </details>
  );
}
