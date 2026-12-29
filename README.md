# agent-relay-backlog

A local, read-only web viewer for the `.agent-relay` data that
[agent-relay](https://github.com/tranthethang/agent-relay) writes. It manages several projects and
shows one at a time: runs, plans, task reports, reviews, distilled knowledge, brainstorms, stats, and
search.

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

Search reads titles, slugs, plans, task reports, review findings, distilled knowledge, and brainstorm
notes with their open questions. It ignores case and Vietnamese marks. A result must hold every word.

| Type                  | To find                                     |
| --------------------- | ------------------------------------------- |
| `close gate`          | Both words, in any order.                   |
| `"close gate"`        | The exact phrase.                           |
| `close -gate`         | `close`, but not `gate`.                    |
| `--no-verify`         | A command flag, as it is written.           |
| `20261216`            | The runs and brainstorms of a day.          |

When nothing matches a plain-word query exactly, search falls back to approximate matching for typing
errors (one-letter edits or swapped adjacent letters) and marks the results as approximate. Queries
with `"phrases"`, `-word`, or `--flag` stay exact and do not use the fallback.

The search page shows the best match first, or the newest or oldest. It can show only titles, plans,
reports, reviews, knowledge, or brainstorm notes.

## Runs

Runs that still need work come first, then the others by month. Each run shows its relay track: green
for a stage that is done, yellow for the current stage, and grey for a run that was abandoned.

Select a column head to sort by it. Select it again for the other direction, and once more for the usual
order. A phone has a sort menu in its place. The brainstorm list also has a filter and a sort menu. The
filters and the sort are in the address, so a link keeps them.

A run page starts with the same track. Select a stage to go to it. Tasks are collapsed, except the ones
in progress.

A run with distilled knowledge in `90-distill/knowledge/` has a **Knowledge** section after the
reviews. Each item shows its type, origin, text, scope, and evidence. The viewer does not show
`90-distill/manifest.json`.

A run page shows these times:

- **Stage time**: the times of the run's stages, added together. Each stage also shows its own time.
- **Calendar time**: from the first event of the run to the last one.
- The time of each task. A task over 60 minutes has the words **Over 60 min**. A task in progress counts
  up and is marked as running.

The **Timeline** draws each stage and task as a bar on one time axis. A wait of more than 30 minutes in
which no stage or task runs is shortened, and the break shows its real length. Point at a bar, or move
to it with Tab, to see its start, end, and time. A task bar opens its task.

An open task shows its size: **Planned files**, **Files outside the plan**, and **Time**.

The Tasks section starts with a graph of the task dependencies. An arrow goes from a task to each task
that depends on it. The graph is hidden when it says no more than the list: with fewer than two tasks,
with tasks in one straight chain, or without any dependency. It is also hidden when the dependencies
form a loop.

| Key                  | Action                                                   |
| -------------------- | -------------------------------------------------------- |
| `⌘K` or `Ctrl+K`     | Find a run, a brainstorm, or a text, or switch projects. |
| `/`                  | Go to the text filter of the page.                       |

## Stats

The **Stats** page adds up the runs of one project:

- **Stage time**: the stage times of all runs, added together.
- **Calendar time**: from the first event of the project to the last one.
- The count, median, p90, mean, and longest time of a task, of each stage, and of a run. Only finished
  tasks and stages count.
- The tasks over 60 minutes, longest first. Each one links to its task.
- The runs of each month, and the findings of each severity with the number that are open.

## Limits

- Read-only. It does not approve, close, or edit a run.
- Local only. It listens on `127.0.0.1` and rejects requests for another host.
- No memory features: no recall, memory graph, or context hooks.
- A time is elapsed time, not working time, and can include a pause. A run without `events.jsonl` has
  no times.
- One project at a time. There is no view across projects.
- A file over 2 MB is not shown. Search shows at most 500 results.

## License

[GPL-3.0](LICENSE). The idea of a local web view over files in a repository comes from
[Backlog.md](https://github.com/MrLesk/Backlog.md). No Backlog.md code is included.
