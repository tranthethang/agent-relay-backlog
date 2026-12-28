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

Select **Add** and give a name and the absolute path of a project directory. Use **Edit** to change
them, and the **Project** list to switch. Each project has its own address, `/p/<id>`, so two tabs can
show two projects. **Remove** takes a project off the list and deletes no file.

The list is stored in `~/.agent-relay/projects.json`. It is the only file the viewer writes. When the
file cannot be read, the viewer says so and does not overwrite it.

The page updates when files in `.agent-relay` change. Search covers run titles and slugs, and the
Markdown files of runs and brainstorms. It ignores case and Vietnamese marks.

## Limits

- Read-only. It does not approve, close, or edit a run.
- Local only. It listens on `127.0.0.1` and rejects requests for another host.
- No memory features: no recall, graph, or context hooks.
- One project at a time. There is no view across projects.
- A file over 2 MB is not shown. Search returns at most 50 results.

## License

[GPL-3.0](LICENSE). The idea of a local web view over files in a repository comes from
[Backlog.md](https://github.com/MrLesk/Backlog.md). No Backlog.md code is included.
