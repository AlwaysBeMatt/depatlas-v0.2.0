/**
 * DepAtlas — dependency graph engine.
 *
 * Pure, framework-free logic: parse a multi-file project description,
 * resolve relative imports, build the dependency graph, and analyse it
 * (circular dependencies via Tarjan's SCC algorithm, orphans, entry
 * points, hubs, layered layout, unresolved imports).
 *
 * Works in the browser (window.DepAtlas) and in Node (module.exports)
 * so the exact same code that ships is covered by the test suite.
 */
(function (global) {
  "use strict";

  var EXTENSIONS = [".js", ".mjs", ".cjs", ".ts", ".tsx", ".jsx", ".mts", ".cts", ".json", ".css"];

  // Folder-upload rules: only real source files are read, build output and
  // dependency/vendor trees never are. Kept here (pure, no DOM) so the exact
  // selection the browser makes is covered by the Node test suite.
  var SOURCE_EXTENSIONS = [".js", ".jsx", ".ts", ".tsx", ".mjs", ".cjs", ".mts", ".cts"];
  var IGNORED_DIRECTORIES = [
    "node_modules", ".git", "dist", "build", "out", "coverage",
    ".next", ".nuxt", ".turbo", ".cache", "vendor", "__pycache__",
  ];
  var MAX_SOURCE_FILE_BYTES = 1024 * 1024; // 1 MiB: bigger is generated/minified, not hand-written source
  var MAX_SOURCE_FILES = 2000;

  /** Normalise a POSIX-style path: collapse "." and ".." segments. */
  function normalizePath(path) {
    var parts = String(path).replace(/\\/g, "/").split("/");
    var out = [];
    for (var i = 0; i < parts.length; i++) {
      var part = parts[i];
      if (part === "" || part === ".") continue;
      if (part === "..") {
        if (out.length && out[out.length - 1] !== "..") out.pop();
        else out.push("..");
      } else {
        out.push(part);
      }
    }
    return out.join("/");
  }

  function dirname(path) {
    var idx = path.lastIndexOf("/");
    return idx === -1 ? "" : path.slice(0, idx);
  }

  function basename(path) {
    var idx = path.lastIndexOf("/");
    return idx === -1 ? path : path.slice(idx + 1);
  }

  function isRelative(specifier) {
    return specifier.startsWith("./") || specifier.startsWith("../") || specifier === "." || specifier === "..";
  }

  /**
   * Mask comments and string/template literals so import-like text inside
   * them is never mistaken for a real import.
   *
   * A single left-to-right scan tracks which construct we are inside, so a
   * quote inside a comment does not start a string and a comment marker
   * inside a string does not start a comment. Comments are blanked out
   * (newlines kept). Each string literal is replaced by a placeholder,
   * quote + NUL + index + NUL + quote, and its raw contents are kept in
   * the returned `strings` array, so a real import can still recover its
   * specifier while the text of ordinary strings stays invisible.
   */
  function maskCommentsAndStrings(source) {
    var text = String(source);
    var strings = [];
    var out = [];
    var i = 0;
    while (i < text.length) {
      var ch = text[i];
      var next = i + 1 < text.length ? text[i + 1] : "";
      if (ch === "/" && next === "/") {
        while (i < text.length && text[i] !== "\n") { out.push(" "); i++; }
      } else if (ch === "/" && next === "*") {
        out.push("  ");
        i += 2;
        while (i < text.length && !(text[i] === "*" && text[i + 1] === "/")) {
          out.push(text[i] === "\n" ? "\n" : " ");
          i++;
        }
        if (i < text.length) { out.push("  "); i += 2; }
      } else if (ch === "'" || ch === '"' || ch === "`") {
        var quote = ch;
        var value = "";
        i++;
        while (i < text.length && text[i] !== quote) {
          if (text[i] === "\\" && i + 1 < text.length) {
            value += text[i] + text[i + 1];
            i += 2;
          } else if (quote !== "`" && text[i] === "\n") {
            break; // unterminated string: stop at the end of the line
          } else {
            value += text[i];
            i++;
          }
        }
        if (i < text.length && text[i] === quote) i++;
        out.push(quote + "\u0000" + strings.length + "\u0000" + quote);
        strings.push(value);
      } else {
        out.push(ch);
        i++;
      }
    }
    return { masked: out.join(""), strings: strings };
  }

  /** Extract import specifiers from one file's source text. */
  function extractSpecifiers(source) {
    var masked = maskCommentsAndStrings(source);
    var specifiers = [];
    // Specifiers appear in the masked text as quoted placeholders; group 2
    // is the index into masked.strings. [^'";] spans newlines, so an import
    // clause split across lines still matches, without crossing into the
    // next statement.
    var patterns = [
      /\bimport(?!\s*\()\s+(?:[^'";]*?\sfrom\s*)?(['"])\u0000(\d+)\u0000\1/g, // import x from '…' / import '…'
      /\bexport\s+(?:\*(?:\s+as\s+[\w$]+)?|\{[^}]*\})\s+from\s*(['"])\u0000(\d+)\u0000\1/g, // export … from '…'
      /\brequire\s*\(\s*(['"])\u0000(\d+)\u0000\1\s*\)/g, // require('…')
      /\bimport\s*\(\s*(['"])\u0000(\d+)\u0000\1\s*\)/g, // import('…')
    ];
    patterns.forEach(function (pattern) {
      var match;
      while ((match = pattern.exec(masked.masked)) !== null) {
        specifiers.push(masked.strings[Number(match[2])]);
      }
    });
    return specifiers;
  }

  /**
   * Parse the DepAtlas input format:
   *
   *   // file: src/app.js
   *   import { api } from "./api.js";
   *
   *   // file: src/api.js
   *   ...
   *
   * Also accepts shorthand lines:  src/a.js -> src/b.js, src/c.js
   * Returns [{ path, specifiers: [...] }] in first-seen order.
   */
  function parseProject(text) {
    var files = new Map();
    var sources = new Map(); // path -> raw source lines, extracted whole below
    var current = null;

    function ensure(path) {
      var clean = normalizePath(path.trim());
      if (!clean) return null;
      if (!files.has(clean)) {
        files.set(clean, { path: clean, specifiers: [], shorthandTargets: [] });
        sources.set(clean, []);
      }
      return files.get(clean);
    }

    String(text || "").split(/\r?\n/).forEach(function (line) {
      var header = line.match(/^\s*(?:\/\/|#|--)\s*file:\s*(\S+)\s*$/i);
      if (header) {
        current = ensure(header[1]);
        return;
      }
      var shorthand = line.match(/^\s*([\w@./-]+\.[\w]+)\s*->\s*(.+)$/);
      if (shorthand && !current) {
        var from = ensure(shorthand[1]);
        shorthand[2].split(",").forEach(function (target) {
          var t = target.trim();
          if (t) {
            ensure(t);
            from.shorthandTargets.push(normalizePath(t));
          }
        });
        return;
      }
      // Collect the file's source whole instead of extracting line by line,
      // so multi-line imports and multi-line block comments are seen intact.
      if (current) sources.get(current.path).push(line);
    });

    files.forEach(function (file) {
      file.specifiers = extractSpecifiers(sources.get(file.path).join("\n"));
    });
    return Array.from(files.values());
  }

  /** True for directory names folder upload must never descend into. */
  function isIgnoredDirectory(name) {
    var lower = String(name || "").toLowerCase();
    // Hidden directories (.git, .next, .cache, …) are tooling state, not source.
    return IGNORED_DIRECTORIES.indexOf(lower) !== -1 || (lower.length > 1 && lower.charAt(0) === ".");
  }

  /**
   * Decide which files from an opened project folder get analysed.
   *
   * entries: [{ path, size }] — path may use Windows "\" separators.
   * options.stripRootSegment: drop the first path segment. Browsers report
   *   webkitRelativePath as "my-project/src/app.js"; the picked folder's own
   *   name is not part of the project, so paths become "src/app.js".
   *   (Directory-handle walks already yield project-relative paths.)
   * options.maxFileBytes / options.maxFiles override the defaults.
   *
   * Returns { accepted, skipped, summary } where every input entry lands in
   * exactly one list, and each skipped entry carries a machine-readable
   * reason: "ignored-directory", "unsupported-extension", "minified",
   * "too-large", "duplicate-path", or "too-many-files". Nothing is dropped
   * silently — the UI reports analysed vs skipped from this summary.
   */
  function selectProjectFiles(entries, options) {
    var opts = options || {};
    var maxFileBytes = opts.maxFileBytes != null ? opts.maxFileBytes : MAX_SOURCE_FILE_BYTES;
    var maxFiles = opts.maxFiles != null ? opts.maxFiles : MAX_SOURCE_FILES;
    var accepted = [];
    var skipped = [];
    var seen = new Set();

    (entries || []).forEach(function (entry) {
      var originalPath = String((entry && entry.path) || "");
      var path = originalPath.replace(/\\/g, "/").replace(/^\.\//, "");
      if (opts.stripRootSegment) {
        var slash = path.indexOf("/");
        path = slash === -1 ? "" : path.slice(slash + 1);
      }
      path = normalizePath(path);

      function skip(reason) {
        skipped.push({ path: path || originalPath, originalPath: originalPath, reason: reason });
      }

      if (!path) { skip("unsupported-extension"); return; }
      var segments = path.split("/");
      var directories = segments.slice(0, -1);
      if (directories.some(isIgnoredDirectory)) { skip("ignored-directory"); return; }
      var filename = segments[segments.length - 1].toLowerCase();
      if (/\.min\.(js|mjs|cjs|ts|tsx|jsx|mts|cts)$/.test(filename)) { skip("minified"); return; }
      var hasSourceExtension = SOURCE_EXTENSIONS.some(function (ext) { return filename.endsWith(ext); });
      if (!hasSourceExtension) { skip("unsupported-extension"); return; }
      if (entry && entry.size != null && entry.size > maxFileBytes) { skip("too-large"); return; }
      if (seen.has(path)) { skip("duplicate-path"); return; }
      if (accepted.length >= maxFiles) { skip("too-many-files"); return; }
      seen.add(path);
      accepted.push({ path: path, originalPath: originalPath, size: entry && entry.size != null ? entry.size : null });
    });

    accepted.sort(function (a, b) { return a.path.localeCompare(b.path); });
    var skippedByReason = {};
    skipped.forEach(function (s) { skippedByReason[s.reason] = (skippedByReason[s.reason] || 0) + 1; });
    return {
      accepted: accepted,
      skipped: skipped,
      summary: {
        total: (entries || []).length,
        accepted: accepted.length,
        skipped: skipped.length,
        skippedByReason: skippedByReason,
      },
    };
  }

  /**
   * Turn read folder files ([{ path, content }]) into the pre-parsed shape
   * analyze() accepts, so folder input joins the exact same pipeline as
   * pasted "// file:" text without round-tripping through that format
   * (a source file containing a "// file:" line cannot corrupt the parse).
   */
  function projectFilesToParsed(files) {
    var seen = new Set();
    var parsed = [];
    (files || []).forEach(function (file) {
      var path = normalizePath(String((file && file.path) || ""));
      if (!path || seen.has(path)) return;
      seen.add(path);
      var content = file.content != null ? file.content : file.text != null ? file.text : file.source;
      parsed.push({ path: path, specifiers: extractSpecifiers(content || ""), shorthandTargets: [] });
    });
    return parsed;
  }

  /** Render read folder files back into "// file:" text for display/editing. */
  function projectFilesToText(files) {
    return (files || []).map(function (file) {
      var content = file.content != null ? file.content : file.text != null ? file.text : file.source || "";
      return "// file: " + normalizePath(String(file.path || "")) + "\n" + String(content).replace(/\s+$/, "");
    }).join("\n\n");
  }

  /** Resolve a relative specifier to a known file, trying extensions and index files. */
  function resolveSpecifier(fromPath, specifier, knownPaths) {
    var base = normalizePath((dirname(fromPath) ? dirname(fromPath) + "/" : "") + specifier);
    if (knownPaths.has(base)) return base;
    for (var i = 0; i < EXTENSIONS.length; i++) {
      if (knownPaths.has(base + EXTENSIONS[i])) return base + EXTENSIONS[i];
    }
    for (var j = 0; j < EXTENSIONS.length; j++) {
      var indexPath = base + "/index" + EXTENSIONS[j];
      if (knownPaths.has(indexPath)) return indexPath;
    }
    return null;
  }

  /**
   * Tarjan's strongly-connected-components algorithm, fully iterative:
   * the DFS uses an explicit work stack instead of recursion, so a chain
   * of tens of thousands of files cannot overflow the call stack.
   * Traversal order (and therefore component order) matches the classic
   * recursive formulation.
   */
  function stronglyConnectedComponents(nodes, adjacency) {
    var index = 0;
    var indices = new Map();
    var lowlink = new Map();
    var onStack = new Set();
    var stack = [];
    var components = [];

    nodes.forEach(function (root) {
      if (indices.has(root)) return;
      // Each frame resumes a node after a child subtree finishes.
      var work = [{ v: root, child: 0 }];
      indices.set(root, index);
      lowlink.set(root, index);
      index++;
      stack.push(root);
      onStack.add(root);

      while (work.length) {
        var frame = work[work.length - 1];
        var v = frame.v;
        var neighbours = adjacency.get(v) || [];
        if (frame.child < neighbours.length) {
          var w = neighbours[frame.child++];
          if (!indices.has(w)) {
            indices.set(w, index);
            lowlink.set(w, index);
            index++;
            stack.push(w);
            onStack.add(w);
            work.push({ v: w, child: 0 });
          } else if (onStack.has(w)) {
            lowlink.set(v, Math.min(lowlink.get(v), indices.get(w)));
          }
          continue;
        }
        // All neighbours done: finish v, propagate lowlink to its parent.
        work.pop();
        if (work.length) {
          var parent = work[work.length - 1].v;
          lowlink.set(parent, Math.min(lowlink.get(parent), lowlink.get(v)));
        }
        if (lowlink.get(v) === indices.get(v)) {
          var component = [];
          var member;
          do {
            member = stack.pop();
            onStack.delete(member);
            component.push(member);
          } while (member !== v);
          components.push(component);
        }
      }
    });
    return components;
  }

  /**
   * Full analysis. Input: text in DepAtlas format (or pre-parsed files).
   * Output: nodes, edges, cycles, orphans, entryPoints, hubs,
   * externalPackages, unresolvedImports, layers (for layout), stats.
   */
  function analyze(input) {
    var files = typeof input === "string" ? parseProject(input) : input;
    var knownPaths = new Set(files.map(function (f) { return f.path; }));

    var adjacency = new Map();
    var reverse = new Map();
    files.forEach(function (f) {
      adjacency.set(f.path, []);
      reverse.set(f.path, []);
    });

    var edges = [];
    var seenEdge = new Set();
    var externalPackages = new Set();
    var unresolvedImports = [];

    function addEdge(from, to) {
      var key = from + "\u0000" + to;
      if (seenEdge.has(key)) return;
      seenEdge.add(key);
      edges.push({ from: from, to: to });
      adjacency.get(from).push(to);
      reverse.get(to).push(from);
    }

    files.forEach(function (file) {
      file.specifiers.forEach(function (specifier) {
        if (specifier.startsWith("@/") || specifier.startsWith("~/")) {
          // Path alias without alias config: report, never guess silently.
          unresolvedImports.push({ from: file.path, specifier: specifier });
          return;
        }
        if (!isRelative(specifier)) {
          // Bare specifier: "react", "@scope/pkg/sub" → package name.
          var parts = specifier.split("/");
          externalPackages.add(specifier.startsWith("@") ? parts.slice(0, 2).join("/") : parts[0]);
          return;
        }
        var resolved = resolveSpecifier(file.path, specifier, knownPaths);
        if (resolved) addEdge(file.path, resolved);
        else unresolvedImports.push({ from: file.path, specifier: specifier });
      });
      (file.shorthandTargets || []).forEach(function (target) {
        if (knownPaths.has(target)) addEdge(file.path, target);
      });
    });

    var nodePaths = files.map(function (f) { return f.path; });
    var components = stronglyConnectedComponents(nodePaths, adjacency);
    var componentOf = new Map();
    components.forEach(function (component, i) {
      component.forEach(function (path) { componentOf.set(path, i); });
    });

    var selfLoops = edges.filter(function (e) { return e.from === e.to; }).map(function (e) { return e.from; });
    var cycles = components
      .filter(function (c) { return c.length > 1; })
      .map(function (c) { return c.slice().sort(); });
    selfLoops.forEach(function (path) {
      if (!cycles.some(function (c) { return c.includes(path); })) cycles.push([path]);
    });
    var inCycle = new Set();
    cycles.forEach(function (c) { c.forEach(function (p) { inCycle.add(p); }); });

    var specifierCount = new Map(files.map(function (f) { return [f.path, f.specifiers.length]; }));
    var nodes = nodePaths.map(function (path) {
      return {
        path: path,
        name: basename(path),
        folder: dirname(path) || ".",
        dependencies: adjacency.get(path).slice().sort(),
        dependents: reverse.get(path).slice().sort(),
        inDegree: reverse.get(path).length,
        outDegree: adjacency.get(path).length,
        importCount: specifierCount.get(path) || 0,
        inCycle: inCycle.has(path),
      };
    });

    // Orphan = truly disconnected: nothing imports it and it imports nothing
    // at all (files importing only external packages are entry points, not orphans).
    var orphans = nodes
      .filter(function (n) { return n.inDegree === 0 && n.outDegree === 0 && n.importCount === 0; })
      .map(function (n) { return n.path; });
    var entryPoints = nodes.filter(function (n) { return n.inDegree === 0 && n.outDegree > 0; }).map(function (n) { return n.path; });
    var hubs = nodes
      .slice()
      .sort(function (a, b) { return b.inDegree + b.outDegree - (a.inDegree + a.outDegree) || a.path.localeCompare(b.path); })
      .slice(0, 5)
      .map(function (n) { return { path: n.path, degree: n.inDegree + n.outDegree }; });

    // Layered layout: longest path over the SCC-condensed DAG.
    // Layer 0 = entry side (nothing depends on it); deeper = more depended-upon.
    // Computed with an explicit stack (post-order), not recursion, so very
    // deep chains stay within the call-stack budget. The condensed graph is
    // a DAG, so every dependency's layer is known before its dependents'.
    var layerOfComponent = new Map();
    components.forEach(function (_component, rootId) {
      if (layerOfComponent.has(rootId)) return;
      var scheduled = new Set([rootId]);
      var work = [{ id: rootId, expanded: false }];
      while (work.length) {
        var frame = work[work.length - 1];
        if (layerOfComponent.has(frame.id)) {
          work.pop();
          continue;
        }
        if (!frame.expanded) {
          frame.expanded = true;
          components[frame.id].forEach(function (path) {
            adjacency.get(path).forEach(function (to) {
              var target = componentOf.get(to);
              if (target !== frame.id && !layerOfComponent.has(target) && !scheduled.has(target)) {
                scheduled.add(target);
                work.push({ id: target, expanded: false });
              }
            });
          });
          continue;
        }
        var layer = 0;
        components[frame.id].forEach(function (path) {
          adjacency.get(path).forEach(function (to) {
            var target = componentOf.get(to);
            if (target !== frame.id && layerOfComponent.has(target)) {
              layer = Math.max(layer, layerOfComponent.get(target) + 1);
            }
          });
        });
        layerOfComponent.set(frame.id, layer);
        work.pop();
      }
    });
    // Invert so entry points render first (top/left).
    var rawLayers = nodePaths.map(function (p) { return layerOfComponent.get(componentOf.get(p)) || 0; });
    var maxRaw = 0;
    rawLayers.forEach(function (layer) { if (layer > maxRaw) maxRaw = layer; });
    var layers = {};
    nodePaths.forEach(function (p, i) { layers[p] = maxRaw - rawLayers[i]; });

    return {
      nodes: nodes,
      edges: edges,
      cycles: cycles,
      orphans: orphans,
      entryPoints: entryPoints,
      hubs: hubs,
      externalPackages: Array.from(externalPackages).sort(),
      unresolvedImports: unresolvedImports,
      layers: layers,
      stats: {
        fileCount: nodes.length,
        edgeCount: edges.length,
        cycleCount: cycles.length,
        orphanCount: orphans.length,
        externalCount: externalPackages.size,
        unresolvedCount: unresolvedImports.length,
        healthScore: healthScore(nodes.length, cycles.length, orphans.length, unresolvedImports.length),
      },
    };
  }

  /** Simple, explainable 0–100 score: cycles hurt most, then unresolved, then orphans. */
  function healthScore(fileCount, cycleCount, orphanCount, unresolvedCount) {
    if (fileCount === 0) return 100;
    var score = 100 - cycleCount * 18 - unresolvedCount * 6 - orphanCount * 4;
    return Math.max(0, Math.min(100, score));
  }

  function toMarkdownReport(result, title) {
    var lines = [];
    lines.push("# " + (title || "DepAtlas dependency report"));
    lines.push("");
    lines.push("- Files: **" + result.stats.fileCount + "**");
    lines.push("- Dependency edges: **" + result.stats.edgeCount + "**");
    lines.push("- Circular dependencies: **" + result.stats.cycleCount + "**");
    lines.push("- Orphan files: **" + result.stats.orphanCount + "**");
    lines.push("- External packages: **" + result.stats.externalCount + "**");
    lines.push("- Unresolved imports: **" + result.stats.unresolvedCount + "**");
    lines.push("- Health score: **" + result.stats.healthScore + "/100**");
    lines.push("");
    if (result.cycles.length) {
      lines.push("## Circular dependencies");
      result.cycles.forEach(function (cycle, i) {
        lines.push((i + 1) + ". " + cycle.map(function (p) { return "`" + p + "`"; }).join(" → "));
      });
      lines.push("");
    }
    if (result.orphans.length) {
      lines.push("## Orphan files");
      result.orphans.forEach(function (p) { lines.push("- `" + p + "`"); });
      lines.push("");
    }
    if (result.externalPackages.length) {
      lines.push("## External packages");
      result.externalPackages.forEach(function (p) { lines.push("- `" + p + "`"); });
      lines.push("");
    }
    if (result.unresolvedImports.length) {
      lines.push("## Unresolved imports");
      result.unresolvedImports.forEach(function (u) {
        lines.push("- `" + u.from + "` imports `" + u.specifier + "` (not found in the provided files)");
      });
      lines.push("");
    }
    lines.push("## Most connected files");
    result.hubs.forEach(function (h) { lines.push("- `" + h.path + "` — " + h.degree + " connections"); });
    lines.push("");
    lines.push("_Generated by DepAtlas._");
    return lines.join("\n");
  }

  var api = {
    normalizePath: normalizePath,
    extractSpecifiers: extractSpecifiers,
    parseProject: parseProject,
    isIgnoredDirectory: isIgnoredDirectory,
    selectProjectFiles: selectProjectFiles,
    projectFilesToParsed: projectFilesToParsed,
    projectFilesToText: projectFilesToText,
    SOURCE_EXTENSIONS: SOURCE_EXTENSIONS,
    IGNORED_DIRECTORIES: IGNORED_DIRECTORIES,
    MAX_SOURCE_FILE_BYTES: MAX_SOURCE_FILE_BYTES,
    MAX_SOURCE_FILES: MAX_SOURCE_FILES,
    resolveSpecifier: resolveSpecifier,
    stronglyConnectedComponents: stronglyConnectedComponents,
    analyze: analyze,
    healthScore: healthScore,
    toMarkdownReport: toMarkdownReport,
  };

  if (typeof module !== "undefined" && module.exports) module.exports = api;
  global.DepAtlas = api;
})(typeof window !== "undefined" ? window : globalThis);
