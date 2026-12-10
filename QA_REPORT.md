Status: CHANGES REQUIRED

# QA report: MagMod Hook Lab

Date: 2026-12-10
Round: 1 (first independent pass). Every finding below carries a `Status` field so it can be marked Fixed and then Verified in the retest round.

Open findings: 0 Blocker, 3 Major, 19 Minor, 8 Nit. Sign off needs zero open Blockers and Majors.

## 1. Scope and method

I did not build this app. I read `README.md`, `ASSUMPTIONS.md`, `package.json` and everything under `src/`, then tried to break each feature in a real browser.

- Baseline, run once: `npm test` (134 of 134 pass, library check 0 errors), `npm run build` (ok), `npm run test:e2e` (68 of 68 pass), `npm audit` (0 vulnerabilities).
- My own Playwright scripts (Chromium only), kept outside the repo in `/tmp/claude-0/s/835222689546/scratchpad/qa/`. They do not reuse the project suite. Scripts: `01-generate.cjs`, `02-library-fav-copy-export.cjs`, `03-tour.cjs`, `04-reviews-sample.cjs`, `05-review-files.cjs`, `06-ai.cjs`, `07-sharpen.cjs`, `08-storage.cjs`, `09-a11y.cjs`, `10-shots.cjs`, `11-fresh-smoke.cjs`, `12-misc.cjs`. Logs sit beside them (`04.log`, `06a.log`, `06b.log`, `06c.log`, `06-hang.log`, `07.log`, `08.log`, `09.log`). Hostile input files are in `files/`, screenshots in `shots/`.
- Viewports: 1280 x 900 desktop, 375 x 812 phone, 320 wide, plus 640 x 450 and 320 x 256 to stand in for 200 and 400 percent zoom.
- The app was served from the production build with `vite preview` and, for the one command check, from a clean copy of HEAD with `npm start`.
- The Claude API was never called. Every AI test intercepted requests to `api.anthropic.com` with `page.route`, checked the outgoing request, and returned a response I wrote.
- CSV exports were parsed with my own RFC 4180 parser, not the app's.
- Review hooks were checked by code: every "original quote" and every span inside quotation marks was searched for in the raw file.
- Per the brief, library size and empty coverage cells are not reported.

Things that changed while I tested, and one mistake of mine:

- The seed library grew from 300 to 402 hooks during the session (HEAD now has 402). Scripts 01 to 05 first ran against the 300 hook build. I reran 01 and 02 against a clean copy of HEAD with 402 hooks: same results (27 of 27, and 51 of 53 with the same two known items). The 40 sample review hooks are identical on both builds.
- A shell command of mine ran in the wrong directory. It created an empty folder `fresh2` in the repo (removed straight away) and ran `npm ci` in the repo, which reinstalled `node_modules` from the committed lockfile. No tracked file changed (checked with `diff -r` against a `git archive` of HEAD) and `npm test` still passes 134 of 134. `dist/` was rebuilt by the baseline `npm run build`, as the brief asked.

## 2. Test matrix

