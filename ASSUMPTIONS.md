# Assumptions log

Every call made without sign off during the autonomous build of MagMod Hook Lab. Newest decisions are appended to the section they belong to.

## Scope and product

1. The repo already held a small Vite + React app ("Hook Forge", Hormozi style templates) plus the MagMod design system (Gotham Pro, color tokens, logos). I treated the request as a replacement: Hook Lab takes over the repo, the old template app is removed, the design system assets stay.
2. "Hooks, not finished ads" means one line openers and headlines. No body copy, no CTAs, no ad layouts.
3. "Under 12 words where possible" is enforced as a target, not a hard cap. The validator reports word counts and the QA Critic penalizes length.
4. Tone was listed as a filter but no tone list was given. I chose five: Bold, Witty, Empathetic, Urgent, Expert.
5. Pain points were not listed. The Strategist derived them from the research (see `research/taxonomy.md`).
6. Each hook carries exactly one angle, one pain point, one format, one tone, and one to three personas. Multi tagging everything would make filters meaningless.

## Truth in advertising

7. Seed hooks in the Stat and Testimonial formats are ideas, not evidence. Any hook that leans on a number or a customer style claim is flagged `needsProof` and shows a "Needs proof" badge in the app. Swap in a real stat or a real review before it runs. The team was told not to invent statistics or named customers.
8. Review sourced hooks only quote words that appear verbatim in the uploaded review. The offline miner never rewrites text inside quotation marks, and the original quote is always shown beside the hook.
9. `public/samples/sample-reviews.csv` (and the XLSX twin) is synthetic demo data written for this project. It is labeled as synthetic in the README and in the UI. It is not real customer feedback and should never be used as ad proof.
10. "Real customer phrases" in `research/customers.md` are marked as verbatim only when the Researcher actually read them on a fetched page. Everything else is labeled as a paraphrase.

## Technical

11. Stack: kept Vite + React 18 because it was already there. No backend. The app is static and can be deployed anywhere.
12. "Runs with one command" means `npm start` on a fresh clone. The start script installs dependencies when `node_modules` is missing, then starts Vite.
13. AI generation calls the Anthropic Messages API straight from the browser with model `claude-sonnet-5-5`, as requested. The API key lives in `localStorage` on the device and is sent only to `api.anthropic.com`. This is fine for an internal tool on a trusted machine. It is not how you would ship a public product, where the key belongs behind a server.
14. No API key was available in the build environment, so the live Claude call could not be exercised. The AI path is covered with intercepted requests in the end to end tests (request shape, model id, headers, response handling, failure fallback).
15. Offline mode is the default and the fallback. Any AI failure (no key, bad key, rate limit, network, malformed response) falls back to the seed library with a visible message.
16. XLSX parsing uses a maintained reader loaded on demand rather than the `xlsx` 0.18.x npm package, which carries unpatched advisories.
17. Dedupe is two stage: exact match on normalized text, then near duplicate detection on token overlap. It runs across seed, AI and review sourced hooks.
18. CSV export guards against spreadsheet formula injection by prefixing cells that start with `=`, `+`, `-` or `@`.

## Process

19. The team ran as subagents: Researcher, Strategist, Copywriters (split by persona group to keep quality up), Engineer, and a QA Critic that had no part in writing the hooks or the code it graded.
20. QA bar: every seed hook must score 7 or higher on scroll stopping power from the Critic. Anything lower was killed or sent back for a rewrite.
21. Writing style across docs, UI and hooks follows the owner's preference: no em dashes, no en dashes, hyphens only where a compound really needs one.
