# MagMod Hook Lab

A small web app that produces ad hook and headline ideas for MagMod, the magnetic flash modifier system for photographers. It gives a marketer a fast pile of opening lines to pick from. It does not write finished ads.

Three sources of ideas, one interface:

1. **Seed library.** Hooks in `src/data/hooks.json`, tagged by persona, angle, pain point, format and tone. Works offline.
2. **AI (optional).** With your own Anthropic API key, Claude writes new hooks in the style of the library, tagged with the same taxonomy.
3. **Your reviews.** Upload a CSV or XLSX of customer reviews. The app finds the review column, groups what customers say into themes, pulls quotable lines and turns the strongest into a short list of hooks that each show the review behind them.

Everything runs in the browser. There is no backend and no account.

## One command setup

You need Node 20.19 or newer in the 20 line, or Node 22.12 or newer (`^20.19.0 || >=22.12.0`, the range Vite 8 supports). `npm start` checks this first and stops with a plain message if your Node is older.

```bash
npm start
```

On a fresh clone this installs dependencies with `npm ci`, so you get exactly the versions in `package-lock.json` (plain `npm install` is used only when there is no lockfile). It then starts the dev server and prints the address (http://localhost:5173 by default). To use another port: `npm start -- --port 4000`.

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
| `npm run samples` | Rebuild the sample and fixture XLSX files from their CSV twins. The output is the same bytes on every run, and a file that did not change is not rewritten |

## Features tour

### Generate

- Multi select filters for persona, angle, pain point, format and tone. Every filter starts on Any. **Clear all** resets them.
- A quantity slider from 1 to 50 and a live count of how many library hooks match the current filters.
- **Generate** filters the library, shuffles, removes duplicates and takes the number you asked for.
- If fewer hooks match than you asked for, the rest are filled with **near matches**: hooks that miss one filter (tone is given up first, persona last), then two, and so on. Each one carries a Near match badge that names the filter it misses.
- **Regenerate** draws again and puts whatever is on screen at the back of the queue, so you get fresh lines while the pool lasts.
- Results can be sorted as drawn, by score or A to Z.
- If you change a filter after a draw, a note above the results says they were drawn with the old filters and offers a **Regenerate** button.
- A small **Needs proof** badge marks lines with a claim, a number or a customer quote that must be checked against a real source. Hover or focus it for the explanation.

### AI mode

Add a key in Settings and the Source switch gains an **AI** option. See "AI mode and your API key" below.

### Library

Browse and search the whole seed library with the same filters, sorted by score, A to Z or file order. Search looks at the hook text, the product and every tag label.

### Reviews

Upload reviews, check the detected columns, read the themes and get review sourced hooks. See "Review ingestion" below.

### Favorites, copy and export

- The star on any hook saves it to **Favorites** (localStorage on this device). The tab shows a count.
- If the browser cannot save (storage is full, or blocked as in some private windows), a notice stays at the top of the page, each new favorite says it is kept for this tab only, and Settings stops saying the key is stored on this device.
- Favorites are shared between open tabs: a change in one tab shows up in the others, and two tabs never overwrite each other.
- Saved favorites are checked field by field when they are read. A damaged entry is skipped and counted on the Favorites tab instead of breaking the page.
- Every hook has a copy button. Every list has **Copy all**.
- **Export CSV** works on the current results, the library view, favorites and review hooks. Columns: hook, source, persona, angle, pain point, format, tone, product, score, needs proof, original quote, theme.
- The CSV is written with proper quoting, CRLF line ends and a UTF-8 byte order mark so Excel opens it cleanly. Cells that start with `=`, `+`, `-` or `@` are prefixed with a single quote so a spreadsheet never runs them as formulas.
- Duplicates are removed everywhere: exact repeats after normalising case and punctuation, and near duplicates (80 percent or more of the same word stems). This covers library draws, AI hooks checked against the library and against what is on screen, and review hooks checked against the library. When anything is removed the app says how many.

## AI mode and your API key

- Paste an Anthropic API key in **Settings**. The key is stored only in localStorage on this device, masked in the UI, and is only ever sent to api.anthropic.com. **Remove key** deletes it.
- The key is checked when you paste it, when you save it and again before every request. Spaces, line breaks, invisible characters and quotation marks around it are removed. A key with any character outside printable ASCII is refused with a message about the key, and is never sent.
- The app uses the official `@anthropic-ai/sdk` package straight from the browser, with the model `claude-sonnet-5-5`. Requests are billed to your key.
- The prompt contains: a short brand digest (`src/lib/brandContext.js`), the writing rules (hooks not ads, under 12 words where possible, no generic fluff, no invented statistics or fake named testimonials, no em dashes), a never claim list taken from the research (no lifetime warranty, no "fits every flash", no newborn safety claims, no "cheap", no "no light loss" and so on), the filters you selected with their labels and descriptions, the full tag vocabulary, and 8 to 12 seed hooks as style anchors.
- Claude must answer in strict JSON (structured outputs with a JSON schema). Every hook is then checked: unknown taxonomy ids are repaired from your selected filters when possible, otherwise the hook is dropped. Em dashes, en dashes and double hyphens are replaced: a comma for a break in a sentence, "to" for a number range and a plain hyphen inside a compound. Two words are never glued together. Anything with a number is marked Needs proof. AI hooks are deduped against the library and the current results and carry an **AI** badge.
- The never claim list is also enforced in code (`src/lib/claims.js`). A hook that makes one of those claims, such as "Fits every flash ever made, guaranteed unbreakable", is dropped, and the notice says how many were removed and which claims they made. The check is a list of patterns, so a rewording nobody thought of can still get through. Read every AI hook before you use it.
- An AI hook whose tags fall outside the filters you selected is kept only as a near match, with the same Near match badge library hooks get. It is never shown as an exact match.
- If Claude returns fewer usable hooks than you asked for, library hooks top up the set and the app says so. If every hook Claude sent was a repeat of something on screen or in the library, the app says that too.
- Each request is sent once. There are no automatic retries. While it runs the app shows the seconds waited, the point where it will give up, and a **Cancel** button. The wait limit grows with the number of hooks, from 46 seconds for one hook to 75 seconds for fifty, and is 60 seconds for Sharpen. Cancelling or timing out leaves you with library hooks (or, for Sharpen, the hooks you already had).
- **If anything goes wrong the app says what happened and falls back to the seed library**: no key, a damaged key, a rejected key (401), no permission (403), a request Anthropic did not accept (400, shown with the message Anthropic sent, cut to 240 characters), rate limit (429), no network, a timeout, an unreadable answer, a truncated answer or a refusal.
- Requests opt in to Anthropic's server side refusal fallback beta (`server-side-fallback-2026-07-01`), which lets Anthropic answer a declined request with a fallback model. If the API answers 400 and its message is about that beta or about fallbacks, the same request is sent once more without it. Any other 400 is not retried.
- **Sharpen with Claude** on the Reviews tab sends the top quotes per theme (not the whole file) and asks for hooks tied to a quote by index. A sharpened hook that puts words in quotation marks (straight, curly, single or guillemets) that are not word for word in its review is dropped, and so is one that says a customer said something without quoting the review ("Her words: ...", "According to one wedding shooter ...", "Real customer, real words: ..."). Asterisks or underscores around a phrase count as quotation marks. A sharpened line written in the first person with no quotation is marked Needs proof. This check is also a list of patterns, so read the review under a sharpened hook before you use it. The notice gives the counts: how many hooks were added and how many were left out, and why.

The app is fully usable with no key and no network. The automated tests never call the real API. They use a mocked `fetch` (unit tests) and intercepted requests (browser tests).

## Review ingestion

### File shapes that work

- `.csv`, `.tsv`, `.txt` or `.xlsx`, up to 25 MB. The size is checked before the file is read. Old binary `.xls` workbooks are rejected with a message asking you to save as `.xlsx` or `.csv`.
- The content decides, not the file name. A workbook saved with a `.csv` name is read as a workbook, and a text file named `.xls` is read as text. Both get a note on screen.
- Encodings: UTF-8 with or without a byte order mark, UTF-16 (little or big endian) with a byte order mark, UTF-16 without one when the byte pattern makes it plain, and Windows 1252 or Mac Roman when the bytes are not valid UTF-8 (whichever of the two reads as ordinary text). A UTF-8 file with a few bad bytes stays UTF-8. The summary line names the encoding whenever it is not UTF-8, and a guessed encoding gets a warning. The app never shows a sentence as a quote when it holds a character that could not be read, or looks wrongly decoded. When the guess between encodings is not clear cut (a file in some other encoding, such as Windows 1250), the warning says so and every sentence with an accented letter, a curly quotation mark or any other special character is kept out of quotes. This check is a set of patterns, so if a file was not UTF-8, read the quotes before you use them.
- CSV details handled: comma, semicolon, tab or pipe delimiters (auto detected), quoted fields that contain delimiters, quotes and line breaks, blank rows, ragged rows, and missing or repeated header names. A quotation mark that is opened and never closed ends at the end of its line, with a warning, so one typo cannot swallow the rest of the file. A quoted cell is judged to be unclosed when it runs past 60 line breaks and the lines inside it read like rows of the table; a long review with many line breaks stays one cell.
- Header row: the first row is judged against the rows under it, column by column (a label above numbers or dates, a known header word, a survey question of any length). A long survey question or prompt ("We would love to hear how...") is kept as the column name and is never mined as a review. A file with no header row keeps its first row as data, and the app says so. When a first row could be either a column title or a review, the app says which way it read it, and a first row read as a review in that case is counted in the themes but never quoted. Title lines and blank rows above the table are set aside and listed, in CSV files as well as workbooks.
- XLSX: every sheet is read. The sheet whose best column looks most like review text is used, and other sheets with the same column names are read with it (one sheet per year or per product). The summary names the sheets that were used and lists every sheet that was not, with the reason: empty, no review text, or different columns. There is no sheet picker, so to mine a sheet with different columns, save it as its own file.
- One column must hold the review text. A rating column (1 to 5, or 1 to 10, or values like "4 stars" and "5/5") and a product column are optional and are picked up when present. A Pros and Cons pair is read together as one review, and everything in the Cons column is treated as a complaint.
- A single cell is mined up to its first 6,000 characters. Longer cells are cut at a sentence or word boundary and counted in a note.

### What happens

1. **Column detection.** Each column is scored on header hints (review, body, comment, feedback and so on) and on its contents: average length, words per cell, share of unique values and share of cells that read like sentences. The best column is preselected. You can override all three columns from dropdowns, with a preview of the chosen text column.
2. **Mining.** Reviews are split into sentences. Each sentence is scored for how quotable it is (length, first person voice, emotion, concrete detail, a before and after turn) and matched against plain language word lists.
3. **Themes.** The word lists are linked at runtime to whatever angles and pain points exist in `taxonomy.json`. Angles and pain points that no list covers get a theme from their own id words, and frequent terms that fit nowhere become "Also mentioned" themes. Each theme shows a review count, a positive and negative split and its top quotes. Pain points and repeated emotional phrases are listed beside them.
4. **Hooks.** Quality beats count: the sample file gives 24 hooks, a file with one review gives one or two. Every sentence that can stand alone is graded from 1 to 10 on signals the code can compute (a scene, a comparison with something everyday or a number, things and people to picture, feeling, another person's reaction, work that paid off, a turn from the old way, six to fourteen words, no stock phrase such as "game changer", not a spec sheet line or a bare list). Nothing under 7 is shown, and the page says how many lines were left out.

There are two kinds of review hook, and every card says which it is:

- **Customer words.** One sentence, or one complete clause, from one review, in quotation marks and word for word. The card shows the full sentence under the caption "Original quote". A struggle with the old way may open with "Sound familiar?", at most twice per run. Praise never does.
- **Written line.** A line written for a theme, with no quotation marks. It is only shown above a review that backs that exact line: same subject, the right polarity (a pain line needs a struggle, a praise line needs praise) and every concrete noun of the line present in the review. That review is shown under the caption "Review behind this line", as support and not as the source. At most four per run, two per shape and one per theme. In a CSV export the source column reads "Review sourced" for customer words and "Written from reviews" for written lines.

Rules the review hooks follow:

- **Offline, words inside quotation marks are always an exact slice of one review.** Nothing is paraphrased inside quotation marks. The slice is taken from the text as the app decoded it, so check the encoding note if a file was not UTF-8.
- A review sentence sits under one hook only, so there are never more hooks than distinct quotes. At most two hooks come from one review and three from one theme.
- A quote is a whole thought of six to twenty words. A sentence that is too long is cut only at a real clause boundary, and it is skipped if no part stands alone. Spans that open with "it", "this" or "they" with nothing named are skipped. An opening "it" is allowed only in praise, and only when the review has just named the product.
- A quote that asserts something MagMod does not claim (fits every flash, indestructible, lifetime warranty, safe for newborns, no light loss and similar) is never used as a headline. The list lives in `src/lib/claims.js`.
- Pain told in a happy review ("I used to dread receptions") is treated as the old way of working and can be quoted back as a pain hook.
- Pain in a low star review is treated as a complaint about the product. Themes that are mostly complaints (more than half of their sentences, from at least two reviews) are shown and flagged. No line is written for them and neither their complaints nor their praise are quoted; only a story about the old way of working, told in a happy review, can still be quoted from one. If the file holds reviews of somebody else's product, tick **Use low star complaints as pains**.
- Hooks that quote or paraphrase a customer are marked Needs proof.

Files with no usable text column and empty files get a clear error. Files that are not spreadsheets are recognised by their content, whatever they are called: images, PDFs, fonts, audio, video, archives and other binary data are refused by name, and JSON (one document or one object per line), SVG, HTML and XML files each get their own message. A file type known only by a few letters at its start (`ID3`, `GIF8`, `OTTO`, `%PDF` and the like) is refused only when binary data follows, so a CSV whose first cell happens to be one of those is read. A notes file with headings and bullet points loads as one column, with a warning. A file whose text does not read like reviews still loads, with a warning.

Parsing and mining run in slices and hand control back to the page between them, by character count as well as by row count, so neither thousands of rows nor one enormous cell stalls the page for long. A 24 MB file of 160,000 rows took about 15 seconds in Chromium on the build machine, with the longest pause about one second. One very large cell can pause the page for closer to two seconds.

A file dropped anywhere on the page is read by the Reviews tab while that tab is open, and is never opened by the browser in place of the app. Only one file is read at a time; when several are dropped, the app names the one it read and says how many it ignored.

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
- `src/lib/reviewLexicon.js`: the word lists used for review mining, and the written lines with the words a review must contain to back each one.

## Tests

```bash
npm test
```

Runs the unit tests with the Node test runner (`tests/*.test.mjs`) and then the seed library check. Covered: CSV parsing and writing, column detection including an odd header fixture, sentence scoring, theme linking, mining, review hook building with the word for word assertion, the 7 out of 10 bar, grounding of written lines, the never claim guard, complaint handling, messy uploads (header rows, encodings, binary files, damaged quotes, title rows, multi sheet workbooks; fixtures in `tests/fixtures/qa/`), dedupe, filtering and near match relaxation, prompt and schema building, validation and repair of Claude responses, every fallback path with a mocked `fetch`, cancel and the wait limit, the single attempt rule, API key checks, the never claim check on AI hooks, AI near matches, quotation checks for Sharpen, dash cleanup, CSV export escaping, storage that is full or blocked, favorites (unique ids, strict reading, merging between tabs), the clipboard fallback, keyboard helpers, the Node version check, the lockfile, the pinned dates in the XLSX files and the library validator itself.

```bash
npm run test:e2e
```

Builds the app, serves it with `vite preview` on a free port and drives every feature in Chromium at 1280 px and at 375 px: generate with filters, the slider, near matches, regenerate, sorting, favorites across a reload, copy (read back from the clipboard), CSV downloads (parsed and compared with the screen), the library, the sample CSV and XLSX, the odd header fixtures through the file picker and through drag and drop, bad files, a 6,000 row file, the API key life cycle, the AI path with a canned response (asserting the model, headers and prompt), a 401 and a network failure with fallback, Sharpen with Claude, keyboard use, tap target sizes, horizontal overflow and console errors. Screenshots are saved to `e2e-artifacts/` (or `E2E_SCREENSHOT_DIR`).

The browser test needs Playwright with Chromium, available to Node on your machine. Playwright is not a dependency of this project and `npm start` does not install it. Install it the way the Playwright documentation describes for your system. If Node cannot find it, the test stops at once with a message that says so.

## Project structure

```
index.html                 Page shell, loads the MagMod design tokens
public/assets/             MagMod design system: colors_and_type.css, Gotham Pro, logos
public/samples/            Synthetic sample reviews (CSV and XLSX)
research/                  Customer research notes (not used at runtime)
scripts/start.mjs          One command start
scripts/node-version.mjs   The supported Node range and the install command, used by start
scripts/validate-hooks.mjs Seed library check
scripts/e2e.cjs            Browser test
scripts/make-sample-xlsx.mjs  Rebuilds the XLSX samples from the CSV files
scripts/zip-dates.mjs      Pins the dates inside an XLSX so rebuilds give the same bytes
src/main.jsx, src/App.jsx  App shell: tabs, favorites, API key, announcements, error recovery screen
src/styles.css             Layout and components on top of the design tokens
src/context.js             Shared app context
src/components/            GenerateTab, LibraryTab, ReviewsTab, FavoritesTab, SettingsTab,
                           FilterPanel, HookList, HookCard, AiWait, icons
src/data/                  taxonomy.json, hooks.json and index.js (the only loader)
src/lib/text.js            Normalising, tokenising, dash checks
src/lib/taxonomy.js        Filter dimensions and matching
src/lib/dedupe.js          Exact and near duplicate detection
src/lib/generator.js       Offline draw, near match relaxation, sorting
src/lib/claude.js          Prompts, the API call, response validation, fallback
src/lib/brandContext.js    Brand digest and writing rules for Claude
src/lib/csv.js             CSV parser and writer
src/lib/xlsx.js            XLSX reading (read-excel-file, loaded on demand)
src/lib/ingest.js          File bytes to a table: type sniffing, decoding, readable errors
src/lib/reviews.js         Column detection, mining, themes, grading, review hooks
src/lib/claims.js          The never claim patterns, shared by review mining and AI checks
src/lib/reviewLexicon.js   Word lists and written lines for review mining
src/lib/exportHooks.js     CSV export
src/lib/storage.js         localStorage wrapper, storage status, key checks and masking
src/lib/favorites.js       Favorite ids, strict reading of saved favorites, merging between tabs
src/lib/roving.js          Arrow key and focus helpers
src/lib/clipboard.js       Copy helper
tests/                     Unit tests and fixtures
```

## Notes and limits

- Favorites and the API key live in this browser's localStorage. Clearing site data removes them. Anyone who can use this browser profile can use a saved key.
- If a tab hits an error it cannot recover from, that tab shows a recovery screen in place of a blank page, with **Reload the app**, **Try again without reloading** and **Clear saved favorites**. The other tabs keep working.
- Keyboard: **Skip to content** is the first stop on the page. Each filter group is one Tab stop, and the arrow keys, Home and End move between its chips. Source is a radio group, so the arrow keys switch it. After you remove a favorite, focus moves to the next hook. After **Cancel**, or when a request ends while focus is on Cancel, focus goes back to the button that started the request.
- Notices, hook text and tag values wrap inside the screen whatever they hold, including a long path or address with no spaces from a server error or an uploaded file.
- Tap targets are at least 44 px on screens up to 880 px wide and on any touch screen. On a wide screen with a mouse, filter chips are 34 px tall.
- XLSX files are read with `read-excel-file`, loaded only when a workbook is opened. The Anthropic SDK is loaded only on the first AI request.
- Review mining is rule based and English only. The grade behind the 7 out of 10 bar is computed from word lists and patterns, not from judgement, so a flat line can slip through and a good one can be left out. A written line is matched to its review by the words they share, which is a strong hint and not proof. Read the review under a hook before you use it.
- The seed library is the quality bar for AI generation. A thin library gives Claude fewer style anchors.