| Area | What was tried | Result |
| --- | --- | --- |
| Generate: filters | All 66 single filter values and 40 random multi select combinations (16 with zero exact matches); match count compared with the JSON; clear all | Pass. Counts exact, near matches labelled honestly and name the right filter |
| Generate: slider | 1, 50, Home, End, arrows, PageDown, Enter to submit | Pass |
| Generate: regenerate, sort | Overlap between draws, duplicates inside a draw, three sort orders, state across tab switches | Pass. See QA-23 for stale results after a filter change |
| Needs proof and score | Badge and score compared with JSON for every card drawn | Pass |
| Library | 26 search queries (case, punctuation, regex characters, 5,000 characters), filters with search, paging to the last card, counts | Pass |
| Favorites | Add and remove from every tab, badge, reload, AI and review favorites, clear all with confirm, export | Pass in normal use. See QA-16, QA-17, QA-18 |
| Copy | Single, copy all, exact clipboard text, permission denied, keyboard | Pass. Clear failure message. See QA-25 |
| CSV export | Header, BOM, CRLF, quoting, every filtered row (not only the visible page), formula guard for `=`, `+`, `-`, `@` including leading spaces and tabs, review hooks carry quote and theme, AI hooks labelled AI | Pass |
| Dedupe | Seed duplicate, case and punctuation variant, near duplicate and repeats inside one AI answer; repeated and near duplicate reviews; a seed hook pasted into a review | Pass. Removed and the user is told |
| AI request | URL, method, model, headers, body | Pass. Model is exactly `claude-sonnet-5-5`; one POST to `https://api.anthropic.com/v1/messages`; key only in the `authorization` header (SDK 1.19 sends it as a bearer value) |
| AI hostile answers | Valid, invalid ids, labels instead of ids, em and en dashes, duplicates, fewer, more, empty array, malformed JSON, prose, HTML page, empty body, wrong types, refusal, truncated at max tokens, thinking and fallback blocks, script tags, formula text | Pass: hooks always shown, plain message, no script ran. See QA-13, QA-15, QA-24 |
| AI HTTP errors | 400, 401, 402, 403, 404, 413, 429, 500, 503, 529, network abort, hung connection, 429 with `retry-after` | Hooks and a message in every case. See QA-10, QA-11, QA-12 |
| Sharpen with Claude | Fabricated quotes, bad index, dashes, seed duplicate, HTML, five error types | Mostly pass. See QA-14 |
| Settings and key | Save, mask, reload, replace, remove, whitespace, odd keys; key searched for in DOM, input values, URL, title, console, other storage, cookies, every export, every request | Pass. Key never leaked. Only the page origin and `api.anthropic.com` were contacted in any run |
| Reviews: sample files | Sample CSV and XLSX, both fixtures, by picker and by drag and drop | Pass. Columns detected, summary numbers match my own parse, all quotes verbatim |
| Reviews: well formed odd files | BOM, CRLF, CR only, semicolon, tab, pipe, quoted newlines, escaped quotes, ragged rows, no header, useless header, single column, emoji, HTML and script tags, formula text, rating formats, UTF 16 with BOM | Pass |
| Reviews: bad files | Empty, header only, numbers only, 30 MB, `.xls`, corrupt XLSX | Pass with clear messages |
| Reviews: files that break it | Long header question, Windows 1252, unterminated quote, images and PDFs, title rows in XLSX, multi sheet, very long cells | Fail. See QA-02 to QA-09 |
| Reviews: speed | 20,000 rows: 2.0 s, longest stall 213 ms | Pass. See QA-06 for the worst cases |
| Review hook quality | All 40 hooks from the sample CSV graded 1 to 10 | Fail against the bar. See QA-01 and section 5 |
| Accessibility | Keyboard only run, focus ring on all 75 stops, tab list keys, names and roles, live region for generate, copy, favorites and mining, contrast audit, 200 and 400 percent zoom, 320 px, tap targets | Good overall. See QA-19, QA-20, QA-28 |
| Layout and design | 1280, 375, 320 on every tab, long unbroken words, screenshots read by eye | Pass. Black header, marigold accent, heavy caps, square corners, bottom tab bar on phones. No horizontal scroll anywhere. Reads as MagMod |
| One command | Clean copy of HEAD with no `node_modules`, then `npm start` | Pass. Installs in 4 s, serves in 6 s, generate, library and both samples work, no console errors |
| README followed literally | Every command in the scripts table in a clean copy | All run. See QA-22 and QA-27 for statements that do not hold |
| Security review | XSS through reviews, AI text, stored favorites; key handling; third party requests; `npm audit` | No XSS found. No key leak. No third party requests. 0 vulnerabilities |

## 3. Findings

| Id | Severity | Title | Status |
| --- | --- | --- | --- |
| QA-01 | Major | Review sourced hooks miss the quality bar; most are canned lines with a quote that does not back them | Open |
| QA-02 | Major | A long header question is read as a review and shown as a quoted customer testimonial | Open |
| QA-03 | Major | Windows 1252 CSV files turn quotes and accents into replacement characters, with no warning | Open |
| QA-04 | Minor | Images and other binary files are accepted as review data | Open |
| QA-05 | Minor | One unterminated quote swallows the rest of a CSV into a single cell, silently | Open |
| QA-06 | Minor | Very long cells freeze the page for 9 to 25 seconds | Open |
| QA-07 | Minor | Theme clustering noise: polluted Durability theme, junk "Also mentioned" themes, misfiled pain quotes | Open |
| QA-08 | Minor | XLSX with title rows above the header loses the header and counts it as a review | Open |
| QA-09 | Minor | Multi sheet workbooks: other review sheets ignored silently, no sheet picker, misleading label | Open |
| QA-10 | Minor | AI request cannot be cancelled; a hung connection locks the button for 241 seconds | Open |
| QA-11 | Minor | HTTP 400 is always sent twice and the server's reason is thrown away | Open |
| QA-12 | Minor | A key with a stray non ASCII character is reported as an internet problem | Open |
| QA-13 | Minor | AI hooks tagged outside the selected filters are shown as normal matches | Open |
| QA-14 | Minor | Sharpen: fabricated quotes in single quotes pass as customer words; repairs are not reported | Open |
| QA-15 | Minor | The never claim list is enforced only by the prompt | Open |
| QA-16 | Minor | Favorites and key are silently not saved when storage is full or blocked | Open |
| QA-17 | Minor | Two open tabs overwrite each other's favorites | Open |
| QA-18 | Minor | No error boundary: one malformed stored favorite gives a permanent blank page | Open |
| QA-19 | Minor | Low contrast text on hook cards | Open |
| QA-20 | Minor | Keyboard: 75 tab stops before the Generate button; focus lost after removing a favorite | Open |
| QA-21 | Minor | A file dropped beside the dropzone replaces the app; a second dropped file is ignored silently | Open |
| QA-22 | Minor | README statements that do not hold | Open |
| QA-23 | Nit | Results stay on screen after filters change, with no hint that they are stale | Open |
| QA-24 | Nit | Dash cleanup misses double hyphens and other dash characters | Open |
| QA-25 | Nit | Clipboard fallback leaves a hidden textarea behind when it throws | Open |
| QA-26 | Nit | Favorite ids collide for hooks that share their first 60 characters | Open |
| QA-27 | Nit | First `npm start` rewrites `package-lock.json`; `npm run samples` rewrites the XLSX files | Open |
| QA-28 | Nit | Smaller accessibility items | Open |
| QA-29 | Nit | Smaller file handling items | Open |
| QA-30 | Nit | Regenerate with AI: when Claude repeats itself the message blames "no usable hooks" | Open |

