# Changelog

All notable changes to Notifier. Format: [Keep a Changelog](https://keepachangelog.com/), versions per SemVer.

## [0.1.4] - 2026-12-15

- On Obsidian 1.13 and later, the plugin's settings show in settings search, in Obsidian's grouped style. Earlier versions show the same settings as before.
- Test connection no longer redraws the settings tab: it updates its own line, and fills in Site address when that is empty.

## [0.1.3] - 2026-12-15

- Needs Obsidian 1.7.2 or later, the first version with everything the plugin uses.
- The "Take comments on this note" command's ID is now `take-comments`. A hotkey you set for it needs setting again.
- Release files carry GitHub build provenance: `gh attestation verify main.js --repo Niche-Knack-Apps/obsidian-notifier`.
- The README says which servers the plugin works with today, and that other Webmention servers are planned.

## [0.1.2] - 2026-12-15

- A Support link to [Liberapay](https://liberapay.com/nicheknack) in the plugin list.

## [0.1.1] - 2026-12-15

- The conversation box under a note is headed "Comments: not part of your post", since it also shows your own answers.

## [0.1.0] - 2026-12-15

First release, for notifiers that follow SPEC.md 0.1.

### Added
- Settings for the notifier address and key, with a connection test showing the site, who writes approvals and how many notices are waiting; your name, site address, pages folder, comments folder and check interval.
- The Notifier panel: notices waiting for a decision with Approve and Deny (Dismiss for answers to your comments), a link to each source, and approvals not written yet. Checks on start and on an interval, waiting longer while the notifier can't be reached. Status bar count on desktop.
- Writing approvals into posts' `comments` front matter when the notifier leaves that to Obsidian, from both the panel and email approvals. Applying an approval twice changes nothing.
- Commands: "New comment on a page…", "React to a page…", "Take comments on this note", "Send notices for this note", "Open notices", "Check for notices now".
- The conversation under each post with a `comments` list, in editing and reading view, rebuilt as SPEC.md §3 describes and shown in its own read-only box with a safe Markdown subset.
