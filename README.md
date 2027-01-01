# marimo notebooks for Amble

This optional directory plugin adds **Notebooks** to an existing workspace and
**Open marimo notebooks** to its Command Center. It discovers existing marimo
`.py` notebooks, starts one trusted notebook per workspace, reports the owned
server's readiness, and stops it with confirmation. The upstream marimo editor
keeps responsibility for notebook editing, widgets, plots, saving and kernel work.

The source package includes its Apache-2.0 `LICENSE` and the
retained foundation notices. Successor package checks, public download and
installed-app acceptance remain pending; on Amble 0.2.10 or newer, Python and marimo arrive when the add-on is installed.

The editor opens in Amble's desktop workspace browser **on the computer running
marimo**. Paired Owner clients, including phones, can discover notebooks and use
start/status/stop controls. The editor has no paired-device transport in this
plugin. A remote daemon's `127.0.0.1` is not the viewing device's loopback. The
desktop opening action requires an explicit same-computer acknowledgement and
does not claim to verify device location. Browser and native phone clients show
the limitation and offer no misleading localhost or external-tab fallback.

## Install deliberately

Use Amble with foundation runtime `0.11.2` and the public optional `AmbleApi.files`
facade. The manifest accepts `>=0.11.2 <0.12.0`; older `0.11.2` hosts without that
facade fail closed with **Update Amble**, rather than reading files through a
different route. The client and daemon both need a compatible plugin runtime.

