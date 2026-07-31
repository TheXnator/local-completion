# Local Completion — Implementation Standards

Read [PLAN.md](PLAN.md) first. It defines scope and non-goals. Do not implement anything listed under Non-goals. Phase 0 is complete — its measured results are in PLAN.md and they are the justification for the latency-related defaults. Do not change `multiline`, `maxTokens`, `prefixLines`/`suffixLines` or the `stop` sequence without re-running `node bench/fim-latency.mjs` and updating those results.

## Prerequisites

- Ollama must be running (`ollama serve`, or the tray app). `curl http://localhost:11434/api/tags` confirms it.
- `granite-code:8b` is the default model and is already pulled locally. It is the only installed model reporting the `insert` (FIM) capability — verify with `POST /api/show`. Do not pull other models without asking.
- The project is **not** under version control. Do not run `git init` or any git command.

## Module layout

Stick to this. Do not invent parallel structures.

```
src/
  extension.ts          activate/deactivate only — wiring, no logic
  config.ts             typed read of workspace settings; single source of truth
  ollama/
    client.ts           HTTP against /api/generate, /api/tags and /api/show
    types.ts            request/response shapes
  completion/
    provider.ts         InlineCompletionItemProvider implementation
    prompt.ts           document + position -> FIM prefix/suffix
    postprocess.ts      fence stripping, prefix/suffix dedupe, truncation
    cache.ts            completion cache
  ui/
    statusBar.ts        status bar item and its states
  lib/                  reusable, project-agnostic helpers
  test/
```

## The `vscode` import boundary

**Only `extension.ts`, `config.ts`, `completion/provider.ts`, and `ui/*` may import `vscode`.**

Everything else — `prompt.ts`, `postprocess.ts`, `cache.ts`, `ollama/*`, `lib/*` — takes plain data (strings, line numbers, config objects), not `TextDocument`/`Position`.

The point is that the interesting logic stays independent of editor state. `postprocess.ts` operating on two strings is something you can reason about and debug in isolation; the same logic reaching into a live `TextDocument` is not. It also keeps the provider honest — it must do the translation from editor types to plain data, which is exactly its job.

If you find yourself wanting `vscode` in one of those modules, the logic is in the wrong place. Extract the data in the provider and pass it down.

## Separation of concerns

- `provider.ts` orchestrates: check enabled → check cache → build prompt → call client → post-process → return item. It should read as that sequence and contain almost no logic of its own.
- `client.ts` knows HTTP and Ollama's wire format. It knows nothing about VSCode, cursors, or debouncing.
- `prompt.ts` knows FIM prompt construction. It does not know how to make HTTP requests.
- `config.ts` is the only place that calls `workspace.getConfiguration`. Everything else receives a typed config object. No scattered `getConfiguration('localCompletion').get('...')` calls — those rot silently when a setting is renamed.

## Avoiding duplication

- Before writing a helper, check `src/lib/` and the module you're in. Grep first.
- Second call site for the same logic → extract to `lib/`. Don't wait for a third.
- No copy-paste between `completion/` and `ollama/`. If both need it, it belongs in `lib/`.
- One definition per concept. Config keys, default values, status bar strings, and error messages each live in exactly one place and get imported.
- No barrel `index.ts` re-export files. They cause import churn and circular dependencies for no benefit.

## Comments

Default to none. The code should say what it does.

- Comment **why**, never **what**. `// abort in-flight request; VSCode cancels aggressively on every keystroke` is useful. `// create an abort controller` is noise.
- No JSDoc on self-explanatory functions. Reserve it for non-obvious contracts and units (`timeoutMs`, `keepAlive` format).
- No section banner comments (`// ===== HELPERS =====`).
- No commented-out code. Delete it.
- No progress or plan markers (`// TODO: phase 4`, `// step 3`). If it's not done, it's not committed.
- Magic numbers get a named constant, not a comment.

## Formatting

- **4-space indentation. Spaces, never tabs.** This is non-negotiable and is the single most common thing to get wrong — do not default to 2 spaces because that's typical in TypeScript projects. It is not what this project uses.
- 4 spaces applies to all `.ts` source. JSON/YAML config files stay at 2.
- `.editorconfig` and `.vscode/settings.json` both enforce this, including `editor.detectIndentation: false` — without that, VSCode infers indentation per-file and silently overrides the setting.
- Some scaffold files (`launch.json`, `tasks.json`) came from the generator with tabs. Do not use them as a style reference, and do not reformat them as a drive-by change.
- Semicolons required, `curly` braces on all blocks, `===` only. ESLint warns on all three.
- When editing an existing file, match its indentation exactly. Never mix indentation styles within a file.

## TypeScript

- `strict` is on. No `any`, no non-null `!` to silence the compiler. If a type is genuinely unknown, use `unknown` and narrow.
- Named exports only. No default exports.
- Type all public function signatures explicitly; let inference handle locals.
- Prefer plain functions and small modules. Introduce a class only when there is real instance state to hold (the cache, the status bar, the client).

## Error handling

- The provider must never throw. Any failure returns `undefined` so the editor keeps working.
- `client.ts` returns typed results or throws typed errors; the provider catches and translates them into status bar state.
- Errors go to a single output channel via `lib/logger.ts`. **Never** `window.showErrorMessage` on a per-request failure — the provider fires on every keystroke and you will produce a notification storm.
- Aborted requests are a normal control-flow outcome, not an error. Don't log them at error level.

## Dependencies

- Do not add runtime dependencies. Use global `fetch` and `AbortController` — both are available in the extension host. No `axios`, no `node-fetch`, no LRU package for a ~30-line map.
- Ask before adding any dev dependency.
- The project uses **Yarn 4 with the `node-modules` linker** (`.yarnrc.yml`). Use `yarn`, never `npm install`. PnP was dropped because the VSCode extension host runs under Electron, which discards the `NODE_OPTIONS=--require .pnp.cjs` that PnP depends on — `yarn test` could not load its own runner.
- Do not modify `esbuild.js`, `tsconfig.json`, or `eslint.config.mjs` unless the task is specifically about the build.

## Scope discipline

- Build what the current phase asks for. No speculative abstraction, no config options "for later", no interfaces with one implementation.
- No owner-tracking, polling loops, background timers, or per-document workers. The only timer in this project is the debounce.
- If a task seems to require architecture beyond the phase, flag it before building it.

## Testing

- Everything runs through the existing `yarn test` / `@vscode/test-cli` harness. Do not add a second test runner.
- `postprocess.ts` needs real coverage: fenced output, output duplicating the prefix, output duplicating the suffix, unterminated blocks, empty/whitespace results. This is where the ugly bugs live.
- Cover `prompt.ts` and `cache.ts` too. `client.ts` and the provider need enough to catch wiring mistakes, no more.
- Do not mock the Ollama HTTP layer with elaborate fakes; the client takes a `fetch`-shaped function so tests pass a stub.
- `bench/fim-latency.mjs` is the Phase 0 latency benchmark, kept in-repo and excluded from the package. It is not part of the test suite — run it by hand.

## Verify before you claim

- Run `yarn check-types` and `yarn lint` before reporting a task complete.
- Do not guess VSCode API shapes or Ollama request fields. Check `@types/vscode` or the Ollama API docs. The `suffix` field on `/api/generate` and `InlineCompletionItemProvider` are both verified — anything beyond that, confirm.
- Report failures honestly. "Types pass, one test fails" beats a false all-clear.