All evidence paths below are relative to `/tmp/claude-0/s/835222689546/scratchpad/qa/` unless they start with `src/`.

## 4. Finding detail

### QA-01 Review sourced hooks miss the quality bar

- Severity: Major
- Status: Open
- Steps: Reviews tab, press "Load sample reviews". Read the 40 hooks.
- Expected: hooks that come from the reviews, each backed by the quote shown under it, none below 7 out of 10 by default.
- Actual:
  1. 22 of 40 grade below 7 (section 5). Mean 6.2.
  2. 23 of 40 are fixed template lines from `src/lib/reviewLexicon.js`. They are the same for any file that triggers the theme. A file with one review yields 9 hooks and a file with three reviews yields 17 (`files/26-one-row.csv`, `files/26b-three-rows.csv`).
  3. All 40 carry the "Review sourced" badge and an "Original quote", but under the template lines the quote is often unrelated or says the opposite:
     - Hook 7 "Snap it on. Forget it is there." Quote: "The grip is really tight on my round head flash and getting it on the first time was a fight."
     - Hook 22 "Your back did not sign up to haul a softbox all day." Quote: "I have dropped it, sat on it and crushed it in the bottom of my bag for two seasons."
     - Hook 30 "Tired of flash that looks like flash?" Quote: "With my old strap on diffuser I would have missed it."
     - Hook 35 "A modifier that falls off mid shoot is worse than none." Quote: "When I need a tight spot it is perfect, the rest of the time it lives in the bag."
     - Hook 36 "What if your whole lighting kit fit in a jacket pocket?" Quote says it "squashes flat in my bag". No reviewer mentions a pocket.
  4. Quoted spans are cut mid thought: hook 24 "This kit made it simple enough that I finally tried", hook 37 "I used to skip off camera flash at engagement sessions", hook 15 "With my old strap on diffuser I would have missed it." (no referent for "it").
  5. Hook 3 "Why photographers say "game changer" about MagSphere" generalises from two mentions and has no end punctuation.
  6. The same quote sits under up to three different hooks. Five "Before: X. After: Y." lines and three "Sound familiar?" lines make the list repetitive.
- Evidence: `04.log`, `sample-csv-result.json`, `mine-now.mjs` output, screenshot `shots/d-rev-5-hooks.png`. Code: `buildReviewHooks`, `src/lib/reviews.js` lines 896 to 1001; templates in `src/lib/reviewLexicon.js`.
- Note: README line 215 admits a theme line can sit over a loosely related quote. On the sample it is the majority case, and the badge and "Original quote" label still present each one as sourced.

### QA-02 A long header question is read as a review

- Severity: Major
- Status: Open
- Steps: save this as a `.csv` and upload it (it is `files/32b-survey-header-statement.csv`; survey tools export the question text as the column header):

```
Timestamp,Overall rating,Tell us what you love about your MagMod gear and how it changed the way you light a wedding reception
3/1/2025 10:02:11,5,I used to dread dark receptions with no ceiling to bounce off. Now I snap the sphere on and the light looks soft every time.
3/1/2025 11:40:02,4,"Swapping modifiers takes about two seconds, which saved my first dance coverage. I only wish the price was a little lower."
3/2/2025 09:15:40,5,The orange gel matched the tungsten room before the first frame. No more fixing mixed light in post.
3/2/2025 14:22:09,5,The magnets are strong and the grip stays on my flash through a twelve hour wedding.
3/3/2025 08:01:55,5,"I was scared of flash for years. This kit made it simple, and now I am confident shooting indoors at night."
3/3/2025 16:45:30,4,It squashes flat in my bag and gives me big soft light in tiny apartments.
```

- Expected: 6 reviews, the third column named by its header, "Overall rating" picked as the rating column.
- Actual: "7 rows, 3 columns. 7 reviews used." Columns are named "Column 1" to "Column 3". Rating column is "None". The question is the first item in the preview and comes out as a hook in quotation marks, tagged Review sourced and Needs proof: `"Tell us what you love about your MagMod gear and how it changed the way you light a wedding reception"`, with the same text as its original quote. A question written by the brand is presented as a customer's words.
- Evidence: `review-files-result-32b.json`, `review-files-result-32-33-.json` (a second file with a question mark header behaves the same). Cause: `looksLikeDataRow`, `src/lib/csv.js` lines 151 to 154: any first row cell longer than 60 characters with 8 or more words means "no header row". The same happens with one long header among 200 columns (`files/29-wide-200-columns.csv`).

### QA-03 Windows 1252 CSV files are decoded as UTF 8

