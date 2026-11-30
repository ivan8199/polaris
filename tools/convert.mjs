// Reads the original sf-knjige repository (old-school HTML) and turns it into
// clean data: one metadata record per book plus normalized chapter HTML.
import fs from 'node:fs';
import path from 'node:path';

const utf8 = new TextDecoder('utf-8', { fatal: true });
const cp1250 = new TextDecoder('windows-1250');

function readText(file) {
  const buf = fs.readFileSync(file);
  try { return utf8.decode(buf); } catch { return cp1250.decode(buf); }
}

const ENTITIES = {
  nbsp: ' ', quot: '"', amp: '&', lt: '<', gt: '>', apos: "'",
  iacute: 'í', oacute: 'ó', eacute: 'é', Eacute: 'É', egrave: 'è', Agrave: 'À',
  ecirc: 'ê', acirc: 'â', ocirc: 'ô', ouml: 'ö', Ouml: 'Ö', szlig: 'ß', Ccedil: 'Ç',
};
const decodeEntities = (s) => s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e) => {
  if (e[0] === '#') return String.fromCodePoint(e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : Number(e.slice(1)));
  return ENTITIES[e] ?? m;
});
const escapeHtml = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// The old "Symbol" font draws Latin letters as Greek ones.
const SYMBOL = Object.fromEntries([...'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ®']
  .map((c, i) => [c, [...'αβχδεφγηιϕκλμνοπθρστυϖωξψζΑΒΧΔΕΦΓΗΙϑΚΛΜΝΟΠΘΡΣΤΥςΩΞΨΖ→'][i]]));

const TOKEN = /<!--[\s\S]*?-->|<\/?[a-zA-Z][^<>]*>|[^<]+|</g;
const INLINE = new Set(['em', 'strong', 'b', 'i', 'sup', 'sub', 'small']);
const HEADING = /^h[1-4]$/;

