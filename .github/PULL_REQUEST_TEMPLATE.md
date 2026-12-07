## Summary

What changed and why (one or two sentences).

## Checklist

- [ ] `npm run check` passes locally (tests + release validation)
- [ ] Behavior changes have tests
- [ ] For UI text: `en.json` updated first, every other locale file updated
      (key set + `{placeholders}` match `en.json`; see `docs/i18n.md`)
- [ ] For a new language: file is `src/qoder/locales/<tag>.json`, values
      translated or intentionally left as English for a follow-up
- [ ] Screenshots for visible UI changes (before / after)
- [ ] No secrets, tokens or private data in the diff
