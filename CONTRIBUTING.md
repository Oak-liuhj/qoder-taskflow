# Contributing to Taskflow

Thanks for taking the time to contribute. Taskflow is a Qoder plugin: a
persistent task tree with delegation to visible sub-sessions, packaged as a
Qoder plugin (connector + hook + skill + panel).

## Development

Requirements: Node.js 20+ (CI also exercises 18, 22 and 24) and npm.

```bash
npm ci
npm test        # unit + jsdom panel tests; regenerates the locale bundle first
npm run build   # dist/qoder-taskflow/ + versioned zip + SHA256SUMS
npm run check   # npm test + release validation (what CI runs)
```

Useful docs: `docs/DEVELOPMENT.md` (architecture and internals),
`docs/i18n.md` (UI localization), `docs/PUBLISHING.md` (packaging).

## UI strings and translations

The panel UI is localized with JSON catalogs in `src/qoder/locales/`. `en.json`
is the source of truth; `zh-CN.json` keeps the original Chinese strings.

- **Changing or adding UI text:** edit `en.json` first, then update every other
  locale file. A `test/locales.test.mjs` parity test requires every locale to
  have exactly the same keys and `{placeholder}` sets; untranslated values may
  temporarily reuse the English text.
- **Adding a language:** copy `en.json` to `src/qoder/locales/<tag>.json`,
  translate, run `npm test`, open a PR. That is the whole flow - the build
  discovers locale files automatically. Details: `docs/i18n.md`.
- **Never** translate user-generated content (task titles, goals, reports) and
  never concatenate sentences in code; use one key with placeholders.

## Code contributions

- Keep changes focused. One PR per concern (feature, fix, locale, docs).
- Match the existing style: ES modules, zero runtime dependencies outside
  React and the MCP SDK, no new dependencies without a clear reason.
- Add or update tests for behavior changes (`node --test`, `test/*.test.mjs`).
- Run `npm run check` before opening a PR; CI runs it on Linux and Windows.

## Commit messages

Follow Conventional Commits (`feat:`, `fix:`, `docs:`, `test:`, `chore:` ...).
A `Signed-off-by` line is welcome but not required.

## Security and privacy

- Never commit tokens, API keys or private project data. `settings.json`-style
  files are user-local and must stay out of the repo.
- Task data written by the plugin lives under the Qoder plugin data directory,
  not in this repository.

## License

Taskflow is Apache-2.0 (see `LICENSE` and `NOTICE`). By contributing you agree
that your contributions are licensed under the same terms.
