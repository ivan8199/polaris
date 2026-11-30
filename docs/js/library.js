// Book list with search, filters and sorting, and the book details page.
import * as store from './store.js';
import { h, cover, authorsOf, percent, plural, searchable } from './ui.js';

const collator = new Intl.Collator('sr-Latn', { numeric: true });
const GENRES = { 'Naučna fantastika': 'Научна фантастика', 'Epska fantastika': 'Епска фантастика', 'Popularna nauka': 'Популарна наука' };
const genreName = (g) => GENRES[g] ?? g;

const FILTERS = [
  { name: 'genre', label: 'Жанр', all: 'Сите жанрови', values: (b) => [b.genre], text: genreName },
  { name: 'author', label: 'Автор', all: 'Сите автори', values: (b) => b.authors },
  { name: 'series', label: 'Серијал', all: 'Сите серијали', values: (b) => [b.series] },
  { name: 'translator', label: 'Преведувач', all: 'Сите преведувачи', values: (b) => b.translators },
  { name: 'editionYear', label: 'Година на изданието', all: 'Сите години', values: (b) => [b.editionYear && String(b.editionYear)] },
  { name: 'status', label: 'Статус', all: 'Сите книги', options: [['new', 'Непрочитани'], ['reading', 'Започнати'], ['read', 'Прочитани']] },
];

const byTitle = (a, b) => collator.compare(a.title, b.title);
const missingLast = (a, b, compare) => (a == null ? (b == null ? 0 : 1) : b == null ? -1 : compare(a, b));
const SORTS = [
  ['title', 'Наслов', byTitle],
  ['author', 'Автор', (a, b) => missingLast(a.authors[0], b.authors[0], collator.compare)],
  ['oldest', 'Најстари прво', (a, b) => missingLast(a.year, b.year, (x, y) => x - y)],
  ['newest', 'Најнови прво', (a, b) => missingLast(a.year, b.year, (x, y) => y - x)],
  ['series', 'Серијал и реден број', (a, b) => missingLast(a.series, b.series, collator.compare) || (a.seriesNo ?? 99) - (b.seriesNo ?? 99)],
  ['recent', 'Неодамна читани', (a, b, p) => (p[b.id]?.last ?? 0) - (p[a.id]?.last ?? 0)],
];

const emptyFilters = () => ({ q: '', sort: 'title', ...Object.fromEntries(FILTERS.map((f) => [f.name, ''])) });
export let filters = emptyFilters();
export const resetFilters = (patch = {}) => { filters = { ...emptyFilters(), ...patch }; };

const bookHref = (book) => `#/book/${encodeURIComponent(book.id)}`;
const readHref = (book, chapter) => `#/read/${encodeURIComponent(book.id)}${chapter === undefined ? '' : `/${chapter}`}`;

function card(book, progress) {
  const status = store.statusOf(progress);
  return h('a', { class: 'card', href: bookHref(book), title: book.title },
    h('div', { class: 'card-cover' },
      cover(book),
      status === 'read' && h('span', { class: 'badge' }, '✓ Прочитана'),
      status === 'reading' && h('div', { class: 'bar', title: `${percent(progress)}%` }, h('i', { style: `width:${percent(progress)}%` }))),
    h('strong', null, book.title),
    h('span', null, authorsOf(book)),
    h('small', null, [book.year ?? book.editionYear, status === 'reading' ? `${percent(progress)}%` : null].filter(Boolean).join(' · ')));
}

function listRow(book, progress) {
  const status = store.statusOf(progress);
  return h('a', { class: 'row', href: bookHref(book) },
    cover(book),
    h('div', null,
      h('strong', null, book.title),
      book.series && h('small', null, `${book.series}${book.seriesNo ? ` · дел ${book.seriesNo}` : ''}`)),
    h('span', null, authorsOf(book)),
    h('span', null, String(book.year ?? book.editionYear ?? '')),
    h('span', null, genreName(book.genre)),
    h('div', null,
      status === 'read' && h('span', { class: 'badge inline' }, '✓ Прочитана'),
      status === 'reading' && [h('small', null, `${percent(progress)}%`), h('div', { class: 'bar' }, h('i', { style: `width:${percent(progress)}%` }))]));
}

const listHead = () => h('div', { class: 'row list-head', 'aria-hidden': 'true' },
  ['', 'Наслов', 'Автор', 'Година', 'Жанр', 'Статус'].map((text) => h('span', null, text)));