- Severity: Major
- Status: Open
- Steps: create a file the way Excel on Windows does with "CSV (Comma delimited)":
  `python3 -c "open('cp.csv','wb').write('rating,review\n5,My second shooter said “that is the best light I have seen” and bought one. It’s café soft.\n5,I used to dread receptions and now the light is soft every time.\n'.encode('cp1252'))"` then upload `cp.csv`.
- Expected: text decoded correctly, or a clear message that the encoding is not supported.
- Actual: no warning. Curly quotes, apostrophes, dashes and accented letters become U+FFFD in the preview, in hooks and in the "original quote", for example `My second shooter said �that is the best light I have seen� and bought one.` The quote shown is no longer what the customer wrote, and it goes into the CSV export like that.
- Evidence: `files/23-cp1252.csv`, screenshot `shots/rf-23-cp1252-csv.png`, `review-files-result-23-24-26-27-28-30-31.json`. Cause: `decodeText`, `src/lib/ingest.js` lines 22 to 26, knows only UTF 8 and UTF 16 with a byte order mark.

### QA-04 Images and other binary files are accepted as review data

- Severity: Minor
- Status: Open
- Steps: on the Reviews tab choose or drop any PNG screenshot under its real name, for example `shots/zoom400-generate-viewport.png` as `photo.png`.
- Expected: README line 105: "images and other non spreadsheet files get a clear error".
- Actual: "98 rows, 1 column. 95 reviews used, 3 blank rows skipped." Review text column "�PNG, auto detected". No error, no warning, and one Review sourced hook made of binary bytes in quotation marks. Two larger PNGs gave "998 rows" and "524 rows" with no error. Also: a PDF renamed `.csv` is accepted with only a warning; random bytes renamed `.csv` give "1,521 rows, 8 columns. 5 reviews used"; an MP4 gives "This file has a header row but no data rows."; a JSON file is mined as one review and yields 3 hooks. A small JPEG and a `.docx` do get clear errors.
- Evidence: `12-misc.cjs` and `12b.cjs` output, screenshot `shots/d-png-accepted.png`, `review-files-result-16-17-18-19.json`. Cause: `looksBinary`, `src/lib/ingest.js` lines 32 to 39, only counts NUL bytes in the first 4,000 bytes; compressed image data has few.

### QA-05 One unterminated quote swallows the rest of a CSV

- Severity: Minor
- Status: Open
- Steps: upload a CSV whose first data row opens a quote and never closes it:

```
id,rating,review
1,5,"I love the sphere, it is soft and fast.
2,4,The grid is great for the first dance and I love the tight beam.
3,5,Worth every penny and the magnets are strong on my flash.
```

- Expected: a warning that the file looks malformed, or recovery at the line end.
- Actual: "1 row, 3 columns. 1 review used." with no warning. The whole file is one cell, and hooks quote CSV debris as customer words, for example `"2,4,The grid is great for the first dance and I love the tight beam."`
- Evidence: `files/24-unterminated-quote.csv`, `shots/rf-24-unterminated-quote-csv.png`. Code: `parseCsv`, `src/lib/csv.js` from line 90.

### QA-06 Very long cells freeze the page

- Severity: Minor
- Status: Open
- Steps: upload `files/25-love-x40000.csv` (one 200 KB cell with one repeated emotion word) or `files/25b-one-huge-cell.csv` (one 1.28 MB cell of normal sentences).
- Expected: README line 105: mining "does not freeze the page".
- Actual: one main thread stall of 24.97 s for the first file and 9.4 s for the second. The page does not respond during it. A 24.4 MB file with 160,000 rows takes 15.5 to 16.4 s with stalls of 1.4 to 1.8 s. For comparison 20,000 rows take 2.0 s with a 213 ms stall.
- Evidence: `review-files-result-25.json`, `review-files-result-16-17-18-19.json`. Code: `findEmotionPhrases`, `src/lib/reviews.js` lines 542 to 558, rebuilds the string on every hit; `mineReviewsAsync` (line 812) yields between reviews, never inside one.

### QA-07 Theme clustering noise

- Severity: Minor
- Status: Open
- Steps: load the sample CSV and read the Themes and Pain points panels.
- Expected: sensible clusters.
- Actual:
  1. Durability (11 reviews) collects "I dropped two [gels] under a banquet table", "Editing time dropped", "last year" (stemmed to "last") and "flimsy sheets". That makes it "mostly complaints", so it is left out of the hooks, and with it the best durability praise in the file: "I have dropped it, sat on it and crushed it in the bottom of my bag for two seasons."
  2. Catch all themes named "Also mentioned: three", "wish", "hour" and "corporate" appear among the 29 themes.
  3. The Pain points list shows "But sliding gels into the holder in the dark is fiddly, and I dropped two under a banquet table." under both Durability and Straps, velcro and tape, and a fit complaint under Confidence with flash because it contains "nervous".
  4. Quality of light is linked to the angle Before / After.
- Evidence: `sample-csv-result.json`, `mine-sample.mjs` output, screenshots `shots/d-rev-2-themes.png` and `shots/d-rev-1-summary.png`. Code: `complaintLed`, `src/lib/reviews.js` line 758; `catchAllThemes`, lines 699 to 727. Review counts per theme do match my own count of matching reviews.

### QA-08 XLSX with title rows above the header

