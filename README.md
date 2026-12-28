# agent-relay-backlog

A local, read-only web viewer for the `.agent-relay` data that
[agent-relay](https://github.com/tranthethang/agent-relay) writes. It manages several projects and
shows one at a time: runs, plans, task reports, reviews, brainstorms, and search.

## Install

The package is not on npm until the first release. Until then, run it from a clone:

```sh
npm ci
npm run build
node dist/cli.js
```

After the first release, run it with `npx` or install it:

```sh
npx @tranthethang/agent-relay-backlog
npm install -g @tranthethang/agent-relay-backlog
atry-backlog
```

It needs Node.js 22 or newer.

## Use

`atry-backlog` starts a server on `127.0.0.1` and opens your browser. It runs in the foreground.
Stop it with Ctrl+C.

| Flag         | Meaning                                  |
| ------------ | ---------------------------------------- |
| `--port <n>` | Listen on port `n`. Fail when it is busy. |
| `--no-open`  | Do not open the browser.                 |
| `--help`     | Show the help.                           |
| `--version`  | Show the version.                        |

Without `--port`, it uses port `4747`, or the next free port up to `4766`.

## Projects

Open the project menu in the header. Select **Add project** and give a name and the absolute path of a
project directory. The same menu switches projects and has **Edit project**. Each project has its own address, `/p/<id>`, so two tabs can
show two projects. **Remove from list** takes a project off the list and deletes no file.

The list is stored in `~/.agent-relay/projects.json`. It is the only file the viewer writes. When the
file cannot be read, the viewer says so and does not overwrite it.

The page updates when files in `.agent-relay` change.
## Search

Search reads titles, slugs, plans, task reports, review findings, and brainstorm notes with their open
questions. It ignores case and Vietnamese marks. A result must hold every word.

| Type                  | To find                                     |
| --------------------- | ------------------------------------------- |
| `close gate`          | Both words, in any order.                   |
| `"close gate"`        | The exact phrase.                           |
| `close -gate`         | `close`, but not `gate`.                    |
| `--no-verify`         | A command flag, as it is written.           |
| `20261216`            | The runs and brainstorms of a day.          |

The search page shows the best match first, or the newest or oldest. It can show only titles, plans,
reports, reviews, or brainstorm notes.

## Runs

Runs that still need work come first, then the others by month. Each run shows its relay track: green
for a stage that is done, yellow for the current stage, and grey for a run that was abandoned.

Select a column head to sort by it. Select it again for the other direction, and once more for the usual
order. A phone has a sort menu in its place. The brainstorm list also has a filter and a sort menu. The
filters and the sort are in the address, so a link keeps them.

A run page starts with the same track. Select a stage to go to it. Tasks are collapsed, except the ones
in progress.

| Key                  | Action                                                   |
| -------------------- | -------------------------------------------------------- |
| `⌘K` or `Ctrl+K`     | Find a run, a brainstorm, or a text, or switch projects. |
| `/`                  | Go to the text filter of the page.                       |

## Limits

- Read-only. It does not approve, close, or edit a run.
- Local only. It listens on `127.0.0.1` and rejects requests for another host.
- No memory features: no recall, graph, or context hooks.
- One project at a time. There is no view across projects.
- A file over 2 MB is not shown. Search shows at most 500 results.

## License

[GPL-3.0](LICENSE). The idea of a local web view over files in a repository comes from
[Backlog.md](https://github.com/MrLesk/Backlog.md). No Backlog.md code is included.
