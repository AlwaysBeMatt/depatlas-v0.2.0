# Contributing to DepAtlas

Thanks for stopping by! DepAtlas is intentionally small and dependency-free —
keeping it that way is a feature.

## Ground rules

- **No runtime dependencies, no build step.** The app must keep working by
  opening `index.html`.
- **Logic goes in `src/graph.js`, rendering in `src/app.js`.** If it can be
  tested without a DOM, it belongs in `graph.js`.
- **Every behaviour change ships with a test.** Run `npm test` before opening
  a PR; all tests must pass.
- **Never guess silently.** Unresolvable imports and aliases are reported to
  the user, not papered over.

## Development

```bash
npm test          # unit tests (node:test, nothing to install)
npx serve .       # or just open index.html
```

## Good first contributions

- A new built-in sample project in `src/app.js`
- A parser edge case, ideally as a failing test first
- Accessibility improvements (keyboard flow, screen-reader list view)
- A parser for another language (Python, Go) behind the same graph API

## Pull requests

Keep PRs focused, describe the user-visible change, and include the test
output. Screenshots are appreciated for UI changes.
