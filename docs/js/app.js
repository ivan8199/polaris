// Login, navigation between the screens, and the top bar.
import * as store from './store.js';
import { h } from './ui.js';
import { libraryView, detailsView, resetFilters } from './library.js';
import { openReader } from './reader.js';

const root = document.getElementById('app');
let books = null;
let closeReader = null;
let libraryScroll = 0;
let currentRoute = '';
let renderId = 0;

store.applyTheme();

function message(text, ...extra) {
  root.replaceChildren(h('div', { class: 'notice' }, h('p', null, text), extra));
}

function header(search) {
  const file = h('input', {
    type: 'file', accept: '.json,application/json', hidden: true,
    onchange: async (e) => {
      try {
        store.importBackup(await e.target.files[0].text());
        store.applyTheme();
        render();
      } catch {
        note.textContent = 'Датотеката не е исправна резервна копија.';
      }
    },
  });
  const note = h('p', { class: 'menu-note', role: 'status' });
  return h('header', { class: 'top' },
    h('a', { class: 'brand', href: '#/', onclick: () => { resetFilters(); libraryScroll = 0; if (currentRoute === '') render(); } },
      h('img', { src: 'favicon.svg', alt: '' }), 'Поларис'),
    h('div', { class: 'grow' }, search),
    h('button', { type: 'button', class: 'btn icon', title: 'Светла или темна тема', 'aria-label': 'Светла или темна тема', onclick: () => store.toggleTheme() }, '◐'),
    h('details', { class: 'menu' },
      h('summary', { class: 'btn' }, 'Мени'),
      h('div', null,
        h('button', {
          type: 'button',
          onclick: () => {
            const url = URL.createObjectURL(new Blob([store.exportBackup()], { type: 'application/json' }));
            h('a', { href: url, download: `polaris-napredok-${new Date().toISOString().slice(0, 10)}.json` }).click();
            setTimeout(() => URL.revokeObjectURL(url), 1000);
          },
        }, 'Зачувај резервна копија'),
        h('button', { type: 'button', onclick: () => file.click() }, 'Врати од резервна копија'),
        h('button', {
          type: 'button',
          onclick: async () => {
            await store.logout();
            books = null;
            resetFilters();
            history.replaceState(null, '', location.pathname);
            showLogin();
          },
        }, 'Одјави се'),
        file, note)));
}

function showLogin() {
  closeReader?.();
  closeReader = null;
  const user = h('input', { name: 'username', autocomplete: 'username', required: true, autocapitalize: 'none' });
  const password = h('input', { name: 'password', type: 'password', autocomplete: 'current-password', required: true });
  const remember = h('input', { type: 'checkbox' });
  const error = h('p', { class: 'error', role: 'alert' });
  const submit = h('button', { type: 'submit', class: 'btn primary' }, 'Најави се');
  const form = h('form', {
    class: 'login',
    onsubmit: async (e) => {
      e.preventDefault();
      error.textContent = '';
      submit.disabled = true;
      submit.textContent = 'Се отклучува…';
      try {
        books = (await store.login(user.value, password.value, remember.checked)).books;
        render();
      } catch (err) {
        error.textContent = err.name === 'OperationError'
          ? 'Погрешно корисничко име или лозинка.'
          : 'Библиотеката не можеше да се вчита. Проверете ја врската и обидете се повторно.';
        submit.disabled = false;
        submit.textContent = 'Најави се';
        password.select();
      }
    },
  },
  h('img', { src: 'favicon.svg', alt: '' }),
  h('h1', null, 'Поларис'),
  h('label', null, 'Корисничко име', user),
  h('label', null, 'Лозинка', password),
  h('label', { class: 'check' }, remember, 'Запомни ме на овој компјутер'),
  submit, error);
  root.replaceChildren(form);
  user.focus();
}

async function render() {
  if (!books) return;
  const id = ++renderId;
  const [, view = '', rawId = '', chapter] = location.hash.split('/');
  if (currentRoute === '' && root.querySelector('.grid')) libraryScroll = scrollY;
  closeReader?.();
  closeReader = null;

  let bookId = rawId;
  try { bookId = decodeURIComponent(rawId); } catch {}
  const book = books.find((b) => b.id === bookId);
  const previous = currentRoute;
  currentRoute = book ? view : '';

  if (view === 'read' && book) {
    document.title = `${book.title} – Поларис`;
    message('Се вчитува книгата…');
    try {
      const content = await store.loadBook(book);
      if (id !== renderId) return; // the reader moved elsewhere meanwhile
      // forget the chapter in the address so a reload returns to the saved place
      history.replaceState(null, '', `#/read/${encodeURIComponent(book.id)}`);
      closeReader = openReader(root, book, content, chapter === undefined ? undefined : Number(chapter) || 0);
    } catch (error) {
      console.error(error);
      if (id !== renderId) return;
      message('Книгата не можеше да се вчита.',
        h('button', { type: 'button', class: 'btn primary', onclick: () => render() }, 'Обиди се повторно'),
        h('a', { class: 'btn', href: '#/' }, 'Кон библиотеката'));
    }
  } else if (view === 'book' && book) {
    document.title = `${book.title} – Поларис`;
    const keep = previous === 'book' && root.dataset.book === book.id ? scrollY : 0;
    root.dataset.book = book.id;
    root.replaceChildren(detailsView(books, book, header, render));
    scrollTo(0, keep);
  } else {
    document.title = 'Поларис';
    root.replaceChildren(libraryView(books, header));
    scrollTo(0, libraryScroll);
  }
}

addEventListener('hashchange', () => render());
addEventListener('scroll', () => { if (currentRoute === '' && root.querySelector('.page .filters')) libraryScroll = scrollY; }, { passive: true });
addEventListener('click', (e) => {
  for (const menu of document.querySelectorAll('details.menu[open]')) if (!menu.contains(e.target)) menu.open = false;
});

async function start() {
  if (!window.isSecureContext || !crypto.subtle || !window.DecompressionStream) {
    message('Отворете ја апликацијата преку https или localhost во понов прелистувач (Chrome, Edge или Firefox).');
    return;
  }
  try {
    await store.init();
    const catalog = await store.resume();
    if (!catalog) return showLogin();
    books = catalog.books;
    render();
  } catch (error) {
    console.error(error);
    message('Библиотеката не можеше да се вчита.', h('button', { type: 'button', class: 'btn primary', onclick: () => location.reload() }, 'Обиди се повторно'));
  }
}

start();
