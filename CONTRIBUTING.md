# Contributing

Thanks for helping improve order-activation-gate.

## Development

```bash
npm test        # node --test with a mock KV, no Cloudflare account needed
npm run build   # embed gate/content HTML into dist/worker.js
```

The worker itself is intentionally dependency-free and single-file
(`src/worker.js`). Please keep it that way: new runtime dependencies
need a strong justification.

## Pull requests

- Keep changes focused; one concern per PR.
- Add or update tests for behavior changes (`test/worker.test.mjs`).
- Never commit real access codes, admin keys, order numbers, or a real
  `src/content.html` (it is gitignored on purpose).
- Update the README (both English and 中文 sections) when configuration
  or API behavior changes.

## Reporting issues

Use the issue templates. For anything security-sensitive (a way to
bypass activation, leak tokens, etc.), please do not open a public
issue with exploit details — contact the maintainer first so a fix can
ship before details are public.
