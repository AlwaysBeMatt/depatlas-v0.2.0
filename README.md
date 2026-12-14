# DepAtlas

**See your codebase's hidden wiring — circular dependencies, orphans, and hubs, right in your browser.**

![License: MIT](https://img.shields.io/badge/license-MIT-green.svg)
![Tests](https://img.shields.io/badge/tests-27%20passing-brightgreen.svg)
![No backend](https://img.shields.io/badge/backend-none-blue.svg)
![100% client-side](https://img.shields.io/badge/privacy-100%25%20client--side-purple.svg)

DepAtlas turns a JavaScript/TypeScript project into an **interactive
dependency map** — directly in the browser, with zero installation and zero
uploads. Open your project folder (or paste your files), and DepAtlas reads
the import statements, builds the dependency graph, and shows you:

- 🔁 **Circular dependencies** — files that import each other in a loop
- 👻 **Orphan files** — files nothing imports and that import nothing
- 🕸️ **Hub files** — the most connected file, where changes ripple furthest
- ❓ **Unresolved imports** — import targets that don't exist in the project
- 📦 **External packages** — every npm package the project depends on
- 💯 A **health score** (0–100) with a transparent, explainable formula

Every finding is explained in plain language, and the full report exports as
**Markdown** (ready to paste into a pull request) or **JSON** (for tooling).

![DepAtlas dependency map preview](docs/preview.svg)

> The preview above is generated from DepAtlas's own analysis engine using the
> built-in "Circular mess" sample — the same numbers the app shows.

---

## Why DepAtlas?

Existing tools are excellent, but heavy for a quick look:

| Tool | Strength | Friction |
| --- | --- | --- |
| [madge](https://github.com/pahen/madge) | Circular detection + graph images | CLI — install and run inside your repo, static output |
| [dependency-cruiser](https://github.com/sverweij/dependency-cruiser) | Rule validation, DOT/SVG output | Configuration-heavy, built for enforcement, not exploration |
| Nx dep graph | Interactive and polished | Locked to the Nx/monorepo ecosystem |

DepAtlas fills the gap: **open folder → map in ten seconds**. Nothing is sent
to a server, so it is safe to use on private or work code. Insights are
translated into human language ("these files import each other in a loop —
extract the shared code into its own module"), and the report exports cleanly
into a PR description.

---

## Features in detail

### 📁 1. Open a whole project folder

The fastest way in: click **Open project folder**, pick your project root,
and DepAtlas reads the JS/TS source files itself — no copying, no pasting,
no build step.

- **Smart filtering.** Only real source files are read:
  `.js`, `.jsx`, `.ts`, `.tsx`, `.mjs`, `.cjs`, `.mts`, `.cts`.
- **Ignored folders are never read:** `node_modules`, `.git`, `dist`,
  `build`, `out`, `coverage`, `.next`, `.nuxt`, `.turbo`, `.cache`,
  `vendor`, `__pycache__` — plus any hidden directory (`.anything`).
  On Chromium browsers these folders aren't even enumerated.
- **Generated code is skipped:** minified files (`*.min.js`) and files over
  **1 MiB** are treated as build output, not hand-written source.
- **Sane limits:** at most **2,000 source files** are analysed, so pointing
  DepAtlas at a huge monorepo root can't freeze the tab.
- **Nothing is dropped silently.** After reading, a summary line reports
  exactly what happened, e.g. *"📁 my-project: analysed 84 source files;
  skipped 312 files (290 in ignored folders, 18 not JS/TS source, 4 over
  1 MiB)."*
- **The read files stay editable.** What was read is shown in the input box,
  so you can tweak it and redraw with **Draw my map**.
- **Browser support:** Chromium uses the File System Access API
  (`showDirectoryPicker`); Firefox and Safari fall back to a
  `webkitdirectory` folder picker with the same filtering applied.

### ✍️ 2. Paste files manually

No folder access, or just sketching an architecture? Paste files into the
input box, one `// file:` header per file, followed by its import lines
(the rest of the file can be omitted):

```text
// file: src/app.js
import { api } from './api.js';
import React from 'react';

// file: src/api.js
import { formatPrice } from './utils/format';   // extensionless works
export const api = {};
```

A shorthand is also accepted for quick sketches:

```text
src/a.js -> src/b.js, src/c.js
src/b.js -> src/c.js
```

You can also **upload a `.txt` / `.md` file** containing the same format.

### 🎛️ 3. Three built-in samples

Try DepAtlas before giving it anything — one click each:

- **⚠ Circular mess** — an `api.js ↔ store.js` loop plus an orphaned legacy
  banner (this sample loads automatically on first visit).
- **✓ Clean architecture** — a layered app with no cycles: the "good" shape.
- **🛒 Small web shop** — a React-flavoured project with external packages
  (`react`, `zustand`, `axios`).

### 🗺️ 4. Interactive layered dependency map

The graph is drawn as an SVG map in layers: **entry points on the left**
(files nothing imports — where execution starts), **foundations on the
right** (files everything depends on). Layer depth is the longest dependency
path, computed over the cycle-condensed graph, so even cyclic projects get a
readable layout.

- Every node shows the file name, its folder, and its connection counts
  (↓ imports, ↑ imported-by).
- Colour-coded by status, with a legend: **entry point**, **normal file**,
  **in a cycle** (rose), **orphan** (amber).
- **Click any file** to highlight what it imports (cyan) and what imports
  it (violet); everything unrelated dims. Click again to clear.
- Nodes are keyboard-focusable — Tab to a file, Enter/Space to select it.
- Self-imports (`a.js` importing itself) are drawn as a loop on the node.

### 🔍 5. File search

Press **`/`** anywhere (outside the input box) to jump to the search field.
Typing filters the map live — non-matching files dim — **Enter** selects the
first match and opens it in the inspector, **Esc** clears.

### 🧭 6. Inspector panel

Selecting a file opens the inspector with:

- Its full path and status badges (**in a cycle**, **entry point**,
  **orphan**, **biggest hub**).
- **Imports (n)** — every project file it depends on.
- **Imported by (n)** — every project file that depends on it.
- Both lists are **clickable**, so you can walk the graph file by file.
- If the file is part of a cycle, a hint explains how to break the loop:
  extract the shared code into its own module.

### 🔁 7. Circular dependency detection

Cycles are found with **Tarjan's strongly-connected-components (SCC)
algorithm** — the same class of algorithm compilers use — not naive
path-walking. That means:

- A **diamond** (`a → b, a → c, b → d, c → d`) is correctly *not* a cycle.
- Two separate cycles joined by a bridge stay **two** cycles, not one blob.
- **Self-imports** are flagged as one-file cycles.
- Each cycle gets an insight card naming the files in the loop and how to
  break it (extract shared code, or inject the dependency instead of
  importing it).

### 👻 8. Orphan & entry-point detection

- **Orphan** = truly disconnected: nothing imports it *and* it imports
  nothing at all. A dead-code candidate — the insight card reminds you to
  check git history before deleting, since it might be loaded dynamically.
- **Entry point** = nothing imports it, but it imports other files — where
  the app starts. Files that import *only* npm packages are correctly
  treated as entry points, not orphans.

### 🕸️ 9. Hub analysis

DepAtlas ranks files by total connections (imports + imported-by) and calls
out the **most connected file**: *"Changes here ripple the furthest — it
deserves the best tests and the most careful reviews."* Useful for deciding
where refactoring or test coverage pays off first.

### ❓ 10. Unresolved import reporting

If a relative import points at a file that isn't in the project, it's
reported — **never silently guessed**. Path aliases (`@/components/Button`)
are reported the same way, so you can see exactly which imports DepAtlas
couldn't follow and why.

### 📦 11. External package inventory

Bare specifiers (`react`, `axios`, `@scope/pkg`) are collected separately
from your own files, with scoped packages normalised to `@scope/pkg`. One
glance tells you the project's real third-party surface.

### 💯 12. Explainable health score

A 0–100 score with a formula you can verify by hand — no black box:

```text
score = 100 − 18 × (circular dependencies)
            −  6 × (unresolved imports)
            −  4 × (orphan files)        (clamped to 0–100)
```

Cycles hurt most because they block isolated testing and refactoring;
unresolved imports next; orphans least. The stat cards at the top show the
score alongside file count, dependency edges, cycles, orphans, external
packages and unresolved imports.

### 📤 13. Exportable reports

- **Export Markdown** — a `depatlas-report.md` with the health score,
  counts, cycles, orphans, hubs, external packages and unresolved imports.
  Paste it straight into a pull request or your README.
- **Export JSON** — the full analysis result (`depatlas-report.json`):
  nodes, edges, cycles, orphans, entry points, hubs, layers and stats, for
  scripts and other tooling.

### 🔒 14. 100% client-side & private

No backend, no API keys, no tracking, no uploads. Parsing and analysis run
entirely in your browser tab — your code never leaves the page. That makes
DepAtlas safe for private, client, or work codebases.

### ⚡ 15. Fast, dependency-free engine

The whole analysis engine is one pure, framework-free file
([`src/graph.js`](src/graph.js)) with **zero runtime dependencies**. The
test suite includes a 500-file graph with a cycle that analyses in well
under a second.

---

## Quick start

No build step, no dependencies to install:

```bash
git clone https://github.com/<your-username>/depatlas.git
cd depatlas
# open index.html in your browser — or serve it:
npx serve .
```

Then either:

1. Click **Open project folder** and pick any JS/TS project, or
2. Click **⚠ Circular mess** and watch the `api.js ↔ store.js` loop light
   up in rose, or
3. Paste your own files and click **Draw my map**.

---

## Import syntax understood

DepAtlas reads all the common ways JS/TS files reference each other:

| Syntax | Example |
| --- | --- |
| ES import | `import { api } from './api.js';` |
| Side-effect import | `import './styles.css';` |
| Re-export | `export { Button } from './Button.jsx';` |
| CommonJS | `const store = require('./store');` |
| Dynamic import | `const page = await import('./pages/Home.js');` |
| Multi-line import | `import {\n  a,\n  b\n} from './lib.js';` |

Details that keep the graph honest:

- **Commented-out imports are ignored** — line comments, block comments,
  and import-looking text inside string literals never create edges.
- **Duplicate imports collapse** into a single edge.
- **Relative resolution** tries the path as-is, then with extensions
  (`.js .mjs .cjs .ts .tsx .jsx .mts .cts .json .css`), then as a folder
  with an `index.*` file — so `./utils/format` and `./components` both work.
- **Path normalisation** collapses `.` / `..` segments and Windows
  backslashes.

---

## How it works

```text
folder / paste / upload ──▶ parser ──▶ resolver ──▶ graph ──▶ Tarjan SCC ──▶ insights + layered layout
                            (graph.js)   (extensions,   (nodes,   (cycles,        (health score,
                                          index files)   edges)    orphans, hubs)  Markdown/JSON)
```

The entire engine lives in [`src/graph.js`](src/graph.js) as pure functions.
The same file runs in the browser (`window.DepAtlas`) and in Node
(`require`), so **the code that ships is the code the tests cover**. The UI
in [`src/app.js`](src/app.js) only renders what the engine returns.

---

## Testing

```bash
npm test        # node --test — zero dependencies to install
```

**27 tests** cover path normalisation, every import syntax (including
multi-line `import`/`export … from` clauses), comment and string handling
(imports inside block comments or string literals are not counted),
extension/index resolution, alias reporting, duplicate-edge collapsing,
diamond graphs (no false-positive cycles), two SCCs joined by a bridge,
self-imports, orphans vs. entry points, layer ordering, empty input,
Markdown export, a 500-file graph analysed in under a second, and a
20,000-file dependency chain analysed without a stack overflow (the Tarjan
pass is iterative). Seven of the tests cover folder-upload file selection:
Windows paths, stripping the picked folder's root segment, ignored folders
(including nested ones), files over 1 MiB and `*.min.*` files skipped and
recorded with a reason, the supported JS/TS extensions, and a folder with
zero source files.

---

## Project structure

```text
depatlas/
├── index.html          # app shell
├── src/
│   ├── graph.js        # parser + resolver + Tarjan SCC + report (pure logic)
│   ├── app.js          # rendering, samples, folder reading, inspector, export
│   └── styles.css      # "night atlas" visual identity
├── tests/
│   ├── graph.test.js          # engine tests
│   ├── folder-upload.test.js  # folder selection tests
│   └── deep-chain.test.js     # 20,000-file chain (27 tests total)
├── docs/
│   └── preview.svg     # engine-generated preview
├── CONTRIBUTING.md
├── CHANGELOG.md
└── LICENSE             # MIT
```

---

## Limitations (honest list)

- **JS/TS only** for now — Python/Go import parsing is on the roadmap.
- **Path aliases** (`@/` → `src/`) are reported as unresolved rather than
  resolved; alias configuration is planned.
- Analysis is **static**: it reads import statements, it doesn't run your
  code. Fully dynamic specifiers (`import(someVariable)`) can't be followed.
- Folder reading caps at **2,000 files / 1 MiB per file** by design.

## Roadmap

- [ ] Path-alias configuration (`@/` → `src/`) instead of only reporting them
- [ ] Drag-and-drop a folder onto the page
- [ ] Export the map as PNG/SVG
- [ ] "Only show cycles" filter for very large graphs
- [ ] Python (`import` / `from … import`) and Go import parsing
- [ ] GitHub Pages live demo

---

## Contributing

Issues and pull requests are welcome — see [CONTRIBUTING.md](CONTRIBUTING.md).
Good first contributions: a new sample project, a parser edge case with a
failing test, or a language parser.

## License

[MIT](LICENSE) © Matthew Raphael Samosir
