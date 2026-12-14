# Changelog

## [0.2.0] — 2026-12-14

### Added
- **Open a project folder**: click **Open project folder**, pick your
  project folder, and DepAtlas reads the JS/TS files inside it directly in
  the browser (`.js`, `.jsx`, `.ts`, `.tsx`, `.mjs`, `.cjs`, `.mts`,
  `.cts`) — the manual `// file:` format is no longer required, though
  pasting it still works. Generated and hidden folders (`node_modules/`,
  `.git/`, `dist/`, `build/`, `coverage/`, `.next/`, …) are skipped
  automatically; files over 1 MiB and minified `*.min.*` files are skipped
  and recorded with a reason, and the folder summary reports analysed vs
  skipped counts.

### Fixed
- Multi-line `import` / `export … from` clauses are now parsed (previously
  only single-line imports were seen).
- Imports inside multi-line block comments and inside string literals are
  no longer counted as real dependencies.
- Very deep dependency chains no longer crash: the Tarjan SCC pass (and the
  layer calculation) is iterative, verified with a 20,000-file chain.
- Test count corrected to 27 in the README (the badge stays number-free so
  it cannot go stale again).

### Changed
- UI polish: flat background without gradients/glow, one accent colour,
  status colours reserved for cycle/orphan/entry, larger touch targets,
  visible keyboard focus on the upload control.

### Tests
- Test suite grew from 15 to 27 tests, all passing (`node --test`): 20
  engine tests plus 7 folder-upload selection tests (Windows paths, root
  segment stripping, ignored folders, oversized/minified files skipped and
  recorded, supported extensions, zero source files).

## [0.1.1] — 2026-12-14

### Added
- Node search in the graph header — press `/` anywhere (outside the input box) to jump to it, type to filter, Enter selects the first match.
- Inspector import/dependent lists are now clickable, so you can walk the graph file by file.
- Adopted the team-reviewed tagline in the app, README and package metadata.

## [0.1.0] — 2026-12-14

First publishable release.

### Added
- Interactive layered dependency map (click a file to highlight its
  dependencies and dependents).
- Import parser for `import … from`, side-effect imports, `export … from`,
  `require()` and dynamic `import()`, with comment stripping.
- Relative-path resolution with extension and `index.*` fallback.
- Circular-dependency detection via Tarjan's SCC algorithm (incl. self-imports).
- Orphan, entry-point, hub, external-package and unresolved-import analysis.
- Explainable 0–100 health score and plain-language insight cards.
- Three built-in samples, `.txt` upload, Markdown/JSON report export.
- 15 unit tests (`node --test`), MIT license, contributing guide.
