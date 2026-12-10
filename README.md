# MagMod Hook Lab

A small web app that produces ad hook and headline ideas for MagMod, the magnetic flash modifier system for photographers. It gives a marketer a fast pile of opening lines to pick from. It does not write finished ads.

Three sources of ideas, one interface:

1. **Seed library.** Hooks in `src/data/hooks.json`, tagged by persona, angle, pain point, format and tone. Works offline.
2. **AI (optional).** With your own Anthropic API key, Claude writes new hooks in the style of the library, tagged with the same taxonomy.
3. **Your reviews.** Upload a CSV or XLSX of customer reviews. The app finds the review column, groups what customers say into themes, pulls quotable lines and turns them into hooks that always show the original quote.

Everything runs in the browser. There is no backend and no account.

## One command setup

You need Node 20 or newer.

```bash
npm start
```

On a fresh clone this installs dependencies, starts the dev server and prints the address (http://localhost:5173 by default). To use another port: `npm start -- --port 4000`.

Other scripts:

| Command | What it does |
| --- | --- |
| `npm run dev` | Start the Vite dev server (no install step) |
| `npm run build` | Production build into `dist/` |
| `npm run preview` | Serve the production build |
| `npm test` | Unit tests, then the seed library check |
| `npm run test:unit` | Unit tests only |
| `npm run validate` | Seed library check only (add `-- --strict` to fail on warnings) |
| `npm run test:e2e` | Build, serve and drive the whole app in a real browser |
| `npm run samples` | Rebuild the sample and fixture XLSX files from their CSV twins |

## Features tour

### Generate

- Multi select filters for persona, angle, pain point, format and tone. Every filter starts on Any. **Clear all** resets them.
- A quantity slider from 1 to 50 and a live count of how many library hooks match the current filters.
- **Generate** filters the library, shuffles, removes duplicates and takes the number you asked for.
- If fewer hooks match than you asked for, the rest are filled with **near matches**: hooks that miss one filter (tone is given up first, persona last), then two, and so on. Each one carries a Near match badge that names the filter it misses.
- **Regenerate** draws again and puts whatever is on screen at the back of the queue, so you get fresh lines while the pool lasts.
- Results can be sorted as drawn, by score or A to Z.
- A small **Needs proof** badge marks lines with a claim, a number or a customer quote that must be checked against a real source. Hover or focus it for the explanation.

### AI mode

Add a key in Settings and the Source switch gains an **AI** option. See "AI mode and your API key" below.

### Library

Browse and search the whole seed library with the same filters, sorted by score, A to Z or file order. Search looks at the hook text, the product and every tag label.

### Reviews

Upload reviews, check the detected columns, read the themes and get review sourced hooks. See "Review ingestion" below.

### Favorites, copy and export

- The star on any hook saves it to **Favorites** (localStorage on this device). The tab shows a count.
- Every hook has a copy button. Every list has **Copy all**.
- **Export CSV** works on the current results, the library view, favorites and review hooks. Columns: hook, source, persona, angle, pain point, format, tone, product, score, needs proof, original quote, theme.
- The CSV is written with proper quoting, CRLF line ends and a UTF-8 byte order mark so Excel opens it cleanly. Cells that start with `=`, `+`, `-` or `@` are prefixed with a single quote so a spreadsheet never runs them as formulas.
- Duplicates are removed everywhere: exact repeats after normalising case and punctuation, and near duplicates (80 percent or more of the same word stems). This covers library draws, AI hooks checked against the library and against what is on screen, and review hooks checked against the library. When anything is removed the app says how many.

## AI mode and your API key

- Paste an Anthropic API key in **Settings**. The key is stored only in localStorage on this device, masked in the UI, and is only ever sent to api.anthropic.com. **Remove key** deletes it.
- The app uses the official `@anthropic-ai/sdk` package straight from the browser, with the model `claude-sonnet-5-5`. Requests are billed to your key.
- The prompt contains: a short brand digest (`src/lib/brandContext.js`), the writing rules (hooks not ads, under 12 words where possible, no generic fluff, no invented statistics or fake named testimonials, no em dashes), a never claim list taken from the research (no lifetime warranty, no "fits every flash", no newborn safety claims, no "cheap", no "no light loss" and so on), the filters you selected with their labels and descriptions, the full tag vocabulary, and 8 to 12 seed hooks as style anchors.
- Claude must answer in strict JSON (structured outputs with a JSON schema). Every hook is then checked: unknown taxonomy ids are repaired from your selected filters when possible, otherwise the hook is dropped. Dashes are stripped. Anything with a number is marked Needs proof. AI hooks are deduped against the library and the current results and carry an **AI** badge.
- If Claude returns fewer usable hooks than you asked for, library hooks top up the set and the app says so.
- **If anything goes wrong the app says what happened and falls back to the seed library**: no key, a rejected key (401), no permission (403), rate limit (429), no network, a timeout, an unreadable answer, a truncated answer or a refusal.
- Requests opt in to Anthropic's server side refusal fallback beta (`server-side-fallback-2026-07-01`), which lets Anthropic answer a declined request with a fallback model. If the API rejects that beta with a 400, the same request is sent once more without it.
- **Sharpen with Claude** on the Reviews tab sends the top quotes per theme (not the whole file) and asks for hooks tied to a quote by index. Anything Claude puts inside quotation marks that is not word for word in the review loses its quotation marks.

The app is fully usable with no key and no network. The automated tests never call the real API. They use a mocked `fetch` (unit tests) and intercepted requests (browser tests).

## Review ingestion

### File shapes that work

- `.csv`, `.tsv`, `.txt` or `.xlsx`, up to 25 MB. Old `.xls` workbooks are rejected with a message asking you to save as `.xlsx` or `.csv`.
- CSV details handled: UTF-8 with or without a byte order mark, UTF-16 with a byte order mark, comma, semicolon, tab or pipe delimiters (auto detected), quoted fields that contain delimiters, quotes and line breaks, blank rows, ragged rows, missing or repeated header names, and files with no header row.
- XLSX: every sheet is read and the one whose best column looks most like review text is used.
- One column must hold the review text. A rating column (1 to 5, or 1 to 10, or values like "4 stars" and "5/5") and a product column are optional and are picked up when present.

### What happens

1. **Column detection.** Each column is scored on header hints (review, body, comment, feedback and so on) and on its contents: average length, words per cell, share of unique values and share of cells that read like sentences. The best column is preselected. You can override all three columns from dropdowns, with a preview of the chosen text column.
2. **Mining.** Reviews are split into sentences. Each sentence is scored for how quotable it is (length, first person voice, emotion, concrete detail, a before and after turn) and matched against plain language word lists.
3. **Themes.** The word lists are linked at runtime to whatever angles and pain points exist in `taxonomy.json`. Angles and pain points that no list covers get a theme from their own id words, and frequent terms that fit nowhere become "Also mentioned" themes. Each theme shows a review count, a positive and negative split and its top quotes. Pain points and repeated emotional phrases are listed beside them.
4. **Hooks.** Each theme yields a few hooks in different formats: the customer's own words in quotation marks, a pain call out, a question, a before and after line or a bold claim. Every hook is tagged **Review sourced** and shows the **original quote** and the theme underneath.

Rules the review hooks follow:

- **Words inside quotation marks are always an exact slice of the review.** Nothing is paraphrased inside quotation marks, offline or with Claude.
- Lines without quotation marks are written from the theme. The review that raised the theme is shown under them.
- Pain told in a happy review ("I used to dread receptions") is treated as the old way of working and can be quoted back as a pain hook.
- Pain in a low star review is treated as a complaint about the product. Themes that are mostly complaints are shown, flagged and kept out of the hooks. If the file holds reviews of somebody else's product, tick **Use low star complaints as pains**.
- Hooks that quote or paraphrase a customer are marked Needs proof.

Files with no usable text column, empty files, images and other non spreadsheet files get a clear error. A file whose text does not read like reviews still loads, with a warning. Mining runs in small chunks so a file with thousands of rows does not freeze the page.

### Sample reviews are synthetic

`public/samples/sample-reviews.csv` and `public/samples/sample-reviews.xlsx` (the **Load sample reviews** buttons) are synthetic. They were written for this demo and are not real customer reviews. The same is true of the fixtures in `tests/fixtures/`. Do not use them as proof for any claim. The app shows this note beside the sample button and flags the loaded file as synthetic.

## Data files and how to extend them

Both files are read at build time. Nothing in the app code names a specific persona, angle, format, tone or pain point, so you can add, rename or remove entries freely.

### `src/data/taxonomy.json`

Five lists: `personas`, `angles`, `formats`, `tones`, `painPoints`. Every entry needs an `id` and a `label`. A `description` is shown as a tooltip on the filter and is sent to Claude. Formats may carry an `example`. Extra fields are ignored by the app.

```json
{ "id": "wedding", "label": "Wedding", "description": "..." }
```

### `src/data/hooks.json`

An array of hooks:

```json
{
  "id": "h0001",
  "text": "Your flash isn't the problem. Your modifier is.",
  "personas": ["wedding", "event"],
  "angle": "creative-looks",
  "painPoint": "harsh-flash",
  "format": "contrarian",
  "tone": "bold",
  "product": "MagSphere",
  "needsProof": false,
  "score": 8
}
```

`personas` takes 1 to 3 ids. `angle`, `painPoint`, `format` and `tone` take one id each. `product` is a name or an empty string. `score` is 1 to 10.

After editing either file run:

```bash
npm run validate
```

It checks the schema and every taxonomy id, unique ids, duplicate and near duplicate text, and em or en dashes. It prints word count statistics, a coverage table per persona, angle, pain point, format and tone, and the empty persona by angle and persona by format cells. Schema errors and duplicates exit non zero. A library under 300 hooks or empty coverage cells only warn, unless you pass `--strict`.

### Other things you can change

- `src/lib/brandContext.js`: the brand digest, product names, writing rules and never claim list sent to Claude. It was written from `research/customers.md` and `research/taxonomy.md`, so update it when the research changes.
- `src/lib/reviewLexicon.js`: the word lists and offline hook templates used for review mining.

## Tests

```bash
npm test
```

Runs the unit tests with the Node test runner (`tests/*.test.mjs`) and then the seed library check. Covered: CSV parsing and writing, column detection including an odd header fixture, sentence scoring, theme linking, mining, review hook building with the word for word assertion, complaint handling, dedupe, filtering and near match relaxation, prompt and schema building, validation and repair of Claude responses, every fallback path with a mocked `fetch`, CSV export escaping, storage and the library validator itself.

```bash
npm run test:e2e
```

Builds the app, serves it with `vite preview` on a free port and drives every feature in Chromium at 1280 px and at 375 px: generate with filters, the slider, near matches, regenerate, sorting, favorites across a reload, copy (read back from the clipboard), CSV downloads (parsed and compared with the screen), the library, the sample CSV and XLSX, the odd header fixtures through the file picker and through drag and drop, bad files, a 6,000 row file, the API key life cycle, the AI path with a canned response (asserting the model, headers and prompt), a 401 and a network failure with fallback, Sharpen with Claude, keyboard use, tap target sizes, horizontal overflow and console errors. Screenshots are saved to `e2e-artifacts/` (or `E2E_SCREENSHOT_DIR`).

The browser test needs Playwright with Chromium. It is not a dependency of this project. If it is not already available to Node on your machine:

```bash
npm i -D playwright && npx playwright install chromium
```

## Project structure

```
index.html                 Page shell, loads the MagMod design tokens
public/assets/             MagMod design system: colors_and_type.css, Gotham Pro, logos
public/samples/            Synthetic sample reviews (CSV and XLSX)
research/                  Customer research notes (not used at runtime)
scripts/start.mjs          One command start
scripts/validate-hooks.mjs Seed library check
scripts/e2e.cjs            Browser test
scripts/make-sample-xlsx.mjs  Rebuilds the XLSX samples from the CSV files
src/main.jsx, src/App.jsx  App shell: tabs, favorites, API key, announcements
src/styles.css             Layout and components on top of the design tokens
src/context.js             Shared app context
src/components/            GenerateTab, LibraryTab, ReviewsTab, FavoritesTab, SettingsTab,
                           FilterPanel, HookList, HookCard, icons
src/data/                  taxonomy.json, hooks.json and index.js (the only loader)
src/lib/text.js            Normalising, tokenising, dash checks
src/lib/taxonomy.js        Filter dimensions and matching
src/lib/dedupe.js          Exact and near duplicate detection
src/lib/generator.js       Offline draw, near match relaxation, sorting
src/lib/claude.js          Prompts, the API call, response validation, fallback
src/lib/brandContext.js    Brand digest and writing rules for Claude
src/lib/csv.js             CSV parser and writer
src/lib/xlsx.js            XLSX reading (read-excel-file, loaded on demand)
src/lib/ingest.js          File bytes to a table, with readable errors
src/lib/reviews.js         Column detection, mining, themes, review hooks
src/lib/reviewLexicon.js   Word lists and offline hook templates
src/lib/exportHooks.js     CSV export
src/lib/storage.js         localStorage wrapper, key masking
src/lib/clipboard.js       Copy helper
tests/                     Unit tests and fixtures
```

## Notes and limits

- Favorites and the API key live in this browser's localStorage. Clearing site data removes them. Anyone who can use this browser profile can use a saved key.
- XLSX files are read with `read-excel-file`, loaded only when a workbook is opened. The Anthropic SDK is loaded only on the first AI request.
- Review mining is rule based and English only. It is good at surfacing themes and quotable lines, and it will sometimes pair a theme line with a quote that is only loosely related. Read the quote before you use the hook.
- The seed library is the quality bar for AI generation. A thin library gives Claude fewer style anchors.
