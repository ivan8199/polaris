# Поларис

A reader in Macedonian for the 227 books from
[sf-knjige.github.io](https://github.com/sf-knjige/sf-knjige.github.io), protected by a username and password.
The books stay in their original Serbo-Croatian.

## 1. Set the username and password

You need [Node.js](https://nodejs.org) 18 or newer and Git. Double-click **`setup.cmd`**
(or run `node tools/build.mjs`). It asks for a username and a password, then rebuilds `docs/data`.
It takes under a minute. The books are read from `source/`, and downloaded there if that folder is missing.

**Do this before publishing.** The copy that came with the project uses a temporary test password.

- Any password or PIN is accepted, but its length decides how safe the books are: anyone can download the
  encrypted files from GitHub and try guesses on their own computer. A short PIN or a common word can be
  found that way quickly. Three or four random words are easy to remember and hard to guess.
- Use Latin letters or digits, so the keyboard layout cannot cause surprises. The username is not case sensitive.
- There is no "forgot password". If it is lost, run `setup.cmd` again and publish again.

## 2. Try it on this computer

Double-click **`start.cmd`** (or run `node tools/serve.mjs` and open <http://localhost:8080>).
Opening `docs/index.html` directly from the disk does not work.

## 3. Publish on GitHub Pages

1. Create a new **empty** repository on GitHub. On a free account it has to be public for Pages to work.
2. In this folder run:

       git init -b main
       git add .
       git commit -m "Reader"
       git remote add origin https://github.com/ACCOUNT/REPOSITORY.git
       git push -u origin main

3. In the repository open **Settings → Pages**, choose **Deploy from a branch**, branch `main`, folder `/docs`, and save.
4. After a few minutes the reader is at `https://ACCOUNT.github.io/REPOSITORY/`.
   If the repository is named `ACCOUNT.github.io`, the address is `https://ACCOUNT.github.io/`.

### Publishing again after a new password

Every build creates new encrypted files, and Git keeps the old ones, which the old password can still open.
So replace the history instead of adding to it: delete the hidden `.git` folder in this project, repeat step 2,
and use `git push -u --force origin main`.

## What is protected

- The book texts, titles, chapter names and covers are encrypted (AES-256-GCM, key derived with
  PBKDF2-SHA256, 600,000 rounds). Without the password the files are unreadable, so the protection is
  only as strong as the password.
- Visible to anyone: the app's own code, this README, the number of files and their sizes.
- "Запомни ме на овој компјутер" keeps the laptop logged in. Leave it unchecked if other people use the
  laptop; then closing the tab locks the reader. "Мени → Одјави се" locks it at once.

## Reading progress

The last position, "read" marks and reading settings are saved in the browser on that laptop. Clearing the
browser's site data removes them, and another browser or computer starts empty.
"Мени → Зачувај резервна копија" saves them to a file, and "Врати од резервна копија" restores them.
Rebuilding the library keeps the progress as long as the address of the site stays the same.

## Project layout

| Path | Contents |
| --- | --- |
| `docs/` | The website (this is what GitHub Pages serves). `docs/data/` holds the encrypted library. |
| `tools/convert.mjs` | Converts the original HTML books into clean chapters, keeping their formatting. |
| `tools/build.mjs` | Encrypts the converted library. |
| `tools/serve.mjs` | Local web server. |
| `source/` | The original books, unencrypted. Ignored by Git; never publish it. |

## Rights

The source is a commercial CD-ROM collection of published books. Check that you and your customer are
allowed to host copies of them; encryption limits who can read them but does not grant that right.