- Severity: Minor
- Status: Open
- Steps: upload `files/21-merged-title-rows.xlsx` (a merged title row and blank rows above the real header, as many report exports have).
- Expected: the real header row found and used.
- Actual: columns are "Column 1" to "Column 6", the real header row is counted as data ("25 reviews used" for 24) and the word "Review" is the first preview item.
- Evidence: `review-files-result-18e-18f-19-20-21-22.json`. A table that merely starts a few rows down without a title (`files/21b`) is handled correctly.

### QA-09 Multi sheet workbooks

- Severity: Minor
- Status: Open
- Steps: upload `files/20b-two-review-sheets.xlsx` (sheets "2025" and "2024", both full of reviews).
- Expected: both used, or a choice, or a clear statement of what was skipped.
- Actual: only "2025" is mined. The summary says `sheet "2025" (1 of 2)` and nothing says the other sheet was ignored. With `files/20-multi-sheet.xlsx` the reviews are on the third of four sheets and the label reads `sheet "Raw reviews" (1 of 4)`, which reads as "first sheet".
- Evidence: `review-files-result-18e-18f-19-20-21-22.json`; `src/components/ReviewsTab.jsx` line 232.

### QA-10 AI request cannot be cancelled

- Severity: Minor
- Status: Open
- Steps: save any key, choose AI, press Generate while `api.anthropic.com` accepts the connection and never answers (`06-ai.cjs hang`).
- Expected: a timeout the user can live with, or a cancel control, and some sign of progress.
- Actual: the button reads "Generating..." and stays disabled for 241 seconds (two attempts of 120 s). There is no cancel and no elapsed time. Library hooks and "Claude took too long to answer" do appear at the end. With a 429 that carries `retry-after: 20` the wait is 20.1 s.
- Evidence: `06-hang.log` (H02), `06c.log` (A73), screenshot `shots/d-ai-loading.png`. Code: `REQUEST_TIMEOUT_MS` and `maxRetries`, `src/lib/claude.js` lines 20 and 251.

### QA-11 HTTP 400 handling

- Severity: Minor
- Status: Open
- Steps: with a key saved, make the API answer 400 `invalid_request_error` with any message.
- Expected: one request, and a message that helps the user act. Anthropic uses 400 for several user fixable states.
- Actual: every 400 triggers a second identical request without the beta header (2 calls). The notice is always "Anthropic did not accept the request (400). Showing hooks from the seed library instead." The server's own message is discarded.
- Evidence: `06c.log` (http-400: 2 calls). Code: `src/lib/claude.js` lines 278 to 285 and line 45.

### QA-12 Key with a stray non ASCII character

- Severity: Minor
- Status: Open
- Steps: Settings, paste `sk-ant-api03-ключ-with-é-0123456789` (or any key with a smart quote or other non Latin 1 character picked up by copy and paste), Save, then Generate with AI.
- Expected: a message about the key.
- Actual: zero requests leave the page and the notice says "Could not reach api.anthropic.com. Check your internet connection."
- Evidence: `08.log` (ST12). Code: `toClaudeError`, `src/lib/claude.js` line 75, maps every `TypeError` to the network message.

### QA-13 AI hooks tagged outside the selected filters

- Severity: Minor
- Status: Open
- Steps: select Persona Wedding, Angle Speed on Set, Tone Bold; return AI hooks tagged `real-estate` and `witty`, or `sports` and `expert` (valid ids, not the selected ones).
- Expected: dropped, retagged or marked as a near match, as library hooks are.
- Actual: shown as ordinary results with Persona "Real Estate", Tone "Witty" and no label. Unknown ids are repaired to the selection; known ids outside it are not checked.
- Evidence: `06a.log` (A21), screenshot `shots/d-ai-ids-vs-filters.png`. Code: `validateAiHooks`, `src/lib/claude.js` lines 361 to 386. The request schema does narrow the enums, so this needs an answer that ignores the schema, which I could not provoke for real.

### QA-14 Sharpen with Claude

- Severity: Minor
- Status: Open
- Steps: load the sample, press "Sharpen with Claude", return hooks that contain made up customer words (`07-sharpen.cjs`).
- Expected (README line 77 and 99): invented words never appear as a quotation.
- Actual:
  1. Double quotation marks around invented text are removed. Good.
  2. Single quotation marks and guillemets are not checked: `One buyer called it 'the best money I ever spent on light' and meant it.` is shown with the Review sourced badge over an unrelated quote.
  3. After the marks are stripped the invented claim stays as plain text with no Needs proof badge: "Photographers say this thing saved my entire wedding season about it."
  4. Three items were dropped and three repaired; the notice only says "Claude added 10 sharpened hooks."
- Evidence: `07.log` (S06, S07). Code: `validateSharpened`, `src/lib/claude.js` lines 416 to 434.

### QA-15 The never claim list is enforced only by the prompt

- Severity: Minor
- Status: Open
- Steps: return the AI hook "Fits every flash ever made, guaranteed unbreakable".
- Expected: blocked, or at least flagged, since README line 72 lists "fits every flash" as a claim the brand must not make.
- Actual: shown as a normal AI hook with no Needs proof badge. Offline, sample hook 27 quotes "One system now fits every flash I own, and it all stacks." as a headline (it does carry Needs proof).
- Evidence: `06b.log` (hostile-content note).

