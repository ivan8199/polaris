// Small helpers shared by the views.
import { coverUrl } from './store.js';

/** h('a', { href: '#/', class: 'x', onclick }, child, child) */
export function h(tag, props, ...children) {
  const el = document.createElement(tag);
  for (const [name, value] of Object.entries(props ?? {})) {
    if (value === null || value === undefined || value === false) continue;
    if (name.startsWith('on')) el.addEventListener(name.slice(2), value);
    else if (name === 'class') el.className = value;
    else el.setAttribute(name, value === true ? '' : value);
  }
  el.append(...children.flat().filter((c) => c !== null && c !== undefined && c !== false));
  return el;
}

const observer = new IntersectionObserver((entries) => {
  for (const { isIntersecting, target } of entries) {
    if (!isIntersecting) continue;
    observer.unobserve(target);
    coverUrl(target.book).then((url) => {
      target.replaceChildren(h('img', { src: url, alt: '' }));
    }, () => {});
  }
}, { rootMargin: '400px' });

/** Cover placeholder that decrypts the picture once it scrolls into view. */
export function cover(book, extraClass = '') {
  const el = h('div', { class: `cover ${extraClass}` }, h('span', null, book.title));
  el.book = book;
  observer.observe(el);
  return el;
}

export const authorsOf = (book) => (book.authors.length ? book.authors.join(', ') : 'Антологија');
export const percent = (p) => Math.round((p?.pct ?? 0) * 100);
export const plural = (n, one, many) => `${n} ${n % 10 === 1 && n % 100 !== 11 ? one : many}`;

const CYRILLIC = {
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', ѓ: 'dj', ђ: 'dj', е: 'e', ж: 'z', з: 'z', ѕ: 'dz', и: 'i', ј: 'j', к: 'k', л: 'l',
  љ: 'lj', м: 'm', н: 'n', њ: 'nj', о: 'o', п: 'p', р: 'r', с: 's', т: 't', ќ: 'c', ћ: 'c', у: 'u', ф: 'f', х: 'h', ц: 'c', ч: 'c', џ: 'dz', ш: 's',
};

/** Lower case, no diacritics, Cyrillic typed by the reader mapped to Latin. */
export const searchable = (text) => text.toLowerCase()
  .replace(/[а-џ]/g, (c) => CYRILLIC[c] ?? c)
  .replace(/đ/g, 'dj')
  .normalize('NFD')
  .replace(/\p{M}/gu, '');
