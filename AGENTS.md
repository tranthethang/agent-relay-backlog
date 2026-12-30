# Agent notes

A read-only web viewer for `.agent-relay` data. The command is `atry-backlog`.

## Layout

- `src/cli.ts`: flags and the browser opener.
- `src/server/`: `node:http` server, project registry, reader, search, and file watching.
- `src/server/fuzzy.ts`: MiniSearch fallback for typing errors in search.
- `src/server/timing.ts`: the timing of a run, from its `events.jsonl`.
- `src/server/stats.ts`: the totals over the runs of a project.
- `src/server/service.ts`: background daemon service manager (`launchd` on macOS, `systemd --user` on Linux).
- `src/shared/types.ts`: API response types, used by the server and the web app.
- `src/shared/query.ts`: the search language, used by the server and the web app.
- `src/web/`: React app, built with Vite (`vite.config.ts`). It uses Tailwind and shadcn/ui.
- `src/web/translation/`: translation with the Translator API of Chrome. `engine.ts` holds the state
  and the queue, `cache.ts` the IndexedDB cache, and `rehype.ts` the Markdown plugin.
- `src/web/TranslationMenu.tsx`: the translation menu in the header.
- `src/web/components/ui/`: shadcn/ui components on Base UI (`components.json`).
- `src/web/styles.css`: the colors, as tokens for the light and dark themes.
- `test/`: Vitest tests. Fixtures are in `test/fixtures/agent-relay/`.
- `scripts/notices.mjs`: generates `dist/THIRD_PARTY_NOTICES.md` for all bundled packages and deletes intermediate build metadata.
- `scripts/smoke.mjs`: installs the packed tarball and checks it.
- `scripts/next-version.mjs`: the next release version from git tags.
- `.github/workflows/`: `ci.yml`, `codeql.yml`, and `release.yml`.

## Commands

```sh
npm run check          # type check
npm run build          # server into dist/, web app into dist/web/
npm test               # builds, then runs the tests
node scripts/smoke.mjs # after a build
```

## Rules

- Use the color tokens, never a literal color. `done`, `baton`, and `stopped` show state only.
  Chart bars use `bar-stage` and `bar-task`.
- Stage time follows `atry stats`: from the latest `started` to the next `completed`, added over the
  rounds. Do not add task times to get a run time.
- Keep the content security policy in `index.html`. It blocks inline scripts and style elements, so
  shadcn/ui uses Base UI here, not Radix.
- Never write to a registered project. The web server writes only `~/.agent-relay/projects.json`, while `atry-backlog service` additionally writes the user's OS service definition (`~/Library/LaunchAgents/io.agent-relay.backlog.plist` on macOS or `~/.config/systemd/user/atry-backlog.service` on Linux) and `~/.agent-relay/backlog.log` (macOS).
- Do not call `atry` from the app. Read the files.
- Listen on `127.0.0.1` only.
- Do not enable raw HTML in Markdown.
- Show a translation as a text node only, never as Markdown or HTML.
- Translate the content of a stage only when `isStageCompleted` in `src/web/relay.tsx` allows it.
- Keep translations in the browser only. The server has no part in them.
- While translation is off, do not download, translate, or write to the cache. Only
  `Clear translations` changes the cache then.
- Call `Translator.create()` in the click event, before any `await`. Chrome needs a user action.
- Take a project id and a run or brainstorm name from the browser, never a file path to read.
- Read project files through `src/server/reader.ts`, which keeps every path inside `.agent-relay`.
- Parse run data leniently. Ignore unknown keys, and report an unreadable file with its reason.
- Keep libraries that the build bundles in `devDependencies`. Every bundled package must have a
  license text, or `npm run build` fails.
- An active run is idle after `IDLE_MS` (24 hours without an event). Every place that counts up
  uses the single `isIdle` helper in `src/web/relay.tsx`.
