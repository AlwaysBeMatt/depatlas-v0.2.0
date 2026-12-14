"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const {
  selectProjectFiles,
  projectFilesToParsed,
  analyze,
  MAX_SOURCE_FILE_BYTES,
} = require("../src/graph.js");

const paths = (list) => list.map((f) => f.path);
const skippedByPath = (sel) =>
  Object.fromEntries(sel.skipped.map((s) => [s.path, s.reason]));
const fromPicker = (entries) => selectProjectFiles(entries, { stripRootSegment: true });

test("folder upload: Windows paths are normalised and root segment dropped", () => {
  const sel = fromPicker([
    { path: "my-app\\src\\app.js", size: 10 },
    { path: "my-app\\src\\utils\\format.ts", size: 10 },
  ]);
  assert.deepEqual(paths(sel.accepted), ["src/app.js", "src/utils/format.ts"]);
  assert.deepEqual(sel.skipped, []);
  assert.equal(sel.summary.accepted, 2);
});

test("folder upload: root segment dropped, root-level file kept", () => {
  const sel = fromPicker([
    { path: "my-app/index.js", size: 10 },
    { path: "my-app/src/app.jsx", size: 10 },
  ]);
  assert.deepEqual(paths(sel.accepted), ["index.js", "src/app.jsx"]);
});

test("folder upload: forbidden folders are skipped, including nested ones", () => {
  const sel = fromPicker([
    { path: "my-app/src/app.js", size: 10 },
    { path: "my-app/node_modules/react/index.js", size: 10 },
    { path: "my-app/.git/hooks/pre-commit.js", size: 10 },
    { path: "my-app/dist/bundle.js", size: 10 },
    { path: "my-app/build/output.js", size: 10 },
    { path: "my-app/packages/web/node_modules/dep/index.js", size: 10 },
  ]);
  assert.deepEqual(paths(sel.accepted), ["src/app.js"]);
  const skipped = skippedByPath(sel);
  for (const p of [
    "node_modules/react/index.js",
    ".git/hooks/pre-commit.js",
    "dist/bundle.js",
    "build/output.js",
    "packages/web/node_modules/dep/index.js",
  ]) {
    assert.equal(skipped[p], "ignored-directory", p);
  }
  assert.equal(sel.summary.skippedByReason["ignored-directory"], 5);
});

test("folder upload: files >1MiB and *.min.js are skipped and recorded", () => {
  const sel = fromPicker([
    { path: "my-app/src/big.js", size: MAX_SOURCE_FILE_BYTES + 1 },
    { path: "my-app/src/vendor.min.js", size: 10 },
    { path: "my-app/src/exactly-1mib.js", size: MAX_SOURCE_FILE_BYTES },
    { path: "my-app/src/small.js", size: 10 },
  ]);
  assert.deepEqual(paths(sel.accepted), ["src/exactly-1mib.js", "src/small.js"]);
  const skipped = skippedByPath(sel);
  assert.equal(skipped["src/big.js"], "too-large");
  assert.equal(skipped["src/vendor.min.js"], "minified");
});

test("folder upload: zero source files is a valid empty selection", () => {
  const sel = fromPicker([
    { path: "my-app/README.md", size: 10 },
    { path: "my-app/logo.png", size: 10 },
    { path: "my-app/package.json", size: 10 },
  ]);
  assert.deepEqual(sel.accepted, []);
  assert.equal(sel.skipped.length, 3);
  assert.equal(sel.summary.skippedByReason["unsupported-extension"], 3);

  const empty = selectProjectFiles([]);
  assert.deepEqual(empty.accepted, []);
  assert.deepEqual(empty.skipped, []);
  assert.equal(empty.summary.total, 0);
});

test("folder upload: all supported JS/TS extensions are kept", () => {
  const exts = ["js", "jsx", "ts", "tsx", "mjs", "cjs", "mts", "cts"];
  const sel = fromPicker(
    exts.map((ext) => ({ path: `my-app/src/file.${ext}`, size: 10 }))
  );
  // accepted comes back sorted by path.
  assert.deepEqual(paths(sel.accepted), exts.map((ext) => `src/file.${ext}`).sort());
  assert.deepEqual(sel.skipped, []);
});

test("folder upload: relative paths keep first segment; originalPath maps back to the entry", () => {
  // showDirectoryPicker walks already yield project-relative paths.
  const sel = selectProjectFiles([{ path: "src/app.js", size: 1 }]);
  assert.deepEqual(paths(sel.accepted), ["src/app.js"]);
  assert.equal(sel.accepted[0].originalPath, "src/app.js");

  // webkitdirectory entries: accepted.originalPath is the lookup key the
  // UI uses to find the File to read.
  const picked = fromPicker([{ path: "my-app/src/app.js", size: 42 }]);
  assert.equal(picked.accepted[0].path, "src/app.js");
  assert.equal(picked.accepted[0].originalPath, "my-app/src/app.js");

  // Duplicate normalised paths: first wins, second is recorded.
  const dup = selectProjectFiles([
    { path: "src/app.js", size: 1 },
    { path: "src\\app.js", size: 1 },
  ]);
  assert.equal(dup.accepted.length, 1);
  assert.equal(dup.skipped[0].reason, "duplicate-path");

  // Folder files join the analyze() pipeline without a "// file:" round-trip.
  const result = analyze(
    projectFilesToParsed([
      { path: "src/a.js", content: "// file: src/fake.js\nimport './b.js';" },
      { path: "src/b.js", content: "export const b = 1;" },
    ])
  );
  assert.equal(result.stats.fileCount, 2);
  assert.equal(result.stats.edgeCount, 1);
});