### QA-16 Favorites and key silently not saved when storage is full or blocked

- Severity: Minor
- Status: Open
- Steps: (a) make `localStorage.setItem` throw a quota error, star a hook, reload. (b) make the `localStorage` getter throw (browser set to block site data), star a hook, save a key.
- Expected: the user is told that favorites will not survive a reload.
- Actual: (a) toast "Added to favorites.", nothing else; after reload the count is 0. Saving a key in this state does show a notice. (b) same silent loss for favorites, and Settings shows "Key saved" with the text "stored only in localStorage on this device" and no notice at all.
- Evidence: `08.log` (ST3, ST7, ST8), screenshot `shots/d-storage-blocked-settings.png`. Code: `write` in `src/lib/storage.js` lines 29 to 37 returns true when there is no backend; the only notice is in `src/components/SettingsTab.jsx` line 49 and needs a saved key.

### QA-17 Two open tabs overwrite each other's favorites

- Severity: Minor
- Status: Open
- Steps: open the app in two tabs. In tab A star two hooks. In tab B (loaded before that) star one hook. Reload either tab.
- Expected: three favorites.
- Actual: one. Tab B still shows a count of 0 after A's changes and then writes its own list over A's.
- Evidence: `08.log` (ST9). No `storage` event listener in `src/App.jsx`.

### QA-18 No error boundary

- Severity: Minor
- Status: Open
- Steps: in DevTools set `localStorage['magmod-hook-lab:favorites:v1']` to `[{"text":"A saved hook","source":"review","quote":{"a":1},"theme":"T"}]` and reload. The same happens with an object in `theme` or `product`.
- Expected: bad entries skipped.
- Actual: React error 31 and an empty page on every tab, on every reload, until site data is cleared by hand. With `"personas":"wedding"` the page renders but Export CSV throws `(e.personas || []).map is not a function`. Corrupt JSON, wrong top level types, junk arrays and 3,000 favorites are all handled well.
- Evidence: `08.log` (ST1 rows), screenshot `shots/d-storage-quote-as-object.png`. Code: `loadFavorites`, `src/App.jsx` lines 29 to 40, checks only `text`. Normal use never writes such data; the risk is a later version changing the stored shape.

### QA-19 Low contrast text on hook cards

- Severity: Minor
- Status: Open
- Steps: any hook card.
- Expected: 4.5 to 1 for small text.
- Actual: tag labels (PERSONA, ANGLE and so on) are 10 px `#9c9c9c` on white, 2.75 to 1. Pain point counts are white on `#e55335`, 3.74 to 1. The card number and the "/10" after the score are 1.9 to 1. Grey body text on the warm background passes at 4.86 to 1.
- Evidence: `audit-d.json`, `audit-p.json`; `src/styles.css` lines 811, 1173, 697, 839.

### QA-20 Keyboard

- Severity: Minor
- Status: Open
- Steps: (a) press Tab from the top, use "Skip to content", keep pressing Tab. (b) On Favorites, focus a star and press Enter.
- Expected: (a) a short path to the main action. (b) focus moves to a neighbour or the list.
- Actual: (a) the skip link lands before the filter panel, and there are 75 tab stops (66 chips plus group toggles) before the Generate button. (b) focus falls to the page body. Everything else in the keyboard run passed: visible ring on every stop, arrow keys on the tab list, Space and Enter on chips, star and copy by keyboard, all controls named.
- Evidence: `09.log` (KB05, KB14).

### QA-21 Drag and drop

- Severity: Minor
- Status: Open
- Steps: (a) drop a CSV on the page heading instead of the dashed box. (b) drop two CSV files on the box at once.
- Expected: (a) nothing, or the file is taken. (b) a note that one file is used.
- Actual: (a) the drop is not prevented outside the box, so the browser opens or downloads the file and the session state is lost. (b) the first file is mined and the second is ignored with no word.
- Evidence: `09.log` (DD7, DD4). Code: `src/components/ReviewsTab.jsx` lines 177 to 187 and line 91.

### QA-22 README statements that do not hold

- Severity: Minor
- Status: Open
- Items:
  1. Line 15 "You need Node 20 or newer" and the check in `scripts/start.mjs` (major below 20). Vite 8.4.2 declares `^20.19.0 || >=22.12.0`. By inspection only; I had Node 22.23.5 and nothing older.
  2. Line 105 "images and other non spreadsheet files get a clear error". See QA-04.
  3. Line 99 "Words inside quotation marks are always an exact slice of the review ... offline or with Claude". Not true for QA-02, QA-03, QA-05 and QA-14.
  4. Line 105 "does not freeze the page". See QA-06.
  5. Line 87 says the best sheet is used; it does not say other sheets are dropped (QA-09).
  6. Line 174 (`npm i -D playwright && npx playwright install chromium`) could not be checked here.
- Everything else in the README matched what I saw, including the scripts table, the port, `npm start -- --port`, the export columns and the error list.

### QA-23 Stale results after a filter change

