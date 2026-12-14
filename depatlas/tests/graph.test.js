"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const DepAtlas = require("../src/graph.js");

test("normalizePath collapses . and .. segments", () => {
  assert.equal(DepAtlas.normalizePath("src/./a/../b.js"), "src/b.js");
  assert.equal(DepAtlas.normalizePath("./src//app.js"), "src/app.js");
});

test("extractSpecifiers covers import/export/require/dynamic import", () => {
  const src = [
    "import React from 'react';",
    "import { api } from \"./api.js\";",
    "import './styles.css';",
    "export * from './utils.js';",
    "const fs = require('node:fs');",
    "const lazy = await import('./lazy.js');",
  ].join("\n");
  assert.deepEqual(DepAtlas.extractSpecifiers(src), [
    "react", "./api.js", "./styles.css", "./utils.js", "node:fs", "./lazy.js",
  ]);
});

test("multi-line imports are read", () => {
  const result = DepAtlas.analyze([
    "// file: src/app.js",
    "import {",
    "  api,",
    "  store,",
    "} from './api.js';",
    "import",
    "  './setup.js';",
    "export {",
    "  helper,",
    "} from './helper.js';",
    "// file: src/api.js",
    "export const api = 1;",
    "// file: src/setup.js",
    "export const setup = 1;",
    "// file: src/helper.js",
    "export const helper = 1;",
  ].join("\n"));
  assert.equal(result.stats.edgeCount, 3);
  assert.equal(result.stats.unresolvedCount, 0);
});

test("imports inside a multi-line block comment are not counted", () => {
  const result = DepAtlas.analyze([
    "// file: a.js",
    "/*",
    "import './ghost.js';",
    "import { x } from './also-ghost.js';",
    "*/",
    "import './real.js'; // import './trailing-ghost.js';",
    "// file: real.js",
    "export const real = 1;",
    "// file: ghost.js",
    "export const ghost = 1;",
  ].join("\n"));
  assert.deepEqual(result.edges, [{ from: "a.js", to: "real.js" }]);
  assert.equal(result.stats.unresolvedCount, 0);
});

test("import-like text inside strings is not counted", () => {
  const src = [
    "const a = \"import x from './ghost.js'\";",
    "const b = 'require(\"./also-ghost.js\")';",
    "const c = `import('./template-ghost.js')`;",
    "import { api } from './api.js';",
  ].join("\n");
  assert.deepEqual(DepAtlas.extractSpecifiers(src), ["./api.js"]);

  const result = DepAtlas.analyze([
    "// file: a.js",
    "const label = \"import './ghost.js'\";",
    "// file: ghost.js",
    "export const ghost = 1;",
  ].join("\n"));
  assert.equal(result.stats.edgeCount, 0);
  assert.equal(result.stats.unresolvedCount, 0);
});

test("parseProject reads file blocks and shorthand lines", () => {
  const files = DepAtlas.parseProject([
    "// file: src/app.js",
    "import { api } from './api.js';",
    "// file: src/api.js",
    "export const api = 1;",
  ].join("\n"));
  assert.equal(files.length, 2);
  assert.deepEqual(files[0].specifiers, ["./api.js"]);

  const shorthand = DepAtlas.parseProject("src/a.js -> src/b.js, src/c.js");
  assert.equal(shorthand.length, 3);
});

test("analyze resolves extensionless and index imports", () => {
  const result = DepAtlas.analyze([
    "// file: src/app.js",
    "import { api } from './api';",
    "import { store } from './store';",
    "// file: src/api.ts",
    "export const api = 1;",
    "// file: src/store/index.js",
    "export const store = 1;",
  ].join("\n"));
  assert.equal(result.stats.edgeCount, 2);
  assert.equal(result.stats.unresolvedCount, 0);
});

test("analyze detects a 3-file circular dependency", () => {
  const result = DepAtlas.analyze([
    "// file: a.js", "import './b.js';",
    "// file: b.js", "import './c.js';",
    "// file: c.js", "import './a.js';",
    "// file: main.js", "import './a.js';",
  ].join("\n"));
  assert.equal(result.stats.cycleCount, 1);
  assert.deepEqual(result.cycles[0], ["a.js", "b.js", "c.js"]);
  assert.deepEqual(result.entryPoints, ["main.js"]);
  assert.ok(result.stats.healthScore < 100);
});

