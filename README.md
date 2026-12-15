# Notifier for Obsidian

[![ci](https://github.com/Niche-Knack-Apps/obsidian-notifier/actions/workflows/ci.yml/badge.svg)](https://github.com/Niche-Knack-Apps/obsidian-notifier/actions/workflows/ci.yml)
[![release](https://img.shields.io/github/v/release/Niche-Knack-Apps/obsidian-notifier)](https://github.com/Niche-Knack-Apps/obsidian-notifier/releases/latest)
[![license](https://img.shields.io/badge/license-Apache--2.0-blue)](LICENSE)

Made by [Niche-Knack](https://nk.tools) — Smart Tools. Sharp Solutions.

Notifier is the writing-app side of a small, self-hosted comment system for Markdown
sites. A comment is a page on its writer's own site. Your post lists the comments you
approved. A **notifier** tells you when someone has commented, and this plugin lets you
approve or deny each one from Obsidian, write your own comments and reactions, and read
the conversation under each of your posts.

It pairs with the [`notifier`](https://github.com/Niche-Knack-Apps/notifier) server and
works with any notifier that follows its [SPEC.md](https://github.com/Niche-Knack-Apps/notifier/blob/main/SPEC.md).
Everything travels as plain [Webmention](https://www.w3.org/TR/webmention/), so other
Webmention software can take part.

For now the plugin needs a notifier: the [`notifier`](https://github.com/Niche-Knack-Apps/notifier)
server, [Markmallow](https://markmallow.app)'s built-in one, or any server that follows SPEC.md.
Support for other Webmention servers (webmention.io, webmentiond and go-jamming) is planned.
Showing the comments a note lists in its `comments` already works with no server at all.

## What it does

- **Notices.** The Notifier panel (bell icon, or the command "Open notices") lists the
  comments, reactions and mentions waiting for you: who, what kind, which post, their
  words and a link to the page. **Approve** or **Deny** each one. Answers to your own
  comments under other people's posts can be dismissed. On desktop, the status bar shows
  how many are waiting. The plugin checks when Obsidian starts and then every minute (you
  can change this), and waits longer while the notifier can't be reached.
- **Approving.** If your notifier lets Obsidian write approvals, the plugin adds each
  approved comment's address to the post's `comments` list in front matter, and takes it
  out again if its writer deletes it. Only that list changes; the rest of the note is
  left alone. Approvals for a post with no note yet are kept and tried again at every
  check. If your notifier writes approvals itself, the plugin never edits your notes.
- **Writing.** "New comment on a page…" asks for an address, reads the page's title and
  creates a note like `site/comments/2026/12/15/re-webmentions-are-live.md`, ready to
  write in. "React to a page…" does the same for a single emoji. "Take comments on this
  note" puts your notifier in a post's front matter, and "Send notices for this note"
  asks the notifier to send its notices now.
- **The conversation in line.** Under any note with a `comments` list, the plugin shows
  the conversation, in editing and reading view: nested answers, oldest first, with
  reactions counted. It sits in its own box headed "Comments: not part of your post". It is read-only and never written into your file.

## Install

With [BRAT](https://github.com/TfTHacker/obsidian42-brat): install BRAT, run
"BRAT: Add a beta plugin for testing", enter `Niche-Knack-Apps/obsidian-notifier`, then
turn on Notifier in **Settings → Community plugins**.

By hand: download `main.js`, `manifest.json` and `styles.css` from the
[latest release](https://github.com/Niche-Knack-Apps/obsidian-notifier/releases/latest)
into `<your vault>/.obsidian/plugins/notifier/`, restart Obsidian, and turn on Notifier
in **Settings → Community plugins**.

Notifier works on desktop and mobile.

## Setup

1. Run a notifier for your site, for example the
   [`notifier`](https://github.com/Niche-Knack-Apps/notifier) server, and copy the key
   from its settings page.
2. In **Settings → Notifier**:
   - **Notifier address**: for example `https://ann.example/notifier`.
   - **Key**: the key from the notifier. Use an https address so it stays private.
   - **Test connection**: shows your site, who writes approvals and how many notices
     are waiting.
   - **Your name**: the author of your comments.
   - **Site address**: for example `https://ann.example/`. Test connection fills it in.
   - **Pages folder**: the vault folder that holds your site's pages, for example
     `site`. Then `https://ann.example/2026/12/14/x.md` is the note
     `site/2026/12/14/x.md`, an address ending in `/` is that folder's `index.md`, and
     an address without an extension also matches `<address>.md`.
   - **Comments folder**: where new comments go inside the pages folder (default
     `comments`), in a folder for each day.
   - **Check every**: how often to look for notices (default 1 minute).
3. Run "Take comments on this note" on each post that takes comments, and publish it.

## What it sends, and where

Notifier uses Obsidian's `requestUrl` and contacts only:

- your notifier, with your key;
- the addresses in a post's `comments` list, to show the conversation;
- the page you ask to comment on or react to, to read its title.

Pages from other sites are read without your key, and at most 512 KiB of each. Their
words are shown with a small, safe Markdown subset built element by element: never as
HTML, links only to http(s) addresses, images as their alt text, and wikilinks and
embeds as plain text, so nothing in another site's page can reach your vault. There is
no telemetry.

## Development

```sh
npm ci
npm run typecheck
npm test
npm run build    # main.js
npm run dev      # rebuild on change
```

To try it, link or copy `main.js`, `manifest.json` and `styles.css` into a test vault's
`.obsidian/plugins/notifier/`.

## Releases

Every merge to `main` runs the type check, the tests and the build. When `VERSION` (kept
equal to the versions in `manifest.json` and `package.json`) is new, the release
workflow publishes `main.js`, `manifest.json` and `styles.css` as a GitHub release tagged
with the bare version, for example `0.1.0`, as Obsidian requires. A pull request whose
version is already released fails its check.

More from Niche-Knack at [nk.tools](https://nk.tools).

## Support

Really believe in this project's potential and want to contribute to its development? [Buy Me a Coffee](https://buymeacoffee.com/nicheknack).

## License

[Apache License 2.0](LICENSE). See [NOTICE](NOTICE).
