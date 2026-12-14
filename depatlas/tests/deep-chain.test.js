"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const DepAtlas = require("../src/graph.js");

// Regression: a very deep import chain used to crash analyze() with
// "Maximum call stack size exceeded" (recursive Tarjan + recursive layers).
test("20,000-file chain analyses without stack overflow", () => {
  const N = 20000;
  const lines = [];
  for (let i = 0; i < N - 1; i++) lines.push(`f${i}.js -> f${i + 1}.js`);
  const result = DepAtlas.analyze(lines.join("\n"));
  assert.equal(result.stats.fileCount, N);
  assert.equal(result.stats.edgeCount, N - 1);
  assert.equal(result.stats.cycleCount, 0);
  assert.deepEqual(result.entryPoints, ["f0.js"]);
  // Layers must stay correct all the way down the chain, not just not crash.
  assert.equal(result.layers["f0.js"], 0);
  assert.equal(result.layers[`f${N - 1}.js`], N - 1);
  assert.ok(result.layers["f100.js"] < result.layers["f101.js"]);
});

test("20,000-file chain closing into one big cycle is one SCC", () => {
  const N = 20000;
  const lines = [];
  for (let i = 0; i < N; i++) lines.push(`f${i}.js -> f${(i + 1) % N}.js`);
  const result = DepAtlas.analyze(lines.join("\n"));
  assert.equal(result.stats.fileCount, N);
  assert.equal(result.stats.cycleCount, 1);
  assert.equal(result.cycles[0].length, N);
});