Amble 0.2.10 or newer downloads a Python with marimo as part of installing this add-on, and it is
used when the computer has none. To use your own packages, prepare Python and marimo yourself with the
[marimo installation guide](https://docs.marimo.io/getting_started/installation/); that one wins.
Your own Python must be an installed executable on the daemon's PATH: `python.exe` on
Windows or `python3` elsewhere. Windows App Execution Aliases are skipped. An
environment's Python can be selected by placing its executable directory first
in that host's PATH before starting Amble. The plugin does not change PATH or
install packages into your Python. `-I` isolates module resolution from the notebook directory.
marimo must support `edit`, `--headless`, `--host`, `--port`, `--token`,
`--token-password-file -`, `--no-sandbox`, and `--skip-update-check`. See the
[current CLI reference](https://docs.marimo.io/cli/#marimo-edit).

Review this source as trusted host code, then use the selected host's existing
plugin management workflow. From this checkout, a Windows directory example is:

```powershell
amble-foundation plugin check C:/work/research-tools-20261016/app/plugin-examples/research-marimo --json
amble-foundation plugin install C:/work/research-tools-20261016/app/plugin-examples/research-marimo
```

Use the absolute source directory on the actual daemon computer. Choose the
existing Settings > Plugins enablement controls after reviewing all configured
plugins. Installation and activation have not been performed by this work.
The plugin has no preparation/build command and needs no additional runtime
JavaScript dependencies beyond the host-provided SDK modules.

## Use the panel

1. Open an existing workspace, then choose **Open marimo notebooks**.
2. Choose an optional workspace-relative folder and **Find notebooks**. Select
   a discovered `.py` notebook. Discovery recognizes the generated `import marimo`
   and `app = marimo.App(...)` markers; it does not import or execute files.
3. Choose **Start selected notebook** to execute trusted Python on the selected
   computer with that account's access. Missing Python/marimo, invalid paths and
   startup failures offer recovery without installing anything.
4. On that same computer's Amble desktop, acknowledge **The selected computer is
   this desktop**, then **Open editor on this desktop**. This opens marimo's real
   editor in a workspace browser, independently of any agent conversation.
5. To stop, choose **Stop notebook…**, review the kernel/unsaved-input effect,
   then **Stop notebook**. **Keep running** cancels that decision.

Closing the panel preserves its owned notebook process. Selection and folder
drafts survive panel close/reopen and workspace switching for this installation's
client lifetime; disabling/reloading the plugin or closing Amble clears those UI
drafts. Notebook source remains project-owned and is never rewritten by the
plugin. Changing the discovery folder does not stop an active notebook. Stop the
current notebook before selecting another to start in the same workspace.
Archiving its workspace, disabling/reloading the plugin or normal plugin teardown
cleans up owned servers. External marimo processes are never discovered or killed.
If the entire daemon is forcibly terminated, inspect OS processes before retrying;
the public subprocess cleanup contract cannot guarantee cleanup after a hard crash.

The panel groups controls into **1 Find notebook**, **2 Start** and **3 Open**.
Search filters discovered notebook names and workspace-relative paths without
changing the selected notebook or executing Python. Rows show each owned server's
status, with the selected notebook's path under Start; **Show full path** reveals
its location on the selected computer. Keyboard users can select with Enter or
Space and move between results with the arrow, Home and End keys. Missing-runtime
errors expand the Python and marimo setup instructions; those commands are for you
to run on the selected computer, and no installation is performed by this panel.

## Authority and boundaries

Generic plugin RPC retains `daemon.manage` and the existing Developer denial.
Pairing, approved-project Developer access and App-only sharing grant no notebook
RPC access. The notebook editor can run arbitrary Python and access the host
account's files, network and configured marimo features. It is not an App-only app
or a Python sandbox, and this plugin provides no Share or public bind action.

Handlers refresh the actual workspace/project identity before use and before
returning discovered data. Project file enumeration and bounded reads use only
the public SDK facade, which delegates to the existing host Explorer gateway.
The launch guard additionally rejects traversal, alternate streams, non-regular
files, hardlinks, and link/junction components beneath the canonical workspace
root, then repeats execution metadata admission immediately before spawning.
Trusted Python execution is not an atomic filesystem sandbox; another local
writer can still change notebook files after validation.

Discovery returns at most 100 notebook names, reads at most 250 candidates/folders,
limits its queue to 100 folders and depth to five, caps each notebook read at
256 KiB, and stops scheduling reads after eight seconds. An individual SDK call
retains its own timeout. Common hidden/generated/environment folders are skipped.
Truncation or skipped/oversized/unavailable files is disclosed; choose a narrower
folder to search further. The process retains at most 20 owned workspace sessions.

Launch uses a fixed Python module argv with `shell: false`, loopback binding and
`--no-sandbox` so inline metadata does not trigger sandbox package installation.
The environment copies only basic executable, OS, home, locale and temporary
directory values, excluding inherited provider credentials and Python injection
variables. Each session gets a random token supplied through stdin. Logs are
drained without retaining notebook output, absolute paths or credentials. Status
contains no token; only explicit Owner **Open** returns the temporary browser
capability URL. The UI never renders or caches that URL, and late opens are
discarded on workspace/host switch, hide or unmount. Do not share the editor URL.

Readiness requires an HTTP response containing the marimo page while its owned
process remains alive. It does not prove a notebook cell, widget, plot or save
succeeded. No existing preview transport/API was suitable in the public plugin
contract; none was invented, imported privately, or weakened to forward editor
assets, WebSockets or tokens to phones.

## Source checks and recorded limits

From `app` in a prepared checkout:

```powershell
node node_modules/typescript/bin/tsc -p plugin-examples/research-marimo/tsconfig.json --noEmit
node node_modules/vitest/vitest.mjs run --config plugin-examples/research-marimo/vitest.config.mts
node node_modules/vitest/vitest.mjs run --config plugin-examples/research-marimo/vitest.browser.config.mts
```

Unit tests exercise gateway-backed discovery, bounds, malformed/traversal paths,
actual temporary filesystem junction/hardlink denials, live workspace identity,
concurrent-start serialization, process ownership, missing-tool recovery, shell-free
argv, secret-free environment, token delivery, archive and disable cleanup.
Chromium uses the actual SDK contexts, React Native web controls and Amble theme at
desktop and compact sizes. It exercises discovery/selection/start/open/stop,
confirmation, folder/selection retention, empty/error states, hidden polling and
late response fencing. Its backend is a fixture; it does not run marimo.

Settled themed captures: [desktop](client/screenshots/desktop.png),
[compact](client/screenshots/compact.png), [error](client/screenshots/error.png).
The [UI refresh record](docs/implementation/marimo-ui-refresh-20261105.md) maps
retained controls and records source-browser validation and remaining limits.
The coordinator's implementation record
and release ledger own all attempts
and exact input-bound validation. No host navigation, permission or shared protocol
implementation was changed in this plugin subtree.

The initial real system Python probe on October 16 found Python 3.14 with no
marimo module, exercising the missing-tool case. An explicitly authorized test
environment was then prepared separately at `app/output/research-marimo-venv`,
with **marimo 0.26.1** pinned from official PyPI metadata. This development setup
does not change the user's Python environment or the plugin's no-install behavior.

The real default process adapter then passed a Chromium smoke against a disposable
notebook: authenticated editor loading, running stale cells, slider interaction
with reactive output, an SVG plot, an edited markdown cell saved to the actual
`.py` file, stop, restart and saved-edit/kernel recovery. The smoke exposed and
fixed marimo's 303 token-to-cookie exchange in readiness detection. It follows
only the fixed loopback root, rejects foreign redirects and login pages, and
bounds response bytes. Captures: [edited notebook](client/screenshots/upstream-edited.png)
and [restarted notebook](client/screenshots/upstream-restarted.png).

To repeat that explicitly prepared development test, run
`node --import tsx plugin-examples/research-marimo/server/live-smoke.mts` from
`app`. It selects only the named development venv, creates a disposable fixture
under `app/output/research-marimo-smoke`, and closes its browser and owned process.
It does not install or enable the plugin in a user host. The venv and fixture are
ignored development outputs; they are not bundled runtime dependencies.

Installed Amble desktop acceptance, the full installed plugin-to-process path,
paired Owner controls on physical devices and other OS Python environments remain
unverified. The upstream Chromium smoke is distinct from an installed Amble
workspace-browser acceptance test. Remote editor delivery remains unsupported.

## Attribution

marimo is an independent upstream project. Its UI and runtime are supplied by the
user's existing installation; this plugin vendors no marimo code or artifacts.
The research record pins its [Apache-2.0 root license](https://github.com/marimo-team/marimo/blob/babdc463b15a02dd86713e7b29d76eca6895c778/LICENSE).
That research snapshot is not an installed runtime version or dependency-closure
review. Any future bundled distribution needs the existing Amble notice and legal
review process.