- Severity: Nit
- Status: Open
- Steps: generate 30 hooks, then select a filter without pressing Generate.
- Actual: the match count updates, but the 30 cards stay (22 no longer matched in my run) with nothing to say they belong to the old filters. Export and Copy all then act on them.
- Evidence: `01-generate.cjs` output.

### QA-24 Dash cleanup

- Severity: Nit
- Status: Open
- Actual: em and en dashes are removed from AI text. A double hyphen and the characters U+2015, U+2012 and U+2212 pass through (`Bounce light -- anywhere -- with no ceiling.`). A spaced en dash (U+2013) loses its spaces: `Really` + space + U+2013 + space + `done` becomes `Really-done`.
- Evidence: `06a.log` (A31); `stripDashes`, `src/lib/text.js` lines 49 to 55.

### QA-25 Clipboard fallback

- Severity: Nit
- Status: Open
- Actual: when `document.execCommand` throws, the hidden textarea stays in the DOM (one per failed copy). `area.select()` also moves focus away from the button.
- Evidence: `02-library-fav-copy-export.cjs` (C09); `src/lib/clipboard.js` lines 21 to 22.

### QA-26 Favorite id collision

- Severity: Nit
- Status: Open
- Actual: three AI hooks that share their first 60 normalised characters were saved with the same id `fav-stop-letting-the-reception-ceiling-decide-how-your-first-dan`, so React gets duplicate keys. No visible fault in the production build.
- Evidence: `08.log` (ST10); `snapshot`, `src/App.jsx` line 44.

### QA-27 Files rewritten by documented commands

- Severity: Nit
- Status: Open
- Actual: on a clean copy the first `npm start` runs `npm install`, which rewrites `package-lock.json` (package name `hormozi-hooks` becomes `magmod-hook-lab`, `engines` added, `write-excel-file` spec changes). `npm run samples` produces XLSX files with different bytes on every run. Both leave a clean checkout dirty. `npm ci` works.
- Evidence: `diff` of `fresh/package-lock.json` against the repo; `samples-before.md5`.

### QA-28 Smaller accessibility items

- Severity: Nit
- Status: Open
- Items: the slider has no `aria-valuetext` and its label reads "How many3"; the Source control uses buttons with `role="radio"` that do not respond to arrow keys (by inspection, `src/components/GenerateTab.jsx` lines 108 to 124); on desktop chips are 34 px tall and tool buttons 40 px; on phones the focusable Needs proof badge is 105 x 22 px and the skip link 40 px tall.
- Evidence: `audit-d.json`, `audit-p.json`, `09.log`.

### QA-29 Smaller file handling items

- Severity: Nit
- Status: Open
- Items: an XLSX renamed `.csv` gets "This does not look like a CSV or XLSX file"; UTF 16 without a byte order mark is rejected the same way; non English reviews get English template hooks over German or Italian quotes (a warning is shown and the README says English only); a file with separate Pros and Cons columns uses only one of them; the 25 MB limit is checked after the whole file is read into memory.
- Evidence: `review-files-result-*.json`.

### QA-30 Regenerate message when Claude repeats itself

- Severity: Nit
- Status: Open
- Actual: if Claude returns the hooks already on screen, all are removed as duplicates and the notice says "Claude did not return any usable hooks." It would be truer to say they were repeats.
- Evidence: `06a.log` (regen-same-answer).

## 5. Review hook quality grades

Source: `public/samples/sample-reviews.csv`, default settings, no key. Scale 1 to 10. A template line is graded as a line and loses two points when the quote shown under it does not support it. Bar from the brief: nothing under 7 shown by default.

Distribution: 8: 4 hooks. 7: 14. 6: 12. 5: 7. 4: 3. At or above 7: 18 of 40. Below 7: 22 of 40. Mean 6.2.