const attr = (tag, name) => tag.match(new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i'))?.slice(1).find((v) => v !== undefined);

export function convertChapter(source, bookDir) {
  const bodyStart = source.search(/<body[^>]*>/i);
  let body = bodyStart >= 0 ? source.slice(bodyStart).replace(/<body[^>]*>/i, '') : source;
  body = body.replace(/<\/FO(?![A-Za-z])/g, '').replace(/<\/body>[\s\S]*$/i, '');
  const tokens = body.match(TOKEN) ?? [];

  const out = [];
  let plain = '';
  let buf = '';
  let type = 'p';
  let gap = false;
  let centered = false;
  let tableDepth = 0;
  let cellOpen = false;
  const inline = []; // open formatting tags, re-opened in the next block like browsers do
  const fonts = []; // true when the <font> is the Symbol font

  const closeInline = () => inline.slice().reverse().map((t) => `</${t}>`).join('');
  const openInline = () => inline.map((t) => `<${t}>`).join('');

  function flush() {
    if (tableDepth > 1) return;
    let html = buf + closeInline();
    // drop formatting tags that ended up empty
    for (let prev = ''; prev !== html;) {
      prev = html;
      html = html.replace(/<(em|strong|b|i|sup|sub|small)>([  ]*)<\/\1>/g, '$2');
    }
    html = html.replace(/^ +| +$/g, '').replace(/[  ]+((?:<\/[a-z]+>)*)$/, '$1');
    const [, openers, lead] = html.match(/^((?:<(?!img)[^>]+>)*)([  ]*)/);
    const rest = html.slice(openers.length + lead.length);
    const hasImage = html.includes('<img');
    const visible = html.replace(/<[^>]+>/g, '').replace(/[  ]/g, '');
    buf = openInline();
    if (!visible && !hasImage) {
      if (out.length) gap = true;
      type = 'p';
      return;
    }
    const spaces = [...lead].filter((c) => c === ' ').length;
    const classes = [];
    let text = openers + rest;
    if (type === 'p') {
      if (centered || (hasImage && !visible)) classes.push('c');
      else if (spaces >= 3) {
        if (spaces > 5) text = openers + ' '.repeat(spaces - 5) + rest;
      } else {
        classes.push('n');
        text = openers + ' '.repeat(spaces) + rest;
      }
    }
    if (gap && out.length) classes.push('g');
    out.push(`<${type}${classes.length ? ` class="${classes.join(' ')}"` : ''}>${text}</${type}>`);
    plain += text.replace(/<[^>]+>/g, '');
    gap = false;
    type = 'p';
  }

  const nextIsIndented = (i) => {
    for (let j = i + 1; j < tokens.length; j++) {
      const t = tokens[j];
      if (t[0] === '<') return /^<(p|br|table|\/td)\b/i.test(t);
      if (!t.trim()) continue;
      return /^\s*(&nbsp;){3}/.test(t);
    }
    return true;
  };

  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    if (token.startsWith('<!--')) continue;
    const m = token.match(/^<(\/?)([a-zA-Z][\w]*)/);
    if (!m) {
      let text = decodeEntities(token).replace(/[ \t\r\n]+/g, ' ');
      if (fonts.at(-1)) {
        const inSub = inline.includes('sub');
        text = [...text].map((c) => (inSub && c === 'e' ? c : SYMBOL[c] ?? c)).join('');
      }
      if (tableDepth > 1 && !cellOpen) continue;
      if (text === ' ' && (buf === '' || buf.endsWith(' '))) continue;
      buf += escapeHtml(text);
      continue;
    }
    const closing = m[1] === '/';
    const tag = m[2].toLowerCase();

    if (tag === 'font') {
      if (closing) fonts.pop();
      else fonts.push(/symbol/i.test(attr(token, 'face') ?? ''));
    } else if (INLINE.has(tag)) {
      if (!closing) { inline.push(tag); buf += `<${tag}>`; }
      else {
        const at = inline.lastIndexOf(tag);
        if (at < 0) continue;
        const above = inline.splice(at);
        above.shift();
        buf += above.slice().reverse().map((t) => `</${t}>`).join('') + `</${tag}>` + above.map((t) => `<${t}>`).join('');
        inline.push(...above);
      }
    } else if (tag === 'img') {
      const src = attr(token, 'src') ?? '';
      if (/next\.gif$/i.test(src) || /graphics\//i.test(src)) continue;
      const file = path.join(bookDir, src);
      if (!fs.existsSync(file)) { console.warn('  missing image', file); continue; }
      const w = parseInt(attr(token, 'width'), 10);
      buf += `<img src="data:image/jpeg;base64,${fs.readFileSync(file).toString('base64')}"${w ? ` width="${w}"` : ''} alt="">`;
    } else if (tag === 'table') {
      if (!closing) {
        flush();
        tableDepth++;
        if (tableDepth > 1) { out.push('<table>'); buf = ''; }
      } else {
        if (tableDepth > 1) { out.push('</table>'); buf = openInline(); } else flush();
        tableDepth = Math.max(0, tableDepth - 1);
        centered = false;
      }
    } else if (tableDepth > 1) {
      if (tag === 'tr') out.push(closing ? '</tr>' : '<tr>');
      else if (tag === 'td' && !closing) {
        const span = parseInt(attr(token, 'colspan'), 10);
        const center = /center/i.test(attr(token, 'align') ?? '');
        out.push(`<td${span ? ` colspan="${span}"` : ''}${center ? ' class="c"' : ''}>`);
        cellOpen = true;
        buf = openInline();
      } else if (tag === 'td') {
        const cell = (buf + closeInline()).trim();
        out.push(cell, '</td>');
        plain += cell.replace(/<[^>]+>/g, '') + ' ';
        cellOpen = false;
        buf = '';
      } else if (tag === 'br' && cellOpen) buf += '<br>';
    } else if (tag === 'br') {
      if (type !== 'p' && !nextIsIndented(i)) buf += '<br>';
      else flush();
    } else if (tag === 'p') {
      flush();
      if (out.length) gap = true;
      centered = !closing && /center/i.test(attr(token, 'align') ?? '');
    } else if (HEADING.test(tag)) {
      flush();
      if (!closing) type = tag;
    } else if (tag === 'td' || tag === 'tr' || tag === 'div') {
      flush();
    }
  }
  flush();
  const text = decodeEntities(plain).trim();
  return { html: out.join(''), chars: text.length, words: text ? text.split(/\s+/).length : 0 };
}

function titlePageLines(file) {
  const html = readText(file);
  return html.slice(html.search(/<body/i))
    .replace(/\r?\n/g, ' ')
    .replace(/<img[^>]*graphics\/(?!1t\.)\w+\.gif[^>]*>/gi, '\n[EDITION]\n')
    .replace(/<img[^>]*images\/([^>"\s]+)[^>]*>/gi, '\n[COVER]$1\n')
    .replace(/<(p|br|\/?td)\b[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .split('\n')
    .map((l) => decodeEntities(l).replace(/\s+/g, ' ').trim())
    .filter(Boolean);
}

const splitNames = (s) => s.split('/').map((x) => x.trim()).filter(Boolean);

// "Wyndham John DAY OF THE TRIFFIDS (THE), 1951." -> author, title, year
function parseOriginal(line) {
  const year = line.match(/,\s*(\d{4})\.?$/)?.[1];
  const words = line.replace(/,\s*\d{4}\.?$/, '').split(' ');
  const isAuthorWord = (w) => /\p{Ll}/u.test(w) || /^\p{Lu}\.$/u.test(w);
  let n = 0;
  while (n < words.length - 1 && isAuthorWord(words[n])) n++;
  const title = words.slice(n).join(' ').split('/')
    .map((t) => t.replace(/^(.*?)\s*\((THE|A|AN|L|LE|LA|LES)\)\s*$/, (_, rest, art) => (art === 'L' ? `L'${rest}` : `${art} ${rest}`)))
    .join(' / ');
  return { originalAuthor: words.slice(0, n).join(' '), originalTitle: title, year: year ? Number(year) : null };
}

function parseBookMeta(dir, id) {
  const lines = titlePageLines(path.join(dir, 'naslov.html'));
  const at = lines.indexOf('[EDITION]');
  const head = lines.slice(0, at);
  const meta = {
    id, title: '', authors: [], originalAuthor: '', originalTitle: '', year: null, translators: [],
    series: null, seriesNo: null, edition: lines[at + 1], editionYear: parseInt(lines[at + 2], 10) || null,
    coverFile: lines.find((l) => l.startsWith('[COVER]'))?.slice(7),
  };
  meta.edition = meta.edition[0] + meta.edition.slice(1).toLowerCase();
  const translated = head.findIndex((l) => /^Prevod:/i.test(l));
  if (translated >= 0) {
    meta.authors = splitNames(head[0]);
    meta.title = head.slice(1, translated).join(' ');
    meta.translators = splitNames(head[translated].replace(/^Prevod:\s*/i, ''));
    const rest = head.slice(translated + 1);
    const s = rest.findIndex((l) => /^Serija\b/i.test(l));
    if (s >= 0) {
      meta.series = rest[s].replace(/^Serija\s*/i, '').replace(/^"|"$/g, '');
      meta.seriesNo = parseInt(rest[s + 1]?.replace(/\D/g, ''), 10) || null;
    }
    const original = rest.slice(0, s >= 0 ? s : rest.length).join(' ');
    if (original) Object.assign(meta, parseOriginal(original));
  } else {
    // anthologies have no author and no translator
    meta.title = head[0];
    meta.originalTitle = head.slice(1).join(' ');
  }
  return meta;
}

function parseGenres(file) {
  const genres = new Map();
  let current = null;
  const body = readText(file).split(/<\/h3>/i).slice(1).join('');
  for (const part of body.split(/(?=<p\b|<br\b)/i)) {
    const link = part.match(/href="?(\w+)\/naslov/i);
    const text = decodeEntities(part.replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();
    if (link) genres.set(link[1], current);
    else if (text) current = text;
  }
  return genres;
}

function parseMenu(file) {
  return [...readText(file).matchAll(/<a\s+href\s*=\s*"?([^"\s>]+)"?[^>]*frbody[^>]*>([\s\S]*?)(?=<\/a>|<p\b|<a\b|<\/td>)/gi)]
    .map(([, file, label]) => ({ file, title: decodeEntities(label.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim() }));
}

/** Yields every book as { meta, chapters: [{ title, html, chars, words }] }. */
export function* readLibrary(source) {
  const root = path.join(source, 'knjige');
  const genres = parseGenres(path.join(root, 's5.html'));
  const ids = fs.readdirSync(root, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort();
  for (const id of ids) {
    const dir = path.join(root, id);
    const meta = parseBookMeta(dir, id);
    meta.genre = genres.get(id) ?? null;
    const chapters = parseMenu(path.join(dir, 'menu.html')).map(({ file, title }) => ({
      title, ...convertChapter(readText(path.join(dir, file)), dir),
    }));
    yield { meta, chapters };
  }
}
