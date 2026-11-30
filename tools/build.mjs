// Builds the encrypted library into docs/data.
//   node tools/build.mjs                  asks for username and password
//   node tools/build.mjs --source <dir>   use an existing copy of the book repository
// For unattended builds set POLARIS_USER and POLARIS_PASSWORD.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import readline from 'node:readline';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { readLibrary } from './convert.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const REPO = 'https://github.com/sf-knjige/sf-knjige.github.io.git';
const OUT = path.join(ROOT, 'docs', 'data');
const ITERATIONS = 600_000;

const sourceArg = process.argv.indexOf('--source');
const source = path.resolve(sourceArg > 0 ? process.argv[sourceArg + 1] : path.join(ROOT, 'source'));

function ensureSource() {
  if (fs.existsSync(path.join(source, 'knjige')) && fs.existsSync(path.join(source, 'images'))) return;
  console.log(`Downloading the books into ${source} (about 200 MB, one time only)...`);
  const git = (...args) => execFileSync('git', args, { stdio: 'inherit' });
  if (!fs.existsSync(path.join(source, '.git'))) git('clone', '--depth', '1', '--no-checkout', REPO, source);
  // Only these folders: some .mobi file names are not valid on Windows.
  git('-C', source, '-c', 'core.longpaths=true', 'checkout', 'HEAD', '--', 'knjige', 'images');
}

function ask(question, hidden = false) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: Boolean(process.stdin.isTTY) });
    rl.question(question, (answer) => {
      rl.close();
      if (hidden) process.stdout.write('\n');
      resolve(answer);
    });
    if (hidden) rl._writeToOutput = () => {};
  });
}

async function credentials() {
  const { POLARIS_USER, POLARIS_PASSWORD } = process.env;
  if (POLARIS_USER && POLARIS_PASSWORD) return [POLARIS_USER, POLARIS_PASSWORD];
  if (!process.stdin.isTTY) throw new Error('Run this in a terminal, or set POLARIS_USER and POLARIS_PASSWORD.');
  console.log('Choose the login for the reader. Typing of the password is hidden.\n');
  const user = (await ask('Username: ')).trim();
  if (!user) throw new Error('Username is required.');
  for (;;) {
    const pass = await ask('Password: ', true);
    if (!pass) console.log('Password is required.');
    else if (pass !== await ask('Repeat password: ', true)) console.log('The passwords do not match.');
    else return [user, pass];
  }
}

const [user, password] = await credentials();
ensureSource();

const salt = crypto.randomBytes(16);
// Must match deriveKey() in docs/js/store.js
const secret = `${user.trim().toLowerCase().normalize('NFC')}\u0000${password.normalize('NFC')}`;
const key = crypto.pbkdf2Sync(secret, salt, ITERATIONS, 32, 'sha256');

function writeEncrypted(name, data) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const body = Buffer.concat([iv, cipher.update(data), cipher.final(), cipher.getAuthTag()]);
  fs.writeFileSync(path.join(OUT, name), body);
  return body.length;
}
const packJson = (value) => zlib.gzipSync(JSON.stringify(value), { level: 9 });
const randomName = (folder) => `${folder}/${crypto.randomBytes(9).toString('hex')}.bin`;

fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(path.join(OUT, 'b'), { recursive: true });
fs.mkdirSync(path.join(OUT, 'c'), { recursive: true });

const books = [];
let bytes = 0;
for (const { meta, chapters } of readLibrary(source)) {
  const { coverFile, ...info } = meta;
  const file = randomName('b');
  bytes += writeEncrypted(file, packJson({ id: meta.id, chapters: chapters.map((c) => c.html) }));
  let cover = null;
  const coverPath = coverFile && path.join(source, 'images', coverFile);
  if (coverPath && fs.existsSync(coverPath)) {
    cover = randomName('c');
    bytes += writeEncrypted(cover, fs.readFileSync(coverPath));
  }
  books.push({
    ...info,
    file,
    cover,
    chapters: chapters.map((c) => c.title),
    lengths: chapters.map((c) => c.chars),
    words: chapters.reduce((sum, c) => sum + c.words, 0),
  });
  process.stdout.write(`\rConverted ${books.length} books`);
}
bytes += writeEncrypted('catalog.bin', packJson({ books }));
fs.writeFileSync(path.join(OUT, 'meta.json'), JSON.stringify({
  version: 1, iterations: ITERATIONS, salt: salt.toString('base64'),
}));

console.log(`\nDone: ${books.length} books, ${books.reduce((s, b) => s + b.chapters.length, 0)} chapters, ${(bytes / 1048576).toFixed(1)} MB in docs/data`);
console.log('Publish the docs folder (see README.md).');
