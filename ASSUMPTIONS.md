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

## Research limits

22. The build environment's network policy blocked every direct page fetch (magnetmod.com, slrlounge.com and others), and the owner was not available to approve wider access. The Researcher worked from web search results and excerpts only. Nothing in `research/customers.md` is a page verified verbatim quote. Phrases are tagged as search excerpts or paraphrases and are used as language inspiration, never printed as customer quotes.
23. Product facts and prices in the research are search sourced as of 2026-12-10. Confirm on the live product page before any of them appears in an ad.
24. Claims the team was told never to make: lifetime warranty, indestructible, fits every flash, safe for newborns, affordable. The research shows a 1 year limited warranty with a 30 day guarantee, real fit complaints on some round head flashes, and price as the top objection.
25. Reddit and YouTube did not surface in search, so those communities are under represented. Rerunning the research with those hosts allowed would sharpen the language bank.

## QA rounds

26. Hook QA used two independent reviewers who wrote none of the lines: Critic A graded scroll stopping power 1 to 10, Critic B audited claims, proof flags and tag accuracy. Round one: 412 candidates, 300 scored 7 or higher, 112 were killed and sent to a rewrite round graded by a third reviewer who had not seen the earlier grades.
27. Proof flags are stricter than the Strategist's rule. Because the research is search sourced, every Stat hook, every Testimonial hook and every hook that states a price carries `needsProof`, even when the number matches a product fact in the research.
28. Hook ids (`h0001` style) follow the candidate slot they were written for, so ids have gaps where a line was killed and never replaced.
29. A usage limit interrupted the Engineer and Critic B mid run. Both were resumed from their saved state. No work was redone from scratch.
30. Round two used the strict minimum of all critics. Any line a critic scored under 7 went back, including control lines the first critic had already passed. Round three was the last attempt at those slots. A slot that failed three times was dropped for good instead of being waved through.
31. "Under 12 words where possible" was first read as 12 or fewer, and the writers wrote to the limit: 229 of 384 lines landed on exactly 12. That misses the point of the brief, so two editors ran a tightening pass with a never worse rule. Each tightened line was graded blind against its original by a critic, and it replaced the original only if it scored at least as well. Lines that only work at 12 or more words stayed as they were.
32. A hook's stored score is the lowest score any critic gave the final text, so the numbers lean harsh on purpose.

## Engineering choices

33. Vite was upgraded from 5 to 8 to clear advisories in the old dev server. `npm audit` reported 0 vulnerabilities at build time.
34. The Claude call goes through the official `@anthropic-ai/sdk`, loaded on demand, with browser use switched on and the base URL pinned to `api.anthropic.com`. SDK 1.x sends the key as an `Authorization: Bearer` header. That is expected.
35. Server side refusal fallback is on for AI generation (`fallbacks: "default"`). If the model declines a request, the API can route it to a fallback model, and if anything still fails the app drops to the offline library. Remove that one option in `src/lib/claude.js` if you do not want it.
36. Favorites are keyed by normalized hook text, not id, so a favorite survives a library rebuild and a seed line and an identical AI line count as one favorite.
37. Review uploads are capped at 25 MB and accept CSV, TSV, TXT and XLSX. Legacy `.xls` is rejected with a message telling you to resave.
38. Review mining is picky on purpose. A review line only becomes a hook if the app's own scorer grades it 7 or higher, each quote sits under one hook, and at most 24 are shown. A small file gives a few hooks, not a padded list. Complaint themes are mined and shown, but they only become hooks when you tick the box, because a complaint quoted in an ad needs a human decision.
39. End to end tests use the Playwright that ships with the build environment. It is not a project dependency, so `npm run test:e2e` needs Playwright and Chromium available on the machine. Unit tests and the library validator need nothing extra.
40. After the tightening pass the library stood at 402 hooks. 10 of the 412 slots stayed empty after three failed attempts.
41. One persona by angle cell has no hook: pro switching gear by fear of flash. A working pro who is scared of flash is not a real customer, so nobody forced a line into it. The generator's near match relaxation covers that filter combination.
42. The QA Critic who signs the report then graded all 402 lines, not a sample. 14 scored under 7 and were removed, 1 was removed for leaning on a never claim (magnetic pieces cannot get lost), and 20 were removed because another line did the same idea better. Two lines that shared an idea were kept because each was the only line in its persona by angle cell and the critic scored both 7 or higher.
43. Final seed library: 369 hooks. Every stored score is the lowest any critic gave that line: 181 at 7, 169 at 8, 19 at 9. 238 are under 12 words, 355 are 12 or fewer, 14 run longer. 102 carry Needs proof. Every persona, angle, format, tone and pain point is covered, and every persona by format cell has a hook.
44. Lines that imply a fit across flash brands (h0018, h0348) were kept but flagged Needs proof. Check them against the MagMod fit guide before they run.
45. The app went through three QA rounds. Round one: changes required (3 Majors, all in review ingestion). Round two: signed off with Minors open. I sent it back anyway, because several open Minors could put text that is not a customer's intact words inside quotation marks. Round three verified those fixes. `QA_REPORT.md` has the full history.
46. Usage limits cut the team off three times during the build. Each time the agents were resumed from saved state and their partial work was rechecked before it was trusted.