export function libraryView(books, header) {
  const progress = store.allProgress();
  const results = h('div');
  const count = h('p', { class: 'count', role: 'status' });
  const haystack = new Map(books.map((b) => [b, searchable(
    [b.title, ...b.authors, b.originalTitle, b.originalAuthor, b.series, ...b.translators].filter(Boolean).join(' '))]));

  function update() {
    const words = searchable(filters.q).split(/\s+/).filter(Boolean);
    const found = books.filter((book) => words.every((w) => haystack.get(book).includes(w))
      && FILTERS.every((f) => {
        const wanted = filters[f.name];
        if (!wanted) return true;
        return f.name === 'status' ? store.statusOf(progress[book.id]) === wanted : f.values(book).includes(wanted);
      }));
    // inside one series the reading order is the most useful default
    const sort = filters.sort === 'title' && filters.series ? 'series' : filters.sort;
    const compare = SORTS.find(([id]) => id === sort)[2];
    found.sort((a, b) => compare(a, b, progress) || byTitle(a, b));
    count.textContent = found.length === books.length ? plural(books.length, 'книга', 'книги') : `Прикажани се ${found.length} од ${books.length} книги`;
    const asList = store.getSettings().view === 'list';
    const item = asList ? listRow : card;
    results.className = asList ? 'list' : 'grid';
    results.replaceChildren(...found.map((b) => item(b, progress[b.id])));
    if (asList && found.length) results.prepend(listHead());
    if (!found.length) results.append(h('p', { class: 'empty' }, 'Нема книги што одговараат на пребарувањето.'));
  }

  const viewButtons = [['cards', '▦ Картички'], ['list', '☰ Листа']].map(([view, text]) => h('button', {
    type: 'button', 'data-view': view,
    onclick: () => { store.saveSettings({ view }); markView(); update(); },
  }, text));
  function markView() {
    for (const b of viewButtons) b.setAttribute('aria-pressed', String(b.dataset.view === store.getSettings().view));
  }
  markView();

  const selects = FILTERS.map((f) => {
    let options = f.options;
    if (!options) {
      const values = [...new Set(books.flatMap(f.values).filter(Boolean))].sort(collator.compare);
      options = values.map((v) => [v, f.text ? f.text(v) : v]);
    }
    const select = h('select', { 'aria-label': f.label, onchange: (e) => { filters[f.name] = e.target.value; mark(e.target); update(); } },
      h('option', { value: '' }, f.all),
      options.map(([value, text]) => h('option', { value }, text)));
    select.value = filters[f.name];
    mark(select);
    return h('label', null, h('span', null, f.label), select);
  });
  function mark(select) { select.classList.toggle('active', select.value !== ''); }

  const sort = h('select', { onchange: (e) => { filters.sort = e.target.value; update(); } },
    SORTS.map(([value, text]) => h('option', { value }, text)));
  sort.value = filters.sort;

  const search = h('input', {
    type: 'search', class: 'search', placeholder: 'Пребарај наслов, автор, серијал…', 'aria-label': 'Пребарај', value: filters.q,
    oninput: (e) => { filters.q = e.target.value; update(); },
  });

  const recent = books.filter((b) => store.statusOf(progress[b.id]) === 'reading')
    .sort((a, b) => progress[b.id].last - progress[a.id].last).slice(0, 4);
  const resume = recent.length > 0 && h('section', null,
    h('h2', null, 'Продолжи со читање'),
    h('div', { class: 'resume' }, recent.map((book) => {
      const p = progress[book.id];
      return h('a', { class: 'resume-item', href: readHref(book) },
        cover(book),
        h('div', null,
          h('strong', null, book.title),
          h('span', null, authorsOf(book)),
          h('small', null, `Поглавје ${p.ch + 1} од ${book.chapters.length} · ${percent(p)}%`),
          h('div', { class: 'bar' }, h('i', { style: `width:${percent(p)}%` }))));
    })));

  update();
  return h('div', { class: 'page' },
    header(search),
    h('main', null,
      resume,
      h('section', null,
        h('div', { class: 'filters' }, selects, h('label', null, h('span', null, 'Подреди по'), sort),
          h('button', {
            type: 'button', class: 'btn',
            onclick: () => { resetFilters(); dispatchEvent(new HashChangeEvent('hashchange')); },
          }, 'Исчисти филтри')),
        h('div', { class: 'toolbar' }, count,
          h('div', { class: 'segmented', role: 'group', 'aria-label': 'Приказ' }, viewButtons)),
        results)));
}