test("analyze flags self-imports, orphans, externals and unresolved imports", () => {
  const result = DepAtlas.analyze([
    "// file: src/self.js", "import './self.js';",
    "// file: src/lonely.js", "export const x = 1;",
    "// file: src/app.js",
    "import React from 'react';",
    "import { thing } from '@scope/pkg/sub/path';",
    "import { ghost } from './ghost.js';",
  ].join("\n"));
  assert.deepEqual(result.cycles, [["src/self.js"]]);
  assert.deepEqual(result.orphans, ["src/lonely.js"]);
  assert.deepEqual(result.externalPackages, ["@scope/pkg", "react"]);
  assert.deepEqual(result.unresolvedImports, [{ from: "src/app.js", specifier: "./ghost.js" }]);
});

test("duplicate imports collapse into one edge", () => {
  const result = DepAtlas.analyze([
    "// file: a.js", "import './b.js';", "import { x } from './b.js';",
    "// file: b.js", "export const x = 1;",
  ].join("\n"));
  assert.equal(result.stats.edgeCount, 1);
});

test("layers put entry points before their dependencies", () => {
  const result = DepAtlas.analyze([
    "// file: main.js", "import './mid.js';",
    "// file: mid.js", "import './leaf.js';",
    "// file: leaf.js", "export const leaf = 1;",
  ].join("\n"));
  assert.ok(result.layers["main.js"] < result.layers["mid.js"]);
  assert.ok(result.layers["mid.js"] < result.layers["leaf.js"]);
});

test("empty input is a valid, healthy empty graph", () => {
  const result = DepAtlas.analyze("");
  assert.equal(result.stats.fileCount, 0);
  assert.equal(result.stats.healthScore, 100);
});

test("markdown report mentions cycles and health score", () => {
  const result = DepAtlas.analyze([
    "// file: a.js", "import './b.js';",
    "// file: b.js", "import './a.js';",
  ].join("\n"));
  const report = DepAtlas.toMarkdownReport(result);
  assert.match(report, /Circular dependencies/);
  assert.match(report, /Health score/);
  assert.match(report, /`a\.js`/);
});

test("commented-out imports do not create edges", () => {
  const result = DepAtlas.analyze([
    "// file: a.js", "// import './ghost.js';", "/* import './also-ghost.js'; */",
    "// file: b.js", "export const b = 1;",
  ].join("\n"));
  assert.equal(result.stats.edgeCount, 0);
  assert.equal(result.stats.unresolvedCount, 0);
});

test("path aliases are reported unresolved, never guessed", () => {
  const result = DepAtlas.analyze([
    "// file: src/app.js", "import Button from '@/components/Button';",
  ].join("\n"));
  assert.deepEqual(result.unresolvedImports, [{ from: "src/app.js", specifier: "@/components/Button" }]);
  assert.deepEqual(result.externalPackages, []);
});

test("diamond dependencies are not a cycle", () => {
  const result = DepAtlas.analyze("a.js -> b.js, c.js\nb.js -> d.js\nc.js -> d.js");
  assert.equal(result.stats.cycleCount, 0);
});

test("two SCCs joined by a bridge stay two cycles", () => {
  const result = DepAtlas.analyze([
    "a.js -> b.js", "b.js -> a.js", "b.js -> c.js", "c.js -> d.js", "d.js -> c.js",
  ].join("\n"));
  assert.equal(result.stats.cycleCount, 2);
});

test("500-file chain with a cycle analyses fast", () => {
  const lines = [];
  for (let i = 0; i < 500; i++) lines.push(`f${i}.js -> f${(i + 1) % 500}.js`);
  const start = Date.now();
  const result = DepAtlas.analyze(lines.join("\n"));
  assert.ok(Date.now() - start < 1000, "analysis should finish under 1s");
  assert.equal(result.stats.fileCount, 500);
  assert.equal(result.stats.cycleCount, 1);
});
