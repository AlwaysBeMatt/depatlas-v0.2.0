/* DepAtlas UI — rendering, samples, inspector, export. Logic lives in graph.js. */
(function () {
  "use strict";

  var SAMPLES = {
    circular: [
      "// file: src/main.js",
      "import { renderApp } from './app.js';",
      "import './styles.css';",
      "",
      "// file: src/app.js",
      "import { store } from './store.js';",
      "import { Header } from './components/Header.js';",
      "",
      "// file: src/store.js",
      "import { api } from './api.js';",
      "import { formatPrice } from './utils/format.js';",
      "",
      "// file: src/api.js",
      "import { store } from './store.js'; // ← cycle: api ↔ store",
      "import { formatPrice } from './utils/format.js';",
      "",
      "// file: src/components/Header.js",
      "import { store } from '../store.js';",
      "",
      "// file: src/utils/format.js",
      "export function formatPrice(n) { return 'Rp' + n.toLocaleString('id-ID'); }",
      "",
      "// file: src/legacy/old-banner.js",
      "export const banner = 'nobody imports me';",
      "",
      "// file: src/styles.css",
      "/* global styles */",
    ].join("\n"),
    clean: [
      "// file: src/main.js",
      "import { createApp } from './app.js';",
      "",
      "// file: src/app.js",
      "import { router } from './router.js';",
      "import { logger } from './lib/logger.js';",
      "",
      "// file: src/router.js",
      "import { HomePage } from './pages/Home.js';",
      "import { AboutPage } from './pages/About.js';",
      "",
      "// file: src/pages/Home.js",
      "import { api } from '../lib/api.js';",
      "import { Button } from '../components/Button.js';",
      "",
      "// file: src/pages/About.js",
      "import { Button } from '../components/Button.js';",
      "",
      "// file: src/components/Button.js",
      "export const Button = () => null;",
      "",
      "// file: src/lib/api.js",
      "import { logger } from './logger.js';",
      "export const api = {};",
      "",
      "// file: src/lib/logger.js",
      "export const logger = console;",
    ].join("\n"),
    shop: [
      "// file: src/index.js",
      "import React from 'react';",
      "import { App } from './App.jsx';",
      "",
      "// file: src/App.jsx",
      "import { ProductList } from './components/ProductList.jsx';",
      "import { CartDrawer } from './components/CartDrawer.jsx';",
      "import { useCart } from './hooks/useCart.js';",
      "",
      "// file: src/components/ProductList.jsx",
      "import { formatRupiah } from '../utils/money.js';",
      "import { fetchProducts } from '../services/products.js';",
      "",
      "// file: src/components/CartDrawer.jsx",
      "import { formatRupiah } from '../utils/money.js';",
      "import { useCart } from '../hooks/useCart.js';",
      "",
      "// file: src/hooks/useCart.js",
      "import { create } from 'zustand';",
      "export const useCart = create(() => ({}));",
      "",
      "// file: src/services/products.js",
      "import axios from 'axios';",
      "export const fetchProducts = () => axios.get('/api/products');",
      "",
      "// file: src/utils/money.js",
      "export const formatRupiah = (n) => 'Rp' + n.toLocaleString('id-ID');",
    ].join("\n"),
  };

  var input = document.getElementById("input");
  var errorBox = document.getElementById("input-error");
  var statsEl = document.getElementById("stats");
  var graphEl = document.getElementById("graph");
  var emptyState = document.getElementById("empty-state");
  var insightsEl = document.getElementById("insights");
  var inspectorBody = document.getElementById("inspector-body");
  var searchEl = document.getElementById("node-search");
  var folderSummaryEl = document.getElementById("folder-summary");
  var openFolderBtn = document.getElementById("open-folder");
  var folderInput = document.getElementById("folder-input");
  var current = null;
  var selected = null;

  function esc(text) {
    return String(text).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  function statCard(value, label, tone) {
    return '<div class="stat-card ' + (tone || "") + '"><div class="value">' + esc(value) +
      '</div><div class="label">' + esc(label) + "</div></div>";
  }

  function renderStats(result) {
    var s = result.stats;
    statsEl.innerHTML =
      statCard(s.healthScore + "/100", "Health score", s.healthScore >= 85 ? "good" : s.healthScore >= 60 ? "warn" : "bad") +
      statCard(s.fileCount, "Files") +
      statCard(s.edgeCount, "Dependency edges") +
      statCard(s.cycleCount, "Circular deps", s.cycleCount ? "bad" : "good") +
      statCard(s.orphanCount, "Orphan files", s.orphanCount ? "warn" : "good") +
      statCard(s.externalCount, "External packages") +
      statCard(s.unresolvedCount, "Unresolved imports", s.unresolvedCount ? "warn" : "good");
  }

  function renderInsights(result) {
    var cards = [];
    result.cycles.forEach(function (cycle) {
      cards.push({
        tone: "bad",
        title: "🔁 Circular dependency (" + cycle.length + " file" + (cycle.length > 1 ? "s" : "") + ")",
        body: cycle.map(function (p) { return "<code>" + esc(p) + "</code>"; }).join(" → ") +
          "<br>These files import each other in a loop. Break it by moving the shared code into a new module both sides can import, or by injecting the dependency instead of importing it.",
      });
    });
    if (result.orphans.length) {
      cards.push({
        tone: "warn",
        title: "👻 Orphan files — nothing imports them, they import nothing",
        body: result.orphans.map(function (p) { return "<code>" + esc(p) + "</code>"; }).join(", ") +
          "<br>Dead code candidates. Check git history before deleting — they might be loaded dynamically.",
      });
    }
    if (result.unresolvedImports.length) {
      cards.push({
        tone: "warn",
        title: "❓ Unresolved imports",
        body: result.unresolvedImports.map(function (u) {
          return "<code>" + esc(u.from) + "</code> imports <code>" + esc(u.specifier) + "</code>";
        }).join("<br>") + "<br>These targets were not in the pasted files (path aliases like <code>@/…</code> are reported, never guessed).",
      });
    }
    if (result.hubs.length && result.stats.fileCount > 2) {
      var hub = result.hubs[0];
      cards.push({
        tone: "",
        title: "🕸 Most connected file: " + hub.path,
        body: hub.degree + " connections. Changes here ripple the furthest — it deserves the best tests and the most careful reviews.",
      });
    }
    if (!result.cycles.length && result.stats.fileCount > 0) {
      cards.unshift({
        tone: "good",
        title: "✅ No circular dependencies",
        body: "The dependency graph is a clean DAG: every file can be understood, tested and replaced in isolation.",
      });
    }
    insightsEl.innerHTML = cards.map(function (c) {
      return '<article class="insight ' + c.tone + '"><strong>' + esc(c.title) + "</strong><p>" + c.body + "</p></article>";
    }).join("");
  }

  var NODE_W = 190, NODE_H = 46, GAP_X = 70, GAP_Y = 26, PAD = 28;

  function renderGraph(result) {
    var byLayer = {};
    result.nodes.forEach(function (node) {
      var layer = result.layers[node.path];
      (byLayer[layer] = byLayer[layer] || []).push(node);
    });
    var layerIds = Object.keys(byLayer).map(Number).sort(function (a, b) { return a - b; });
    var positions = {};
    var maxRows = 0;
    layerIds.forEach(function (layer, col) {
      var nodes = byLayer[layer].slice().sort(function (a, b) { return a.path.localeCompare(b.path); });
      maxRows = Math.max(maxRows, nodes.length);
      nodes.forEach(function (node, row) {
        positions[node.path] = { x: PAD + col * (NODE_W + GAP_X), y: PAD + row * (NODE_H + GAP_Y) };
      });
    });
    var width = PAD * 2 + layerIds.length * NODE_W + Math.max(0, layerIds.length - 1) * GAP_X;
    var height = PAD * 2 + maxRows * NODE_H + Math.max(0, maxRows - 1) * GAP_Y;

    var orphanSet = new Set(result.orphans);
    var entrySet = new Set(result.entryPoints);
    var svg = ['<defs><marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="#5b71a3"/></marker></defs>'];

    result.edges.forEach(function (edge) {
      var a = positions[edge.from], b = positions[edge.to];
      if (!a || !b) return;
      var x1 = a.x + NODE_W, y1 = a.y + NODE_H / 2, x2 = b.x, y2 = b.y + NODE_H / 2;
      var mid = Math.max(30, Math.abs(x2 - x1) / 2);
      var d = edge.from === edge.to
        ? "M" + (a.x + NODE_W / 2) + "," + a.y + " c-26,-34 26,-34 0,0"
        : "M" + x1 + "," + y1 + " C" + (x1 + mid) + "," + y1 + " " + (x2 - mid) + "," + y2 + " " + x2 + "," + y2;
      svg.push('<path class="edge" data-from="' + esc(edge.from) + '" data-to="' + esc(edge.to) + '" d="' + d + '"/>');
    });

    result.nodes.forEach(function (node) {
      var p = positions[node.path];
      var classes = ["node"];
      if (node.inCycle) classes.push("cycle");
      else if (orphanSet.has(node.path)) classes.push("orphan");
      else if (entrySet.has(node.path)) classes.push("entry");
      if (selected === node.path) classes.push("selected");
      var label = node.name.length > 24 ? node.name.slice(0, 23) + "…" : node.name;
      svg.push(
        '<g class="' + classes.join(" ") + '" data-path="' + esc(node.path) + '" tabindex="0" role="button" aria-label="' + esc(node.path) + '">' +
        "<title>" + esc(node.path) + "</title>" +
        '<rect x="' + p.x + '" y="' + p.y + '" width="' + NODE_W + '" height="' + NODE_H + '" rx="9"></rect>' +
        '<text x="' + (p.x + 12) + '" y="' + (p.y + 20) + '">' + esc(label) + "</text>" +
        '<text class="folder" x="' + (p.x + 12) + '" y="' + (p.y + 37) + '">' + esc(node.folder) +
        " · ↓" + node.outDegree + " ↑" + node.inDegree + (node.inCycle ? " · cycle" : "") + "</text></g>"
      );
    });

    graphEl.setAttribute("viewBox", "0 0 " + width + " " + height);
    graphEl.setAttribute("width", width);
    graphEl.setAttribute("height", height);
    graphEl.innerHTML = svg.join("");
    graphEl.hidden = result.nodes.length === 0;
    emptyState.hidden = result.nodes.length > 0;

    graphEl.querySelectorAll(".node").forEach(function (el) {
      el.addEventListener("click", function () { select(el.getAttribute("data-path")); });
      el.addEventListener("keydown", function (event) {
        if (event.key === "Enter" || event.key === " ") { event.preventDefault(); select(el.getAttribute("data-path")); }
      });
    });
    applyHighlight();
  }

  function applyHighlight() {
    if (!current) return;
    var node = current.nodes.find(function (n) { return n.path === selected; });
    graphEl.querySelectorAll(".edge").forEach(function (el) {
      el.classList.remove("highlight-dep", "highlight-dependent", "dim");
      if (!node) return;
      if (el.getAttribute("data-from") === selected) el.classList.add("highlight-dep");
      else if (el.getAttribute("data-to") === selected) el.classList.add("highlight-dependent");
      else el.classList.add("dim");
    });
    graphEl.querySelectorAll(".node").forEach(function (el) {
      var path = el.getAttribute("data-path");
      el.classList.toggle("selected", path === selected);
      var related = !node || path === selected || node.dependencies.includes(path) || node.dependents.includes(path);
      el.classList.toggle("dim", !related);
    });
  }

  function select(path, force) {
    selected = !force && selected === path ? null : path;
    applyHighlight();
    if (!selected || !current) {
      inspectorBody.innerHTML = '<p class="hint">Click any file on the map to see what it imports, what imports it, and why it matters.</p>';
      return;
    }
    var node = current.nodes.find(function (n) { return n.path === selected; });
    var badges = "";
    if (node.inCycle) badges += '<span class="badge badge-cycle">in a cycle</span>';
    if (current.entryPoints.includes(node.path)) badges += '<span class="badge badge-entry">entry point</span>';
    if (current.orphans.includes(node.path)) badges += '<span class="badge badge-orphan">orphan</span>';
    if (current.hubs.length && current.hubs[0].path === node.path) badges += '<span class="badge badge-hub">biggest hub</span>';
    function list(items, emptyText) {
      return items.length
        ? "<ul>" + items.map(function (p) {
            return '<li><button type="button" class="link-btn" data-select="' + esc(p) + '">' + esc(p) + "</button></li>";
          }).join("") + "</ul>"
        : '<p class="hint">' + emptyText + "</p>";
    }
    inspectorBody.innerHTML =
      '<p class="path">' + esc(node.path) + "</p><p>" + badges + "</p>" +
      "<h3>Imports (" + node.dependencies.length + ")</h3>" + list(node.dependencies, "Imports nothing from this project.") +
      "<h3>Imported by (" + node.dependents.length + ")</h3>" + list(node.dependents, "Nothing imports this file.") +
      (node.inCycle
        ? '<p class="hint">⚠ This file is part of a circular dependency. Extract the shared code into its own module to break the loop.</p>'
        : "");
    inspectorBody.querySelectorAll("[data-select]").forEach(function (el) {
      el.addEventListener("click", function () { select(el.getAttribute("data-select"), true); });
    });
  }

  function analyze() {
    var text = input.value.trim();
    if (!text) {
      errorBox.textContent = "Paste a project first — or pick one of the samples above.";
      errorBox.hidden = false;
      return;
    }
    errorBox.hidden = true;
    current = window.DepAtlas.analyze(text);
    if (current.stats.fileCount === 0) {
      errorBox.textContent = "No files found. Start each file with a header like:  // file: src/app.js";
      errorBox.hidden = false;
    }
    selected = null;
    renderStats(current);
    renderGraph(current);
    renderInsights(current);
    inspectorBody.innerHTML = '<p class="hint">Click any file on the map to see what it imports, what imports it, and why it matters.</p>';
  }

  function download(filename, content, type) {
    var blob = new Blob([content], { type: type });
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  }

  document.getElementById("analyze").addEventListener("click", analyze);
  document.getElementById("clear").addEventListener("click", function () {
    input.value = "";
    current = null;
    selected = null;
    statsEl.innerHTML = "";
    insightsEl.innerHTML = "";
    graphEl.hidden = true;
    emptyState.hidden = false;
    folderSummaryEl.hidden = true;
    folderSummaryEl.textContent = "";
    errorBox.hidden = true;
  });
  document.querySelectorAll("[data-sample]").forEach(function (button) {
    button.addEventListener("click", function () {
      input.value = SAMPLES[button.getAttribute("data-sample")];
      analyze();
    });
  });
  document.getElementById("upload").addEventListener("change", function (event) {
    var file = event.target.files[0];
    if (!file) return;
    file.text().then(function (text) { input.value = text; analyze(); });
  });

  // --- Open project folder -------------------------------------------------
  // Preferred path: showDirectoryPicker (Chromium) — ignored directories are
  // pruned during the walk, so node_modules is never even enumerated.
  // Fallback: <input webkitdirectory> (Firefox/Safari), where the browser
  // hands over every file and selectProjectFiles does the filtering.
  // Either way only accepted source files have their contents read, and the
  // analysed-vs-skipped summary is shown — nothing is dropped silently.
  var SKIP_REASON_LABELS = {
    "ignored-directory": "in ignored folders (node_modules, dist, …)",
    "unsupported-extension": "not JS/TS source",
    "minified": "minified",
    "too-large": "over 1 MiB",
    "duplicate-path": "duplicate paths",
    "too-many-files": "over the 2000-file limit",
  };

  function renderFolderSummary(folderName, selection, skippedDirectories) {
    var s = selection.summary;
    var parts = Object.keys(s.skippedByReason).map(function (reason) {
      return s.skippedByReason[reason] + " " + (SKIP_REASON_LABELS[reason] || reason);
    });
    if (skippedDirectories) parts.push(skippedDirectories + " ignored folder" + (skippedDirectories > 1 ? "s" : "") + " not opened");
    folderSummaryEl.textContent =
      "📁 " + (folderName || "Project folder") + ": analysed " + s.accepted + " source file" + (s.accepted === 1 ? "" : "s") +
      (s.skipped || skippedDirectories ? "; skipped " + s.skipped + " file" + (s.skipped === 1 ? "" : "s") +
        (parts.length ? " (" + parts.join(", ") + ")" : "") : "; nothing skipped") + ".";
    folderSummaryEl.hidden = false;
  }

  function analyzeFolderEntries(entries, folderName, stripRootSegment, skippedDirectories) {
    var selection = window.DepAtlas.selectProjectFiles(entries, { stripRootSegment: stripRootSegment });
    renderFolderSummary(folderName, selection, skippedDirectories || 0);
    if (!selection.accepted.length) {
      errorBox.textContent = "No JS/TS source files found in that folder" +
        (selection.summary.skipped ? " — everything in it was skipped (see the summary above)." : ".") +
        " Pick the project root, or paste files below instead.";
      errorBox.hidden = false;
      return Promise.resolve();
    }
    var byOriginalPath = new Map(entries.map(function (e) { return [e.path, e]; }));
    return Promise.all(selection.accepted.map(function (accepted) {
      return byOriginalPath.get(accepted.originalPath).file.text().then(function (content) {
        return { path: accepted.path, content: content };
      });
    })).then(function (files) {
      errorBox.hidden = true;
      // Show what was read (editable, redraw with "Draw my map"), but analyse
      // the parsed files directly so source text can never corrupt the parse.
      input.value = window.DepAtlas.projectFilesToText(files);
      current = window.DepAtlas.analyze(window.DepAtlas.projectFilesToParsed(files));
      selected = null;
      renderStats(current);
      renderGraph(current);
      renderInsights(current);
      inspectorBody.innerHTML = '<p class="hint">Click any file on the map to see what it imports, what imports it, and why it matters.</p>';
    });
  }

  function collectFromDirectoryHandle(dirHandle, prefix, entries, state) {
    var iterator = dirHandle.values();
    function next() {
      return iterator.next().then(function (step) {
        if (step.done) return null;
        var entry = step.value;
        if (entry.kind === "directory") {
          if (window.DepAtlas.isIgnoredDirectory(entry.name)) {
            state.skippedDirectories++;
            return next();
          }
          return collectFromDirectoryHandle(entry, prefix + entry.name + "/", entries, state).then(next);
        }
        return entry.getFile().then(function (file) {
          entries.push({ path: prefix + entry.name, size: file.size, file: file });
          return next();
        });
      });
    }
    return next();
  }

  var restoreFolderFocus = false;
  function setFolderBusy(busy) {
    // Disabling a focused button drops focus to <body>; remember to put it
    // back so keyboard users are not stranded after reading a folder.
    if (busy) restoreFolderFocus = document.activeElement === openFolderBtn;
    openFolderBtn.disabled = busy;
    openFolderBtn.textContent = busy ? "Reading folder…" : "Open project folder";
    if (!busy && restoreFolderFocus) {
      restoreFolderFocus = false;
      openFolderBtn.focus();
    }
  }

  openFolderBtn.addEventListener("click", function () {
    if (typeof window.showDirectoryPicker !== "function") {
      folderInput.click();
      return;
    }
    window.showDirectoryPicker().then(function (dirHandle) {
      setFolderBusy(true);
      var entries = [];
      var state = { skippedDirectories: 0 };
      return collectFromDirectoryHandle(dirHandle, "", entries, state).then(function () {
        return analyzeFolderEntries(entries, dirHandle.name, false, state.skippedDirectories);
      });
    }).catch(function (err) {
      if (err && err.name === "AbortError") return; // user cancelled the picker
      folderInput.click(); // picker unavailable/blocked: webkitdirectory fallback
    }).then(function () { setFolderBusy(false); });
  });

  folderInput.addEventListener("change", function (event) {
    var files = Array.from(event.target.files || []);
    event.target.value = ""; // allow re-picking the same folder
    if (!files.length) return;
    var entries = files.map(function (file) {
      return { path: file.webkitRelativePath || file.name, size: file.size, file: file };
    });
    var firstPath = entries[0].path.replace(/\\/g, "/");
    var folderName = firstPath.indexOf("/") === -1 ? "" : firstPath.split("/")[0];
    setFolderBusy(true);
    analyzeFolderEntries(entries, folderName, Boolean(files[0].webkitRelativePath), 0)
      .catch(function () {
        errorBox.textContent = "Could not read that folder. Try again, or paste files below instead.";
        errorBox.hidden = false;
      })
      .then(function () { setFolderBusy(false); });
  });
  document.getElementById("export-md").addEventListener("click", function () {
    if (!current) { analyze(); if (!current) return; }
    download("depatlas-report.md", window.DepAtlas.toMarkdownReport(current), "text/markdown");
  });
  document.getElementById("export-json").addEventListener("click", function () {
    if (!current) { analyze(); if (!current) return; }
    download("depatlas-report.json", JSON.stringify(current, null, 2), "application/json");
  });

  function searchMatches() {
    if (!current) return [];
    var q = searchEl.value.trim().toLowerCase();
    if (!q) return [];
    return current.nodes.filter(function (n) { return n.path.toLowerCase().includes(q); });
  }
  searchEl.addEventListener("input", function () {
    var matches = searchMatches();
    var matchSet = new Set(matches.map(function (n) { return n.path; }));
    graphEl.querySelectorAll(".node").forEach(function (el) {
      el.classList.toggle("dim", matchSet.size > 0 && !matchSet.has(el.getAttribute("data-path")));
    });
    if (!searchEl.value.trim()) applyHighlight();
  });
  searchEl.addEventListener("keydown", function (event) {
    if (event.key === "Enter") {
      var matches = searchMatches();
      if (matches.length) { select(matches[0].path, true); searchEl.blur(); }
    } else if (event.key === "Escape") {
      searchEl.value = "";
      applyHighlight();
      searchEl.blur();
    }
  });
  document.addEventListener("keydown", function (event) {
    var tag = document.activeElement && document.activeElement.tagName;
    if (event.key === "/" && tag !== "TEXTAREA" && tag !== "INPUT") {
      event.preventDefault();
      searchEl.focus();
      searchEl.select();
    }
  });

  // Ten-second wow: load the circular-mess sample immediately.
  input.value = SAMPLES.circular;
  analyze();
})();
