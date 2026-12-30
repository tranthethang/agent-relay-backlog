# agent-relay-backlog

> A local, read-only web viewer for `.agent-relay` data written by [agent-relay](https://github.com/tranthethang/agent-relay).

![agent-relay-backlog cover: runs, timeline, search, and stats over .agent-relay files](assets/screenshot.jpg)

Use it to browse runs, plans, task reports, reviews, distilled knowledge, brainstorms, stats, and search results in one browser window.

## Overview

Raw `.agent-relay` folders split one run across JSON files, Markdown plans, task reports, reviews, and an event log. Reading them in a terminal or file tree gets slow once you track more than a few runs. `atry-backlog` reads those files directly, watches them for changes, and renders them locally on `127.0.0.1`.

### Key features

- **Multi-project switcher.** Register several projects and open each one at its own URL (`/p/<id>`).
- **Live updates.** Pages refresh automatically when files inside `.agent-relay` change.
- **Run views.** Follow the relay track, stage and task timings, timeline bars, dependency graphs, and distilled knowledge.
- **Full-text search.** Search across titles, slugs, plans, task reports, review findings, knowledge items, and brainstorm notes.
- **Project stats.** Review stage time, calendar time, medians, p90 values, long tasks, monthly volume, and review findings.
- **Vietnamese translation.** Read plans, reports, reviews, knowledge, and brainstorm notes in Vietnamese. Desktop Chrome translates them on your computer.
- **Strict read-only access.** The server never edits a registered project and never calls the `atry` CLI.

### Who it is for

This viewer fits developers who run `agent-relay` workflows. It shows history, timings, and review findings without editing files on disk.

Do not use it if you need to approve, close, or edit runs. Do not use it for memory recall, a memory graph, or context hooks. It shows one project at a time and serves local requests only.

## Quick Start

### Prerequisites

Install Node.js 22 or newer.

### Install

Run the latest release with `npx`:

```sh
npx @tranthethang/agent-relay-backlog
```

Or install it globally:

```sh
npm install -g @tranthethang/agent-relay-backlog
atry-backlog
```

To run from a source clone instead:

```sh
npm ci
npm run build
node dist/cli.js
```

### Run your first view

Start the server in your terminal. You will see:

```text
atry-backlog is running at http://127.0.0.1:4747/
```

Your browser opens automatically. Stop the server with Ctrl+C.

Without `--port`, the CLI binds to port `4747`, or the next free port up to `4766`.

## Usage

### CLI flags

| Flag         | Action                                   |
| ------------ | ---------------------------------------- |
| `--port <n>` | Listen on port `n`. Fail when it is busy. |
| `--no-open`  | Start the server without opening a browser. |
| `--help`     | Print help text.                         |
| `--version`  | Print the package version.               |

### Background service (macOS and Linux)

Run `atry-backlog` in the background and start it automatically at login. Install the package globally first — `service install` rejects ephemeral `npx` cache paths:

```sh
npm install -g @tranthethang/agent-relay-backlog
atry-backlog service install
```

Available service commands:

| Command | Action |
| ------- | ------ |
| `atry-backlog service install [--port <n>]` | Write the user service file and start it. Without `--port`, keep the port of the installed service, or use `4747`. Fails if another process holds the port. |
| `atry-backlog service uninstall` | Stop and remove the service file. Keeps `~/.agent-relay/projects.json`. |
| `atry-backlog service start` | Start the installed service. |
| `atry-backlog service stop` | Stop the running service. |
| `atry-backlog service restart` | Restart the service. |
| `atry-backlog service status` | Show installed/running state, PID, URL, service file, and log location. |

Platform files and logs:

- **macOS (`launchd`):** LaunchAgent at `~/Library/LaunchAgents/io.agent-relay.backlog.plist`; stdout and stderr log to `~/.agent-relay/backlog.log`.
- **Linux (`systemd --user`):** Unit file at `~/.config/systemd/user/atry-backlog.service`; view logs with `journalctl --user -u atry-backlog`.

If you upgrade Node.js and the Node binary path changes (for example via `nvm`, `fnm`, or Homebrew), re-run `atry-backlog service install` to update the service file with the new path. The service keeps its port.

### Manage projects

Open the project menu in the header. Select **Add project**, then enter a name and the absolute path to a project directory.

Use the same menu to switch projects or select **Edit project**. Each project loads at `/p/<id>`, so you can view two projects side by side in separate tabs. Select **Remove from list** to unregister a project without deleting any file on disk.

The viewer stores your project list in `~/.agent-relay/projects.json`. That is the only file the web server writes. If that file cannot be read, the viewer reports the error and refuses to overwrite it.

### Inspect runs, timelines, and knowledge

Active runs appear first, followed by older runs grouped by month. Each row shows its relay track: green for done stages, yellow for the active stage, and grey for abandoned runs.

Select a column header to sort the table. Select it again to reverse the order, and a third time to restore the default. On narrow screens, a sort menu replaces the headers. The brainstorm list also supports filtering and sorting. Filters and sort order stay in the URL, so copied links keep your view.

A run page opens with the same relay track. Select any stage to jump straight to it. Tasks start collapsed, except tasks in progress. When a run has a waived review or a close reason in `events.jsonl`, the header shows it as plain text (`Review waived: …` or `Closed with a note: …`). Each review section also displays its test result (`Tests passed`, `Tests failed (exit N)` with duration, or `No test command`), and a review cell in the relay track flags **Tests failed** when its last review failed tests.

If a run has distilled knowledge under `90-distill/knowledge/`, a **Knowledge** section appears after the reviews. Each item shows its type, origin, text, scope, and evidence. The viewer ignores `90-distill/manifest.json`.

Each run page displays these elapsed times from `events.jsonl`:

- **Stage time:** the sum of each stage's durations. Each stage also shows its own time, and a running stage counts up live in the relay track.
- **Calendar time:** the span from the first event of the run to the last.
- **Task time:** the elapsed time per task. Tasks over 60 minutes carry an **Over 60 min** label. Tasks in progress count up live.

The **Timeline** plots stages and tasks on one responsive time axis with local-time labels and a legend listing only the bar colors present (`Stage`, `Task`, `Running`, `Not finished`). Idle gaps longer than 30 minutes collapse into a break showing the real gap length. If an active run has had no new event for more than 24 hours, the header shows **No activity since** with the last event time, open tasks show **No data**, and open timeline bars stop at the last event instead of ticking. Hover over a bar or focus it with Tab to inspect its start, end, and duration. Select a task bar to open that task.

Open tasks also display their size: **Planned files**, **Files outside the plan**, and **Time**.

The Tasks section starts with a dependency graph when it adds information. Arrows run from each task to the tasks that depend on it. The graph stays hidden with fewer than two tasks or no dependencies. It also hides straight chains and dependency loops.

### Search

Search reads titles, slugs, plans, task reports, review findings, distilled knowledge, and brainstorm notes with their open questions. It ignores letter case and Vietnamese diacritics. Every word in a query must match.

| Query          | Result                                  |
| -------------- | --------------------------------------- |
| `close gate`   | Both words, in any order.               |
| `"close gate"` | The exact phrase.                       |
| `close -gate`  | Matches `close`, excludes `gate`.       |
| `--no-verify`  | The command flag as written.            |
| `20261216`     | Runs and brainstorms from that date.    |

When an exact plain-word query finds nothing, search falls back to approximate matching for typing errors. It handles single-letter edits and swapped adjacent letters, then labels those hits as approximate. Queries with `"phrases"`, `-word`, or `--flag` stay exact.

Sort search results by best match, newest, or oldest. Filter by scope to see only titles, plans, reports, reviews, knowledge, or brainstorm notes.

### Stats

The **Stats** page aggregates one project's runs:

- **Stage time:** the sum of stage times across all runs.
- **Calendar time:** the span from the project's first event to its last.
- **Distributions:** count, median, p90, mean, and max time for tasks, stages, and runs. Only finished items count.
- **Long tasks:** tasks over 60 minutes, sorted longest first, with links back to each task.
- **Volume and reviews:** runs per month and review findings grouped by severity, showing how many were open when each review round recorded them (each round counts by itself).

### Translate to Vietnamese

Translation is off by default. It needs desktop Chrome 138 or newer, because it uses the Translator API built into Chrome. The menu does not appear in a browser that cannot translate English to Vietnamese.

Select the language icon in the header, then **Vietnamese**. The first time, Chrome downloads a language pack. The download can take some seconds to start and some minutes to finish, and the header shows a busy sign, then the progress. The original text appears first, and each paragraph changes when its translation is ready. Select **Original** to go back.

The viewer translates only text that no agent is still changing:

- **Runs in progress:** the content of completed stages. The other stages keep the original text and show **Translated when the stage is completed**. A stage that starts again returns to the original text until it completes.
- **Closed and abandoned runs:** all plans, reports, review notes, and knowledge.
- **Brainstorm notes:** always.

Code stays as it is. A paragraph that Chrome cannot translate without losing a code name or link also keeps the original text.

Chrome translates on your computer, so the text does not leave it. The viewer keeps the translations in the browser (IndexedDB) and writes no file. This cache belongs to one Chrome profile and one port, so a different port starts with an empty cache. Select **Clear translations** in the same menu to delete it.

### Keyboard shortcuts

| Key              | Action                                                   |
| ---------------- | -------------------------------------------------------- |
| `⌘K` or `Ctrl+K` | Find a run, brainstorm, or text, or switch projects.     |
| `/`              | Jump to the text filter on the current page.             |

## Project Structure

```text
src/cli.ts            CLI flags, port binding, browser opener
src/server/           HTTP server, registry, reader, search, fuzzy fallback, timing, stats, file watcher
src/shared/           Shared API types and search query parser
src/web/              React + Vite frontend using Tailwind and shadcn/ui (Base UI)
test/                 Vitest suites and .agent-relay fixtures
scripts/              Tarball smoke test and release version script
```

All project reads pass through `src/server/reader.ts`, which keeps every resolved path inside `.agent-relay`. For architecture rules and contributor notes meant for AI agents, see [AGENTS.md](AGENTS.md).

## Development

Run the type check, build, tests, and package smoke test:

```sh
npm run check          # Type check with tsc
npm run build          # Bundle server into dist/ and web app into dist/web/
npm test               # Build, then run Vitest
node scripts/smoke.mjs # Pack and verify the tarball after a build
```

Keep bundled libraries in `devDependencies`. Follow the security and color token rules documented in [AGENTS.md](AGENTS.md).

## Troubleshooting

| Problem | Solution |
| ------- | -------- |
| Port `4747` is busy | Omit `--port` so the CLI tries ports up to `4766`, or pass a free port with `--port <n>`. |
| Browser does not open | Copy the printed `http://127.0.0.1:<port>/` URL into your browser, or run with `--no-open`. |
| `~/.agent-relay/projects.json` fails to load | Check the file for invalid JSON or permissions. The viewer leaves it untouched until you fix or replace it. |
| A run shows no times | Confirm the run folder contains a readable `events.jsonl`. |
| The header has no translation menu | Use desktop Chrome 138 or newer, and open the `http://127.0.0.1:<port>/` URL. |
| A file is missing from a run | Check if the file exceeds the 2 MB limit or has an unreadable format. |
| A project directory is moved or deleted | When the live event stream closes, the open page reloads the project list and shows **The directory does not exist** without a page refresh. Edit or remove the project from the header menu, or reload after restoring the directory. |

## Known Limits

- Read-only. It never approves, closes, or edits a run.
- Local only. It listens on `127.0.0.1` and rejects requests for other hosts.
- Times measure elapsed wall time, not active working time, so pauses count.
- One project shows at a time, with no cross-project view.
- Translation goes from English to Vietnamese only, and covers Markdown content only. Titles, task names, findings, open questions, and the interface keep their original text. Search uses the original text.
- Files larger than 2 MB are skipped. Search returns at most 500 results.

## License

[GPL-3.0](LICENSE). The published package includes `dist/THIRD_PARTY_NOTICES.md` with license notices for all bundled libraries and fonts. The idea of a local web viewer over repository files comes from [Backlog.md](https://github.com/MrLesk/Backlog.md). No Backlog.md code is included.
