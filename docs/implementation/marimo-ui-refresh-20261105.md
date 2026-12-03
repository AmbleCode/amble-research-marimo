# Notebooks UI refresh — 2026-11-05

Scope: this plugin's client presentation and browser fixture. Existing Amble SDK
alias changes were already present and are preserved. Server, RPC, permissions
and trust gates remain unchanged. No install, activation or daemon restart.

## Retention map

| Existing capability                     | New location                              | Evidence                                           |
| --------------------------------------- | ----------------------------------------- | -------------------------------------------------- |
| Workspace discovery, optional folder    | 1 Find notebook                           | Discovery and scoped-draft browser test            |
| Explicit selection and start            | Radio list; 2 Start                       | Lifecycle browser test                             |
| Owned server state and polling          | List status; 2 Start                      | Pending/error and hidden-polling browser tests     |
| Same-computer acknowledgement and open  | 3 Open                                    | Checkbox/open and late-response browser tests      |
| Stop confirmation and cancellation      | 2 Start, Stop notebook…                   | Kernel warning, Keep running and Stop browser test |
| Phone controls and editor limitation    | All steps; 3 Open                         | Compact browser fixture                            |
| Trusted Python and lifecycle warnings   | Header and lifecycle footer               | Retained visible text; no server change            |
| Safe recovery, missing runtime guidance | Error alert and expanded setup            | Redaction/setup browser tests                      |
| Folder and selection drafts             | Existing scoped draft owner; search added | Workspace-switch browser test                      |
| Discovery bounds/skipped files warning  | Below list                                | Truncated-discovery browser test                   |

Filter matches workspace-relative names and paths without changing selection.
Rows show filenames and folder context; full workspace paths expand on demand.
Controls have visible keyboard focus and 44px targets. Public plugin themes
supply colors but no general button/badge primitive; no private UI imports added.

## Validation ledger

Changed inputs: `client/notebooks.tsx`, `client/styles.ts`,
`client/use-notebooks.ts`, `client/notebook-controls.tsx`,
`client/notebooks.browser.test.mts`, `vitest.browser.config.mts`, and README.
The affected browser fixture, plugin TypeScript and scoped lint/format were marked
NEED VALIDATION before execution; final results below supersede that marker.
No server, protocol or dependency boundary changes.

The Windows heavy-slot launcher is absent (`Test-Path` false). Checks run
sequentially with exact test files and one worker. Root ledger and scrapbook
registration remain with the coordinator: this task limits writes to this subtree.

Commands run from `app`:

- `node node_modules/typescript/bin/tsc -p plugin-examples/research-marimo/tsconfig.json --noEmit`
- `node node_modules/vitest/vitest.mjs run --config plugin-examples/research-marimo/vitest.browser.config.mts plugin-examples/research-marimo/client/notebooks.browser.test.mts --maxWorkers=1 --bail=1`
- `npm run lint -- --format=unix` and `npm run format:files --` with only the changed client/config paths; final scoped format check also includes README and this record.

| Attempt, in order                                         | Result and duration                                                                                                                                                                                                          |
| --------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Initial plugin types                                      | PASS, 2.55s                                                                                                                                                                                                                  |
| Initial scoped formatting                                 | PASS, 1.47s                                                                                                                                                                                                                  |
| Browser 1                                                 | FAIL before import, Vite dependency re-optimization/reload; 5.53s, zero tests. Added the reported dependencies to this plugin's existing browser config and fixed its worker count to one                                    |
| Browser 2                                                 | FAIL, 1 pass/1 failure before bail; 7.52s. Installed React Native web ignores the old checked-state prop. Added supported ARIA checked/expanded/disabled props; retained Enter selection and tested keyboard behavior        |
| Browser 3                                                 | PASS 4/4, 7.34s; superseded after focus, text and keyboard changes                                                                                                                                                           |
| Intermediate plugin types                                 | PASS, invocation exceeded 10s; completion wait confirmed exit 0                                                                                                                                                              |
| Scoped lint 1 and 2                                       | FAIL 28 findings (1.56s), then FAIL 5 (0.86s). Replaced nested render branches, memoized handlers and extracted presentation/control derivations without suppressions                                                        |
| Scoped lint 3                                             | PASS, 0.92s                                                                                                                                                                                                                  |
| Scoped formatting and plugin types after keyboard changes | PASS, 1.53s / 6.29s                                                                                                                                                                                                          |
| Scoped lint 4; browser 4                                  | PASS, 0.86s; PASS 4/4, 25.43s. Browser body 6.51s. Added Arrow/Home/Space, retained filter draft, full-path and 200% text checks                                                                                             |
| First UI detector                                         | PASS, empty findings, 0.41s; superseded for extracted controls                                                                                                                                                               |
| Formatting after control extraction                       | FAIL, 1.04s: Windows transient mapped-file lock on browser test. No foreign process stopped; retried that file only                                                                                                          |
| Scoped lint 5; plugin types                               | PASS, 0.97s / 3.47s                                                                                                                                                                                                          |
| Format retry; browser 5                                   | PASS, 1.68s; PASS 4/4, 22.49s (body 6.03s)                                                                                                                                                                                   |
| Final pending-start selection correction                  | Start path stays bound to the original request while another result is selected; assertion added                                                                                                                             |
| Final formatting; lint; plugin types                      | PASS, formatter body 0.37s; lint invocation 9.92s; types 6.37s                                                                                                                                                               |
| Browser 6                                                 | PASS 4/4, 16.18s (body 6.29s), one worker. Superseded for capture viewport below                                                                                                                                             |
| Final browser 7                                           | **PASS 4/4**, 7.77s (body 6.31s), one worker. Outer browser viewport prevents Vitest shrinking full-panel captures; final images retain 900px desktop, 360px compact and 296px enlarged-text widths. All six inspected again |

Final fixture coverage includes discovery/selection without execution; explicit
start and request identity; pending/running/error/unavailable states; sanitized
missing-tool and generic errors; precise setup commands without installation;
start/open disabling; acknowledgement; stop warning, cancellation and execution;
folder/selection/search drafts across workspace changes; filtered-empty and
discovery-empty states; truncated discovery; off-folder owned process controls;
keyboard navigation/focus; 320px light UI with doubled text and expanded long
paths; no phone Open even with an unexpected navigation callback; late-open
fences on workspace switch and hide; and hidden polling pause.

Final closeout: scoped formatting check PASS for all nine changed text/receipt
paths (1.54s); UI detector PASS with no findings after control extraction;
`git diff --check` PASS. Final source hashes are in the capture receipt.

Screenshots under `client/screenshots` are **Chromium browser fixtures with mocked
RPC**, actual plugin components/SDK contexts, React Native web, and Amble theme
colors. The captures include desktop and compact running views, generic error,
empty discovery, missing-tool setup, and compact light enlarged text. They were
visually inspected. `capture-receipt.json` records final source/image hashes and
image sizes for the coordinator's scrapbook registration. Historical upstream
editor captures are unchanged.

Not verified: installed Amble plugin-to-process integration, real Python/marimo
execution in this pass, physical phones, native store loading, other operating
systems, or remote editor delivery (still unsupported). No full suite, packaging,
installation, catalogue change, source application to the add-on, commit or daemon
restart. The unrelated legacy product-context finding from the UI skill was left
unchanged; `impeccable init` owns any later context refresh.
