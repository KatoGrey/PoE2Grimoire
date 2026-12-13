// CSS and page scripts injected into Maxroll Path of Exile 2 pages inside the Guide / Maxroll panes.

/** Wraeclast basalt scrollbars & Exalted gold text selection. */
export const BASE_CSS = `
  html { scrollbar-color: #5e4c32 #070709; scroll-padding-top: 14px; }
  ::-webkit-scrollbar { width: 11px; height: 11px; background: #070709; }
  ::-webkit-scrollbar-thumb { background: #3a3022; border: 2px solid #070709; }
  ::-webkit-scrollbar-thumb:hover { background: #5e4c32; }
  ::selection { background: rgba(199, 165, 104, .45); color: #fff; }
`

/** Guide pane compact mode: hides Maxroll's site header/footer chrome since PoE2Grimoire provides its own bar. */
export const COMPACT_CSS = `
  header[class*="_DesktopBar_"], header[class*="_MobileBar_"], nav[class*="_GameDock"],
  footer[class*="_Footer_"], [class*="_CookieBanner"], [class*="_BackToTop"] { display: none !important; }
  body { padding-top: 0 !important; }
`

/** Collapse empty reserved ad boxes when ad blocking is active. */
export const AD_SLOT_CSS = `
  [data-pogo], [id*="-mid-banner-"], #poe2-footer, .pgPrimis, [id^="div-gpt-ad"], [id^="google_ads_iframe"],
  div:has(> :is([data-pogo], [id*="-mid-banner-"], #poe2-footer):only-child),
  div:has(> div:only-child > :is([data-pogo], [id*="-mid-banner-"], #poe2-footer):only-child) { display: none !important; }
`

/** Prefix for console messages sent by the page script back to WebPane (no preload in Maxroll views). */
export const MSG_PREFIX = '__poe2g__:'

/**
 * Watches the current guide section heading, scroll offset, and editable focus state.
 * Safe to re-inject: cleanly detaches any previous watcher instance first.
 */
export const WATCH_SCRIPT = `(() => {
  const P = ${JSON.stringify(MSG_PREFIX)};
  if (window.__poe2gWatch) window.__poe2gWatch.stop();
  let last = '', lastY = -1, t = 0;
  const report = () => {
    t = 0;
    const hs = Array.from(document.querySelectorAll('[id$="-header"]'));
    let cur = '';
    for (const h of hs) { if (h.getBoundingClientRect().top <= 140) cur = h.id.replace(/-header$/, ''); else break; }
    if (cur !== last) { last = cur; console.log(P + 'section:' + cur); }
    const y = Math.round(window.scrollY);
    if (Math.abs(y - lastY) > 40) { lastY = y; console.log(P + 'scroll:' + y); }
  };
  const onScroll = () => { if (!t) t = setTimeout(report, 120); };
  window.addEventListener('scroll', onScroll, { passive: true });
  const EDIT = 'input:not([type=checkbox]):not([type=radio]):not([type=range]):not([type=button]):not([type=submit]), textarea, select, [contenteditable=""], [contenteditable="true"]';
  const isEdit = (el) => !!(el && el.closest && el.closest(EDIT));
  let typing = false;
  const off = () => { if (typing) { typing = false; console.log(P + 'keyboard:off'); } };
  const onDown = (e) => {
    const el = e.target && e.target.closest ? e.target.closest(EDIT) : null;
    if (!el) { if (typing) setTimeout(off, 200); return; }
    typing = true;
    console.log(P + 'keyboard:on');
    setTimeout(() => { try { el.focus(); } catch (err) {} }, 60);
  };
  const onOut = () => setTimeout(() => { if (typing && !isEdit(document.activeElement)) off(); }, 0);
  const onBlur = () => off();
  const onEdit = () => { window.__poe2gEdited = true; console.log(P + 'edited'); };
  document.addEventListener('input', onEdit, {capture:true, once:true});
  document.addEventListener('pointerdown', onDown, true);
  document.addEventListener('focusout', onOut, true);
  window.addEventListener('blur', onBlur);
  report();
  window.__poe2gWatch = {
    stop() {
      document.removeEventListener('input', onEdit, true);
      window.removeEventListener('scroll', onScroll);
      document.removeEventListener('pointerdown', onDown, true);
      document.removeEventListener('focusout', onOut, true);
      window.removeEventListener('blur', onBlur);
    }
  };
  return true;
})()`

export const READ_LOADER_DATA = `(() => {
  try {
    const r = window.__remixRouter && window.__remixRouter.state && window.__remixRouter.state.loaderData;
    const c = window.__remixContext && window.__remixContext.state && window.__remixContext.state.loaderData;
    return JSON.stringify(r || c || null);
  } catch (e) { return 'null'; }
})()`

export const READ_TOC = `(() => {
  return JSON.stringify(Array.from(document.querySelectorAll('[id$="-header"]')).map(h => ({
    id: h.id.replace(/-header$/, ''),
    title: (h.textContent || '').trim().replace(/\\s+/g, ' ').slice(0, 60)
  })).filter(x => x.title));
})()`

export const READ_TEXT = `(() => {
  const root = document.querySelector('main article') || document.querySelector('main') || document.body;
  return (root.innerText || '').replace(/\\n{3,}/g, '\\n\\n').slice(0, 24000);
})()`

export const scrollToSection = (id: string): string => `(() => {
  const el = document.getElementById(${JSON.stringify(id + '-header')}) || document.getElementById(${JSON.stringify(id)});
  if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  return !!el;
})()`

export const scrollToY = (y: number): string => `window.scrollTo(0, ${Math.max(0, Math.round(y))}); true`