export function detailsView(books, book, header, refresh) {
  const progress = store.getProgress(book.id);
  const status = store.statusOf(progress);

  const filterLink = (name, value, text = value) => h('a', { href: '#/', onclick: () => resetFilters({ [name]: value }) }, text);
  const list = (name, values) => values.flatMap((v, i) => [i ? ', ' : '', filterLink(name, v)]);
  const row = (label, value) => value && (!Array.isArray(value) || value.length) && [h('dt', null, label), h('dd', null, value)];

  const chars = book.lengths.reduce((a, b) => a + b, 0);
  const minutes = Math.round(book.words / 220);
  const time = minutes < 60 ? `околу ${minutes} минути` : `околу ${plural(Math.round(minutes / 60), 'час', 'часа')}`;

  const actions = h('div', { class: 'actions' },
    progress?.last
      ? [h('a', { class: 'btn primary', href: readHref(book) }, `Продолжи со читање (${percent(progress)}%)`),
        h('a', { class: 'btn', href: readHref(book, 0) }, 'Читај од почеток')]
      : h('a', { class: 'btn primary', href: readHref(book) }, 'Започни со читање'),
    h('button', { type: 'button', class: 'btn', onclick: () => { store.setRead(book.id, status !== 'read'); refresh(); } },
      status === 'read' ? 'Означи како непрочитана' : '✓ Означи како прочитана'),
    progress?.last && h('button', {
      type: 'button', class: 'btn',
      onclick: (e) => {
        // second click confirms
        if (!e.target.dataset.sure) { e.target.dataset.sure = '1'; e.target.textContent = 'Сигурно? Кликнете повторно'; return; }
        store.clearProgress(book.id); refresh();
      },
    }, 'Избриши напредок'));

  const related = (title, others) => others.length > 0 && h('section', null,
    h('h2', null, title),
    h('div', { class: 'grid small' }, others.map((b) => card(b, store.getProgress(b.id)))));

  const sameSeries = book.series
    ? books.filter((b) => b !== book && b.series === book.series).sort((a, b) => a.seriesNo - b.seriesNo) : [];
  const sameAuthor = books.filter((b) => b !== book && !sameSeries.includes(b) && b.authors.some((a) => book.authors.includes(a))).sort(byTitle);

  return h('div', { class: 'page' },
    header(),
    h('main', null,
      h('a', { class: 'back', href: '#/' }, '‹ Назад кон библиотеката'),
      h('div', { class: 'details' },
        cover(book, 'large'),
        h('div', null,
          h('h1', null, book.title),
          h('p', { class: 'author' }, authorsOf(book)),
          status === 'read' && h('p', null, h('span', { class: 'badge inline' }, '✓ Прочитана'),
            progress.finished ? ` ${new Date(progress.finished).toLocaleDateString('mk-MK')}` : ''),
          actions,
          h('dl', null,
            row('Автор', list('author', book.authors)),
            row('Оригинален наслов', book.originalTitle),
            row('Име на авторот во оригинал', book.originalAuthor),
            row('Прво објавена', book.year && `${book.year}.`),
            row('Превод', list('translator', book.translators)),
            row('Едиција', book.edition),
            row('Година на изданието', book.editionYear && `${book.editionYear}.`),
            row('Жанр', book.genre && filterLink('genre', book.genre, genreName(book.genre))),
            row('Серијал', book.series && [filterLink('series', book.series), book.seriesNo ? ` (дел ${book.seriesNo})` : '']),
            row('Јазик', 'српскохрватски'),
            row('Поглавја', String(book.chapters.length)),
            row('Должина', `околу ${Math.max(1, Math.round(chars / 1800))} страници`),
            row('Време за читање', time)))),
      h('details', {
        class: 'contents-box', open: store.getSettings().contents,
        ontoggle: (e) => store.saveSettings({ contents: e.target.open }),
      },
      h('summary', null, h('h2', null, 'Содржина'), h('span', null, plural(book.chapters.length, 'поглавје', 'поглавја'))),
      h('ol', { class: 'contents' }, book.chapters.map((title, i) =>
        h('li', { class: progress?.last && progress.ch === i ? 'current' : null }, h('a', { href: readHref(book, i) }, title))))),
      related('Други книги од серијалот', sameSeries),
      related('Други книги од истиот автор', sameAuthor)));
}