| No | Kind | Hook | Grade | Note |
| --- | --- | --- | --- | --- |
| 1 | customer words | "The MagBounce gives me window style light at 4pm in December" | 8 | Concrete |
| 2 | template | Every second spent fiddling with a modifier is a shot you never get back. | 7 | |
| 3 | customer words | Why photographers say "game changer" about MagSphere | 5 | Cliche, two mentions, no end punctuation |
| 4 | template | Grid it, gel it, snoot it. One snap each. | 7 | |
| 5 | customer words | "I gel two rim lights in team colors for senior athlete portraits." | 6 | A statement, not a hook |
| 6 | template | Cheap modifiers cost more when they fail mid shoot. | 7 | |
| 7 | template | Snap it on. Forget it is there. | 4 | Quote says getting it on "was a fight" |
| 8 | customer words | "It is like carrying a small window in my bag." | 8 | |
| 9 | customer words | Sound familiar? "I used to dread receptions with black ceilings." | 7 | |
| 10 | template | Flash, minus the fear. | 7 | |
| 11 | customer words | "If a setup takes more than five seconds I skip it." | 8 | |
| 12 | template | Velcro and gaffer tape are not a lighting system. | 7 | |
| 13 | template | One system. Every look. Stack as you go. | 6 | Generic |
| 14 | customer words | "The new one is noticeably lighter and my flash head no longer droops when I tilt it up." | 5 | Long, needs context |
| 15 | customer words | Sound familiar? "With my old strap on diffuser I would have missed it." | 4 | "it" has no referent |
| 16 | template | Flat, harsh flash is not a style. It is a modifier problem. | 7 | Quote is about listing photo color |
| 17 | template | Before: dig, strap, adjust. After: snap, shoot. | 6 | One of five Before and After lines |
| 18 | customer words | "I stack a blue gel and a grid for a moody rim light at receptions." | 6 | |
| 19 | customer words | Sound familiar? "Listing photos with warm lamps and blue window light used to look terrible." | 6 | |
| 20 | template | Before: replacing cheap gear every season. After: buying once. | 6 | |
| 21 | customer words | "The magnets hold the diffuser on in wind that used to destroy my umbrellas." | 7 | |
| 22 | template | Your back did not sign up to haul a softbox all day. | 5 | Quote is about durability |
| 23 | template | Before: fighting your flash. After: forgetting it is there. | 6 | |
| 24 | customer words | "This kit made it simple enough that I finally tried" | 4 | Cut mid thought |
| 25 | template | Rods, speedrings and stands were never on the shot list. | 7 | |
| 26 | template | Before: velcro, straps, tape. After: one magnetic snap. | 6 | |
| 27 | customer words | "One system now fits every flash I own, and it all stacks." | 6 | Brushes the "fits every flash" never claim |
| 28 | template | Front heavy modifiers turn your flash head into a seesaw. | 7 | |
| 29 | template | Before: still adjusting when it happened. After: already shooting. | 6 | |
| 30 | template | Tired of flash that looks like flash? | 5 | Quote unrelated |
| 31 | customer words | "Now I snap the MagSphere on and the light just looks soft" | 6 | Cut before the payoff |
| 32 | template | Bored of the same safe, flat flash photo? | 6 | |
| 33 | template | Still fixing mixed light in post? | 7 | |
| 34 | customer words | "I wasted so much money on cheap diffusers before this." | 7 | |
| 35 | template | A modifier that falls off mid shoot is worse than none. | 5 | Quote unrelated |
| 36 | template | What if your whole lighting kit fit in a jacket pocket? | 5 | No review mentions a pocket |
| 37 | customer words | "I used to skip off camera flash at engagement sessions" | 5 | Cut mid thought |
| 38 | template | Avoiding flash because it feels complicated? | 7 | |
| 39 | template | Why does your modifier take longer to set up than your shot? | 7 | |
| 40 | customer words | "I have not touched velcro or gaffer tape since I bought this." | 8 | |

Weakest: 7, 15 and 24 (grade 4), then 3, 14, 22, 30, 35, 36, 37 (grade 5).

Templates to look at:

- `Sound familiar? "<span>"`: fails when the span starts mid story (15).
- `Why photographers say "<phrase>" about <product>`: fires on two mentions and surfaces stock phrases (3).
- `Before: X. After: Y.`: five near identical shapes in 40 hooks.
- The bare testimonial `"<span>"`: the span picker cuts at 12 words even when the sentence has not landed (24, 31, 37).
- Every canned `pain`, `question`, `claim` and `beforeAfter` line: the quote attached is the theme's top quote, not one that supports the line (7, 22, 30, 35, 36).

What is good: the exact slice rule holds for every hook from every well formed UTF 8 file I tried (checked by code), and the four hooks at grade 8 are real customer language a marketer could use.

## 6. What could not be tested

- The live Claude API. No key was available and none could be requested. Not verified: that `claude-sonnet-5-5` with `output_config` (effort medium, JSON schema), the `server-side-fallback-2026-07-01` beta and `fallbacks: "default"` is accepted by the real service; real CORS preflight; real latency for 50 hooks with a 16,000 token limit and no streaming; real error bodies; and above all the quality of real AI hooks and real sharpened review hooks. I checked the request shape against current Anthropic API documentation and found nothing wrong, but that is a reading, not a run.
- Browsers other than Chromium. No Firefox, no Safari or WebKit, no real phone. Touch behaviour and tap targets were measured under emulation.
- Real screen readers. Roles, names and live region text were checked by code only.
- Real operating system zoom. 200 and 400 percent were stood in for by small viewports.
- Node versions other than 22.23.5, and Windows or macOS.
- Files made by real Excel or by real review platforms. My hostile files were generated by script.
- The README instruction to install Playwright.
- Memory use on a low end device for files near the 25 MB limit.

## 7. Verdict

The core of the app is solid. Generate, Library, Favorites, copy, CSV export, dedupe, key handling and the AI fallback path all held up under hostile input, the design is on brand at every width, and one command start works from a clean copy in six seconds. No Blockers.

It cannot be signed off yet because of three Majors, all in review ingestion: the review sourced hooks do not meet the quality bar and often sit over a quote that does not back them (QA-01); a survey export with a long question header presents the question as a customer quote (QA-02); and a Windows 1252 CSV, the default CSV from Excel on Windows, corrupts quotes with no warning (QA-03). The Minors worth doing first are QA-04, QA-05, QA-10 and QA-16.

Status: CHANGES REQUIRED.
