// The reading screen: chapters on the side, page turning or scrolling,
// settings, and remembering the exact place in the text.
import * as store from './store.js';
import { h } from './ui.js';

const FONTS = [
  ['times', 'Оригинален (Times New Roman)', '"Times New Roman", Times, serif'],
  ['georgia', 'Georgia', 'Georgia, serif'],
  ['cambria', 'Cambria', 'Cambria, Caladea, serif'],
  ['palatino', 'Palatino', '"Palatino Linotype", Palatino, "Book Antiqua", serif'],
  ['arial', 'Arial', 'Arial, Helvetica, sans-serif'],
  ['verdana', 'Verdana', 'Verdana, Geneva, sans-serif'],
  ['segoe', 'Segoe UI', '"Segoe UI", system-ui, sans-serif'],
];
const WIDTHS = { s: 560, m: 700, l: 900 };
const GAP = 80; // space between page columns

/**
 * Builds the reader into `root`. Returns a function that saves and cleans up.
 * `startChapter` opens that chapter from its beginning instead of the saved place.
 */
export function openReader(root, book, content, startChapter) {
  const saved = store.getProgress(book.id);
  const last = book.chapters.length - 1;
  const total = book.lengths.reduce((a, b) => a + b, 0) || 1;
  const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));

  const state = {
    ch: clamp(startChapter ?? saved?.ch ?? 0, 0, last),
    anchor: startChapter === undefined ? saved?.off ?? 0 : 0, // first visible character of the chapter
    page: 0,
    pages: 1,
  };
  let settings = store.getSettings();
  let expectedScroll = 0;
  let scrollTimer = 0;
  let textIndex = null;
  const listeners = new AbortController();
  const on = (target, type, handler, options) => target.addEventListener(type, handler, { signal: listeners.signal, ...options });
  const paged = () => settings.mode === 'paged';

  // ---------- layout ----------
  const article = h('article', { class: 'text', lang: 'sr-Latn' });
  const viewport = h('div', { class: 'viewport', tabindex: '-1' }, article);
  const button = (label, title, onclick, cls = 'btn') => h('button', { type: 'button', class: cls, title, 'aria-label': title, onclick }, label);

  const tocItems = book.chapters.map((title, i) => h('li', null,
    h('button', { type: 'button', onclick: () => { show(i, 0); if (narrow()) setToc(false); } }, title)));
  const toc = h('nav', { class: 'toc', 'aria-label': 'Содржина' },
    h('div', { class: 'toc-head' },
      h('h2', null, 'Содржина'),
      button('«', 'Собери ја содржината', () => setToc(false), 'btn icon')),
    h('ol', null, tocItems));

  const chapterName = h('span');
  const status = h('span', { role: 'status' });
  const bar = h('i');
  const prevButton = button('‹ Претходна', 'Претходна страница', () => turn(-1));
  const nextButton = button('Следна ›', 'Следна страница', () => turn(1), 'btn primary');
  const readButton = button('', 'Означи ја книгата како прочитана', () => { store.setRead(book.id, !store.getProgress(book.id)?.read); syncReadButton(); });
  const tocButton = button('☰ Содржина', 'Прикажи или скриј ја содржината', () => setToc(!element.classList.contains('with-toc')));

  const panel = h('div', { class: 'settings', hidden: true, role: 'dialog', 'aria-label': 'Поставки за читање' });
  const settingsButton = button('Aa', 'Поставки за читање', () => { panel.hidden = !panel.hidden; });
  const themeButton = button('◐', 'Светла или темна тема', () => { store.toggleTheme(); settings = store.getSettings(); drawPanel(); }, 'btn icon');

  const dialog = h('div', { class: 'overlay', hidden: true });

  const element = h('div', { class: 'reader' },
    h('header', null,
      h('a', { class: 'btn', href: `#/book/${encodeURIComponent(book.id)}`, title: 'Назад кон книгата' }, '‹ Назад'),
      tocButton,
      h('div', { class: 'heading' }, h('strong', null, book.title), chapterName),
      readButton, settingsButton, themeButton),
    h('div', { class: 'body' },
      toc,
      h('div', { class: 'stage' },
        button('‹', 'Претходна страница', () => turn(-1), 'side'),
        viewport,
        button('›', 'Следна страница', () => turn(1), 'side')),
      panel),
    h('footer', null,
      prevButton,
      h('div', { class: 'status' }, status, h('div', { class: 'bar' }, bar)),
      nextButton),
    dialog);

  const narrow = () => matchMedia('(max-width: 900px)').matches;
  function setToc(open, remember = true) {
    element.classList.toggle('with-toc', open);
    tocButton.setAttribute('aria-expanded', String(open));
    if (remember && !narrow()) store.saveSettings({ toc: open });
  }

  function syncReadButton() {
    const read = Boolean(store.getProgress(book.id)?.read);
    readButton.textContent = read ? '✓ Прочитана' : 'Означи како прочитана';
    readButton.title = read ? 'Означи ја како непрочитана' : 'Означи ја книгата како прочитана';
    readButton.setAttribute('aria-label', readButton.title);
    readButton.setAttribute('aria-pressed', String(read));
    readButton.classList.toggle('done', read);
  }

  // on a narrow window the list covers the text, so it starts closed there
  on(matchMedia('(max-width: 900px)'), 'change', (e) => setToc(!e.matches && settings.toc, false));

  // ---------- position inside the chapter ----------
  function indexText() {
    const walker = document.createTreeWalker(article, NodeFilter.SHOW_TEXT, {
      acceptNode: (n) => (n.parentElement.closest('.chapter-end') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
    });
    const nodes = [];
    let length = 0;
    while (walker.nextNode()) {
      nodes.push({ node: walker.currentNode, start: length });
      length += walker.currentNode.length;
    }
    textIndex = { nodes, length };
  }

  /** Screen rectangle of the first drawn character at or after `offset`. */
  function rectAt(offset) {
    const { nodes, length } = textIndex;
    const range = document.createRange();
    for (let i = offset; i < Math.min(length, offset + 200); i++) {
      let lo = 0;
      let hi = nodes.length - 1;
      while (lo < hi) {
        const mid = (lo + hi + 1) >> 1;
        if (nodes[mid].start <= i) lo = mid; else hi = mid - 1;
      }
      range.setStart(nodes[lo].node, i - nodes[lo].start);
      range.setEnd(nodes[lo].node, i - nodes[lo].start + 1);
      const rect = range.getClientRects()[0];
      if (rect && rect.width > 0) return rect;
    }
    return null;
  }

  function firstVisible() {
    if (paged() ? state.page === 0 : viewport.scrollTop < 4) return 0;
    const box = viewport.getBoundingClientRect();
    let lo = 0;
    let hi = textIndex.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      const rect = rectAt(mid);
      if (!rect || (paged() ? rect.left >= box.left - 2 : rect.top >= box.top - rect.height / 2)) hi = mid;
      else lo = mid + 1;
    }
    // a page holding only a picture has no text: remember the end of the page before it
    if (paged() && (rectAt(lo)?.left ?? Infinity) >= box.right) return Math.max(0, lo - 1);
    return lo;
  }

  const stride = () => viewport.clientWidth + GAP;
  const atBottom = () => viewport.scrollTop + viewport.clientHeight >= viewport.scrollHeight - 3;

  function showPage(page) {
    state.page = clamp(page, 0, state.pages - 1);
    article.style.transform = `translateX(${-state.page * stride()}px)`;
  }

  function scrollTo(top) {
    viewport.scrollTop = top;
    expectedScroll = viewport.scrollTop;
  }

  /** Lays the chapter out again and returns to state.anchor. */
  function layout() {
    if (!element.isConnected || !viewport.clientWidth) return;
    article.style.transform = '';
    if (paged()) {
      article.style.width = article.style.columnWidth = `${viewport.clientWidth}px`;
      article.style.columnGap = `${GAP}px`;
      article.style.setProperty('--page-height', `${viewport.clientHeight}px`);
      viewport.scrollTop = viewport.scrollLeft = 0;
      state.pages = Math.max(1, Math.round((article.scrollWidth + GAP) / stride()));
      let page = 0;
      if (state.anchor === 'end') page = state.pages - 1;
      else if (state.anchor > 0) {
        const rect = rectAt(Math.min(state.anchor, textIndex.length - 1));
        if (rect) page = Math.floor((rect.left - article.getBoundingClientRect().left + 2) / stride());
      }
      showPage(page);
    } else {
      article.style.width = article.style.columnWidth = article.style.columnGap = '';
      article.style.removeProperty('--page-height');
      if (state.anchor === 'end') scrollTo(viewport.scrollHeight);
      else if (state.anchor > 0) {
        const rect = rectAt(Math.min(state.anchor, textIndex.length - 1));
        scrollTo(rect ? viewport.scrollTop + rect.top - viewport.getBoundingClientRect().top - 4 : 0);
      } else scrollTo(0);
    }
    if (state.anchor === 'end') state.anchor = firstVisible();
    report();
  }

  const isBookEnd = () => state.ch === last && (paged() ? state.page === state.pages - 1 : atBottom());

  /** Updates the footer and saves the place. */
  function report() {
    const before = book.lengths.slice(0, state.ch).reduce((a, b) => a + b, 0);
    const here = typeof state.anchor === 'number' ? state.anchor : 0;
    let inChapter = Math.min(here, book.lengths[state.ch]);
    if (!paged() && atBottom()) inChapter = book.lengths[state.ch];
    const pct = isBookEnd() ? 1 : Math.min(0.999, (before + inChapter) / total);
    const parts = [`Поглавје ${state.ch + 1} од ${book.chapters.length}`];
    if (paged()) parts.push(`Страница ${state.page + 1} од ${state.pages}`);
    parts.push(`${Math.round(pct * 100)}%`);
    status.textContent = parts.join(' · ');
    bar.style.width = `${pct * 100}%`;
    const atStart = state.ch === 0 && (paged() ? state.page === 0 : viewport.scrollTop < 4);
    prevButton.disabled = atStart;
    nextButton.textContent = isBookEnd() ? 'Крај ✓' : 'Следна ›';
    store.saveProgress(book.id, { ch: state.ch, off: here, pct, last: Date.now() });
  }

  // ---------- chapters and pages ----------
  function show(ch, anchor) {
    state.ch = ch;
    state.anchor = anchor;
    article.innerHTML = content.chapters[ch]; // produced by our own build, authenticated by AES-GCM
    if (!paged()) {
      article.append(h('div', { class: 'chapter-end' },
        ch < last
          ? button(`Следно поглавје: ${book.chapters[ch + 1]} ›`, 'Следно поглавје', () => show(ch + 1, 0), 'btn primary')
          : [h('p', null, 'Крај на книгата'), button('✓ Означи како прочитана', 'Означи како прочитана', finish, 'btn primary')]));
    }
    indexText();
    chapterName.textContent = book.chapters[ch];
    tocItems.forEach((li, i) => li.classList.toggle('current', i === ch));
    tocItems[ch].scrollIntoView({ block: 'nearest' });
    layout();
  }

  function finish() {
    store.setRead(book.id, true);
    syncReadButton();
    dialog.hidden = false;
    dialog.replaceChildren(h('div', { class: 'dialog', role: 'dialog' },
      h('h2', null, '✓ Книгата е означена како прочитана'),
      h('p', null, book.title),
      h('div', { class: 'actions' },
        h('a', { class: 'btn primary', href: '#/' }, 'Кон библиотеката'),
        button('Остани тука', 'Затвори', () => { dialog.hidden = true; }))));
  }

  function offerFinish() {
    if (store.getProgress(book.id)?.read) { location.hash = '#/'; return; }
    dialog.hidden = false;
    dialog.replaceChildren(h('div', { class: 'dialog', role: 'dialog' },
      h('h2', null, 'Стигнавте до крајот'),
      h('p', null, `Да ја означам „${book.title}“ како прочитана?`),
      h('div', { class: 'actions' },
        button('✓ Да, прочитана е', 'Означи како прочитана', finish, 'btn primary'),
        button('Не сега', 'Затвори', () => { dialog.hidden = true; }))));
  }

  function turn(direction) {
    panel.hidden = true;
    if (paged()) {
      const page = state.page + direction;
      if (page >= 0 && page < state.pages) {
        showPage(page);
        state.anchor = firstVisible();
        report();
        return;
      }
    } else {
      flushScroll();
      const edge = direction > 0 ? atBottom() : viewport.scrollTop < 4;
      if (!edge) {
        // one screen, keeping a line or two of overlap
        viewport.scrollBy({ top: direction * (viewport.clientHeight - settings.size * settings.line * 1.5), behavior: 'smooth' });
        return;
      }
    }
    const ch = state.ch + direction;
    if (ch > last) offerFinish();
    else if (ch >= 0) show(ch, direction > 0 ? 0 : 'end');
  }

  function flushScroll() {
    clearTimeout(scrollTimer);
    if (paged() || !element.isConnected || Math.abs(viewport.scrollTop - expectedScroll) < 2) return;
    expectedScroll = viewport.scrollTop;
    state.anchor = firstVisible();
    report();
  }

  // ---------- settings ----------
  function apply(patch) {
    store.saveSettings(patch);
    settings = store.getSettings();
    const modeChanged = 'mode' in patch;
    style();
    drawPanel();
    if (modeChanged) show(state.ch, state.anchor);
    else layout();
  }

  function style() {
    element.dataset.mode = settings.mode;
    element.style.setProperty('--font', (FONTS.find(([id]) => id === settings.font) ?? FONTS[0])[2]);
    element.style.setProperty('--size', `${settings.size}px`);
    element.style.setProperty('--line', settings.line);
    element.style.setProperty('--width', `${WIDTHS[settings.width] ?? WIDTHS.m}px`);
    element.style.setProperty('--align', settings.align);
    element.dataset.font = settings.font;
  }

  function drawPanel() {
    const choice = (label, name, options) => h('fieldset', null, h('legend', null, label),
      h('div', { class: 'segmented' }, options.map(([value, text]) =>
        h('button', { type: 'button', 'aria-pressed': String((name === 'theme' ? store.theme() : settings[name]) === value), onclick: () => apply({ [name]: value }) }, text))));
    const stepper = (label, name, min, max, step, text) => h('fieldset', null, h('legend', null, label),
      h('div', { class: 'stepper' },
        button('−', `Намали: ${label}`, () => apply({ [name]: clamp(+(settings[name] - step).toFixed(1), min, max) })),
        h('output', null, text(settings[name])),
        button('+', `Зголеми: ${label}`, () => apply({ [name]: clamp(+(settings[name] + step).toFixed(1), min, max) }))));
    const font = h('select', { 'aria-label': 'Фонт', onchange: (e) => apply({ font: e.target.value }) },
      FONTS.map(([value, text]) => h('option', { value }, text)));
    font.value = settings.font;
    panel.replaceChildren(
      choice('Начин на читање', 'mode', [['paged', 'Страници'], ['scroll', 'Скролање']]),
      h('fieldset', null, h('legend', null, 'Фонт'), font),
      stepper('Големина на буквите', 'size', 13, 36, 1, (v) => `${v} px`),
      stepper('Проред', 'line', 1.2, 2.2, 0.1, (v) => v.toFixed(1)),
      choice('Ширина на текстот', 'width', [['s', 'Тесна'], ['m', 'Средна'], ['l', 'Широка']]),
      choice('Порамнување', 'align', [['justify', 'Двострано'], ['left', 'Лево']]),
      choice('Тема', 'theme', [['light', 'Светла'], ['dark', 'Темна']]),
      button('Врати ги почетните поставки', 'Врати ги почетните поставки', () => {
        const { theme, toc: tocOpen, view, contents, ...defaults } = store.DEFAULTS;
        apply(defaults);
      }));
    store.applyTheme();
  }

  // ---------- input ----------
  on(document, 'keydown', (e) => {
    if (e.key === 'Escape') { panel.hidden = true; dialog.hidden = true; return; }
    if (e.ctrlKey || e.altKey || e.metaKey || !dialog.hidden) return;
    if (e.target.closest('input, select, textarea') || (e.key === ' ' && e.target.closest('button, a'))) return;
    const forward = e.key === 'ArrowRight' || e.key === 'PageDown' || (e.key === ' ' && !e.shiftKey) || (paged() && e.key === 'ArrowDown');
    const back = e.key === 'ArrowLeft' || e.key === 'PageUp' || (e.key === ' ' && e.shiftKey) || (paged() && e.key === 'ArrowUp');
    if (forward || back) { e.preventDefault(); turn(forward ? 1 : -1); }
    else if (e.key === 'Home' || e.key === 'End') {
      e.preventDefault();
      state.anchor = e.key === 'Home' ? 0 : 'end';
      layout();
    }
  });

  // mouse wheel / touchpad turns one page per gesture
  let wheelQuiet = 0;
  let wheelSum = 0;
  on(viewport, 'wheel', (e) => {
    if (!paged() || e.ctrlKey) return;
    e.preventDefault();
    const now = performance.now();
    const fresh = now - wheelQuiet > 220;
    wheelQuiet = now;
    if (fresh) wheelSum = 0;
    if (wheelSum === null) return;
    wheelSum += Math.abs(e.deltaY) > Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
    if (Math.abs(wheelSum) >= 40) { turn(Math.sign(wheelSum)); wheelSum = null; }
  }, { passive: false });

  let touch = null;
  on(viewport, 'touchstart', (e) => { touch = e.changedTouches[0]; }, { passive: true });
  on(viewport, 'touchend', (e) => {
    if (!paged() || !touch) return;
    const dx = e.changedTouches[0].clientX - touch.clientX;
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(e.changedTouches[0].clientY - touch.clientY)) turn(dx < 0 ? 1 : -1);
  }, { passive: true });

  on(viewport, 'scroll', () => {
    if (paged()) { viewport.scrollTop = viewport.scrollLeft = 0; return; }
    clearTimeout(scrollTimer);
    scrollTimer = setTimeout(flushScroll, 150);
  });
  on(window, 'pagehide', flushScroll);
  on(document, 'visibilitychange', flushScroll);
  on(document, 'pointerdown', (e) => {
    if (!panel.hidden && !panel.contains(e.target) && e.target !== settingsButton) panel.hidden = true;
  });

  // ---------- start ----------
  root.replaceChildren(element);
  style();
  drawPanel();
  setToc(settings.toc && !narrow(), false);
  syncReadButton();
  show(state.ch, state.anchor);
  viewport.focus({ preventScroll: true });

  let size = `${viewport.clientWidth}x${viewport.clientHeight}`;
  const resize = new ResizeObserver(() => {
    const now = `${viewport.clientWidth}x${viewport.clientHeight}`;
    if (now !== size) { size = now; layout(); }
  });
  resize.observe(viewport);
  document.fonts?.ready.then(layout);

  return () => {
    flushScroll();
    listeners.abort();
    resize.disconnect();
  };
}
