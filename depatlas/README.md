# DepAtlas

**See your codebase's hidden wiring — circular dependencies, orphans, and hubs, right in your browser.**

![License: MIT](https://img.shields.io/badge/license-MIT-green.svg)
![Tests](https://img.shields.io/badge/tests-passing-brightgreen.svg)
![No backend](https://img.shields.io/badge/backend-none-blue.svg)

DepAtlas turns your project's files and import statements into an interactive
dependency map — directly in the browser, with zero installation and zero
uploads. It finds **circular dependencies**, **orphan files**, **hub files**
and **unresolved imports**, explains each problem in plain language, and
exports a shareable Markdown/JSON health report for your pull request or README.

![DepAtlas dependency map preview](docs/preview.svg)

> The preview above is generated from DepAtlas's own analysis engine using the
> built-in "Circular mess" sample — the same numbers the app shows.

## Why DepAtlas?

Existing tools are excellent but heavy for a quick look:

| Tool | Strength | Friction |
| --- | --- | --- |
| [madge](https://github.com/pahen/madge) | Circular detection + graph images | CLI, install + run inside your repo, static output |
| [dependency-cruiser](https://github.com/sverweij/dependency-cruiser) | Rule validation, DOT/SVG output | Configuration-heavy, built for enforcement, not exploration |
| Nx dep graph | Interactive and polished | Locked to the Nx/monorepo ecosystem |

DepAtlas fills the gap: **paste → map in ten seconds**. Nothing is sent to a
server, so it is safe to use on private code. Insights are translated into
human language ("these files import each other in a loop — extract the shared
code"), and the report exports cleanly into a PR description.

## Features

- 🗺️ **Interactive layered map** — entry points on the left, foundations on
  the right; click any file to highlight what it imports (cyan) and what
  imports it (violet).
- 🔁 **Circular dependency detection** using Tarjan's strongly-connected-
  components algorithm, including self-imports.
- 👻 **Orphan detection** — files nothing imports and that import nothing
  (files importing only npm packages are correctly treated as entry points).
- 🕸️ **Hub analysis** — the most connected file, where changes ripple furthest.
- ❓ **Unresolved import reporting** — missing files and path aliases (`@/…`)
  are reported, never silently guessed.
- 📦 **External package inventory** — bare specifiers (`react`, `@scope/pkg`)
  are collected separately from your own files.
- 💯 **Explainable health score** (0–100): cycles hurt most, then unresolved
  imports, then orphans.
- 📂 **Open a project folder** — pick your project folder and DepAtlas
  reads the JS/TS files inside it, no manual `// file:` blocks needed.
- 📤 **Export** the full report as Markdown or JSON.
- 🎛️ **Three built-in samples** (circular mess, clean architecture, small web
  shop) plus `.txt` upload — try it before pasting anything.
- 🔒 **100% client-side.** No backend, no API keys, no tracking.

## Quick start

No build step, no dependencies:

```bash
git clone https://github.com/<your-username>/depatlas.git
cd depatlas
# open index.html in your browser — or serve it:
npx serve .
```

Then click **Open project folder** and pick your own project — or click
**⚠ Circular mess** and watch the `api.js ↔ store.js` loop light up in rose.

## Input format

### Open a project folder (recommended)

Click **Open project folder** and pick your project folder. DepAtlas reads
the JavaScript/TypeScript files inside it directly in your browser —
nothing is uploaded to a server — and builds the map automatically, so you
never hand-write the manual format below.

What gets read, and what does not:

- **Extensions:** only `.js`, `.jsx`, `.ts`, `.tsx`, `.mjs`, `.cjs`, `.mts`
  and `.cts` files are analysed.
- **Skipped folders:** `node_modules/`, `.git/`, `dist/`, `build/`,
  `coverage/`, `.next/` and similar generated or hidden folders are
  ignored automatically.
- **Skipped files are recorded, not silently dropped:** files larger than
  1 MiB and minified files (`*.min.*`) are skipped, and the summary after
  opening a folder reports how many files were **analysed vs skipped**
  (with the reason for each skip), so you can tell whether anything
  important was left out.

Prefer pasting, or want a quick sketch? The manual format below still
works exactly as before.

### Paste manually

One header per file, followed by its import lines (the rest of the file can be
omitted):

```text
// file: src/app.js
import { api } from './api.js';
import React from 'react';

// file: src/api.js
import { formatPrice } from './utils/format';   // extensionless works
export const api = {};
```

Supported syntax: `import … from`, side-effect imports, `export … from`,
`require()`, and dynamic `import()`. Commented-out imports are ignored.
Relative specifiers resolve with extension and `index.*` fallback
(`.js .mjs .cjs .ts .tsx .jsx .mts .cts .json .css`).

Shorthand is also accepted for quick sketches:

```text
src/a.js -> src/b.js, src/c.js
```

## How it works

```
paste / upload ──▶ parser ──▶ resolver ──▶ graph ──▶ Tarjan SCC ──▶ insights + layered layout
                  (graph.js)   (extensions,   (nodes,   (cycles,        (health score,
                                index files)   edges)    orphans, hubs)  Markdown/JSON)
```

The entire engine lives in [`src/graph.js`](src/graph.js) as pure,
framework-free functions. The same file runs in the browser
(`window.DepAtlas`) and in Node (`require`), so **the code that ships is the
code the tests cover**. The UI in [`src/app.js`](src/app.js) only renders.

## Testing

```bash
npm test        # node --test, zero dependencies to install
```

27 tests cover path normalisation, every import syntax (including
multi-line `import`/`export … from` clauses), comment and string handling
(imports inside block comments or string literals are not counted),
extension/index resolution, alias reporting, duplicate-edge collapsing,
diamond graphs (no false-positive cycles), two SCCs joined by a bridge,
self-imports, orphans vs. entry points, layer ordering, empty input,
Markdown export, a 500-file graph analysed in under a second, and a
20,000-file dependency chain analysed without a stack overflow (the Tarjan
pass is iterative). Seven of the tests cover folder upload file selection:
Windows paths, stripping the picked folder's root segment, ignored folders
(including nested ones), files over 1 MiB and `*.min.*` files skipped and
recorded with a reason, the supported JS/TS extensions, and a folder with
zero source files.

## Project structure

```text
depatlas/
├── index.html          # app shell
├── src/
│   ├── graph.js        # parser + resolver + Tarjan SCC + report (pure logic)
│   ├── app.js          # rendering, samples, inspector, export
│   └── styles.css      # "night atlas" visual identity
├── tests/
│   ├── graph.test.js   # engine tests
│   └── folder-upload.test.js  # folder selection tests (27 tests total)
├── docs/
│   └── preview.svg     # engine-generated preview
├── CONTRIBUTING.md
├── CHANGELOG.md
└── LICENSE             # MIT
```

## Roadmap

- [ ] Path-alias configuration (`@/` → `src/`) instead of only reporting them
- [x] Open a whole project folder (directory picker)
- [ ] Export the map as PNG/SVG
- [ ] Search + "only show cycles" filter for large graphs
- [ ] Python (`import` / `from … import`) and Go import parsing
- [ ] GitHub Pages live demo

## Contributing

Issues and pull requests are welcome — see [CONTRIBUTING.md](CONTRIBUTING.md).
Good first contributions: a new sample project, a parser edge case with a
failing test, or a language parser.

## License

[MIT](LICENSE) © Matthew Raphael Samosir
