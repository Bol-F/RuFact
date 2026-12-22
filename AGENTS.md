<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# Backend and ML guide

Before you change the server routes (`app/api/*`), `lib/server/*`, the language routing
(`lib/text-language*.ts`) or the Python ML service in `ml/`, read
[`docs/BACKEND_AND_ML.md`](docs/BACKEND_AND_ML.md). It covers the request flow, the routing
rules (one source check with the same evidence rules for Uzbek, Russian and English; the ML
classifier rates style only when a Russian or English client asks for no source check, and never
Uzbek), the contracts, the invariants you must not break, and how
to run, test and retrain.
