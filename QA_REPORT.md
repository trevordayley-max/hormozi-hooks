Status: SIGNED OFF

# QA report: MagMod Hook Lab

Date: 2026-12-10
Round: 2 (retest of all 30 round one findings on HEAD, plus a regression pass and a seed library check).

Open after round two: 0 Blocker, 0 Major, 7 Minor, 8 Nit. Sign off needs zero open Blockers and Majors, and that is now the case.

Round one, for the record: 0 Blocker, 3 Major, 19 Minor, 8 Nit, status CHANGES REQUIRED.

Round two result for the 30 round one findings: 22 Verified, 7 Partly fixed, 1 Open. Seven new findings (QA-31 to QA-37): 4 Minor, 3 Nit. None of the new ones is a Blocker or a Major.

Short list I would fix next, in order: QA-08 (a CSV with title lines above the table is read as one column and a hook quotes CSV debris), QA-31 (a long server message breaks the phone layout), QA-07 (themes flagged "Mostly complaints" on the strength of one sentence), QA-32 (a real CSV that starts with `ID3` is refused as an audio file), QA-33 and QA-02.

## 1. Scope and method

I did not build this app and I did not take the engineers' word for any fix. Each finding was retested with its original steps and original hostile file, and then with at least one new variation written for this round so that a fix tuned to my exact file would show.

- Clean baseline: `git archive HEAD` unpacked into my scratch folder (`r2/head`), never inside the repo. There: `npm ci` (39 packages), `npm test` (232 of 232 pass, library check 0 errors and 1 warning for the one empty cell the build team documents), `npm run build` (ok), `npm run test:e2e` (68 of 68 pass), `npm audit` (0 vulnerabilities). Node 22.23.5.
- One command start: a second clean copy with no `node_modules` (`r2/fresh`), then `npm start -- --port 4321 --strictPort --host 127.0.0.1`. Serving after 3.1 seconds. Generate, Library (402 hooks) and both sample files work, only the page origin was contacted, no console errors. `package-lock.json` and the sample files have the same md5 before and after, and `npm run samples` twice leaves the XLSX bytes unchanged.
- The app under test was the production build of the clean copy, served with `vite preview`. Both servers I started were stopped by pid at the end.
- My round one Playwright scripts (`01` to `12`) were rerun unchanged. New round two scripts and logs are in `/tmp/claude-0/s/835222689546/scratchpad/qa/r2/`: `rf.cjs` (review file runner), `sum.py`, `gen2.py` (variation files), `s2.cjs` (Sharpen), `a2.cjs`, `a3.cjs`, `a4.cjs` (AI flow, cancel, wait limits), `st2.cjs` (two tabs, error screen), `lay.cjs` (375 and 320 layout), `k2.cjs` (keyboard), `claims-check.mjs`, `themes.mjs`, `grade.mjs`, `hdr.mjs`, `hdr2.mjs`, `hdr3.mjs` (header detection probes), `seed.py` (library checks). Variation files are in `r2/files/`, `r2/files2/` and `r2/files4/`, screenshots in `r2/shots/`.
- The Claude API was never called. Every AI test intercepted requests to `api.anthropic.com`, checked the outgoing request and returned a response I wrote.
- Chromium only. Viewports 1280 x 900, 375 x 812 and 320 wide.
- Nothing inside `/home/user/hormozi-hooks` was written this round except this file.

Notes on evidence:

- Rerunning `03-tour.cjs` and `04-reviews-sample.cjs` overwrote five round one result files (`sample-csv-result.json`, `sample-xlsx-result.json`, `audit-d.json`, `audit-p.json`, `audit-w320.json`) with round two data. The round one numbers for those now live only in this report.
- Some checks in my old scripts now "fail" because the expected value changed by design (40 sample hooks is now 24, 300 library hooks is now 402, a 400 now shows the server's words, a malformed key is refused at save). Each one was read by hand and is not counted as a defect.
- Round one disclosures still stand: an accidental `npm ci` inside the repo and a stray empty folder, both described in the round one report and neither changed a tracked file.

All evidence paths below are relative to `/tmp/claude-0/s/835222689546/scratchpad/qa/` unless they start with `src/`. Source line numbers refer to HEAD.

## 2. Test matrix

| Area | What was tried in round two | Result |
| --- | --- | --- |
| Baseline | `npm ci`, `npm test`, build, e2e, audit on a clean copy | Pass: 232 of 232, 68 of 68, 0 vulnerabilities |
| One command start | Clean copy, no `node_modules`, `npm start` | Pass: 3.1 s to serving, lockfile untouched |
| Generate | `01-generate.cjs`: all single filters, 40 random combinations, slider, sort, regenerate | Pass, 27 of 27. Slider now announces "45 hooks". A note now marks results as stale after a filter change |
| Library, Favorites, Copy, CSV export, dedupe | `02-library-fav-copy-export.cjs` | Pass, 52 of 53 (the one miss is a known fault in my own test) |
| Layout and contrast | `03-tour.cjs` and `lay.cjs` at 1280, 375 and 320 with every new note, banner and wait row on screen | Pass, 26 of 26. Contrast audit is clean on every tab. One overflow case, see QA-31 |
| AI request shape | Model, URL, headers, body, retry count | Pass. Model is exactly `claude-sonnet-5-5`, one POST, `x-stainless-retry-count: 0`, key only in the `authorization` header |
| AI hostile answers | Same 20 answer shapes as round one, plus never claim lines, dashes, repeats, ids outside filters | Pass, 45 of 45 |
| AI HTTP errors | 400 (plain, beta related, low credit, HTML in message, long message), 401, 402, 403, 404, 413, 429 with `retry-after`, 500, 503, 529, network abort, hung connection | One request each, clear message each time. See QA-31 for the long message |
| AI wait and cancel | Hung connection at 1, 6, 8 and 50 hooks and for Sharpen; Cancel by mouse and keyboard; late answer; cancel then generate; tab switch while waiting | Pass. Limits measured at 46.1, 49, 50, 75.1 and 60 seconds. See QA-35 |
| Sharpen with Claude | `07-sharpen.cjs` plus 20 new answer patterns (`s2.cjs`) | 22 of 22 on the old set. Three new patterns still pass, see QA-14 |
| Key handling | Cyrillic, quotes, line breaks, inner spaces, zero width characters, a damaged key already in storage; leak search | Pass. Bad keys refused with a message about the key, nothing sent |
| Storage | `08-storage.cjs`: malformed favorites of every shape, storage full, storage blocked, 3,000 favorites | Pass, 24 checks. Banner and toast say plainly when nothing will be saved |
| Two tabs | `st2.cjs`: add, remove, damaged list, corrupt JSON, one tab unable to write, key added and removed | Pass, 10 of 11. One same instant race, automation only, noted under QA-17 |
| Error boundary | Forced render error on a tab | Pass. Recovery screen with three actions, tab bar stays, favorites survive |
| Reviews: sample files | CSV and XLSX by picker and by drop | Pass. 24 hooks each, same list, every quote verbatim |
| Reviews: round one hostile files | Every original repro file and the rest of the round one set | All round one failures fixed. See per finding notes |
| Reviews: new variations | More than 60 new files: headers, encodings, binaries, quotes, long cells, title rows, sheets | Most pass. Remainders in QA-02, QA-04, QA-08 and new QA-32, QA-33, QA-34 |
| Reviews: speed | 20,000 rows 1.9 s; 24 MB files 14.5 to 14.8 s; 200 KB one word cell 0.1 s | Pass. Longest stalls 185 ms, about 1.0 s and (one 20 MB cell) 1.7 s |
| Review hook quality | Every hook from the sample, a one row file, a three row file and a fresh 24 review file of mine, graded 1 to 10 | 32 of 33 at 7 or higher, one at 6. Section 5 |
| Seed library | 402 hooks checked by code; 40 random hooks graded by me | Pass. Section 6 |
| Accessibility | `09-a11y.cjs` and `k2.cjs`: tab order, roving focus in chip groups, focus after removal, zoom | Pass, 39 of 39 and 10 of 11 (the miss is my script reading native radios wrongly). 14 tab stops from the tab list to Generate, was 75 |
| Drag and drop | Drop beside the box, two files at once | Pass, with synthetic events only |
| Security | XSS through reviews, AI text, server error text and stored favorites; key leak search; third party requests | Nothing found. Server error HTML is shown as text |

## 3. Findings

Severity in the second column is the round one severity for QA-01 to QA-30. "Left open" is the severity of what remains.

| Id | Was | Title | Round two status | Left open |
| --- | --- | --- | --- | --- |
| QA-01 | Major | Review sourced hooks miss the quality bar | Partly fixed | Nit |
| QA-02 | Major | A long header question is read as a review and shown as a customer quote | Partly fixed | Minor |
| QA-03 | Major | Windows 1252 CSV files corrupt quotes with no warning | Verified | none |
| QA-04 | Minor | Images and other binary files are accepted as review data | Partly fixed | Nit |
| QA-05 | Minor | One unterminated quote swallows the rest of a CSV | Verified | none |
| QA-06 | Minor | Very long cells freeze the page for 9 to 25 seconds | Verified | none |
| QA-07 | Minor | Theme clustering noise | Open | Minor |
| QA-08 | Minor | Title rows above the header lose the header | Partly fixed | Minor |
| QA-09 | Minor | Multi sheet workbooks: other sheets ignored silently | Verified | none |
| QA-10 | Minor | AI request cannot be cancelled; 241 second lock | Verified | none |
| QA-11 | Minor | HTTP 400 sent twice, server's reason thrown away | Verified | none |
| QA-12 | Minor | Key with a stray character reported as an internet problem | Verified | none |
| QA-13 | Minor | AI hooks tagged outside the selected filters shown as matches | Verified | none |
| QA-14 | Minor | Sharpen: fabricated quotes pass; repairs not reported | Partly fixed | Nit |
| QA-15 | Minor | Never claim list enforced only by the prompt | Partly fixed | Nit |
| QA-16 | Minor | Favorites and key silently not saved when storage fails | Verified | none |
| QA-17 | Minor | Two open tabs overwrite each other's favorites | Verified | none |
| QA-18 | Minor | No error boundary | Verified | none |
| QA-19 | Minor | Low contrast text on hook cards | Verified | none |
| QA-20 | Minor | 75 tab stops before Generate; focus lost after removing a favorite | Verified | none |
| QA-21 | Minor | Drop beside the dropzone replaces the app; second file ignored silently | Verified | none |
| QA-22 | Minor | README statements that do not hold | Partly fixed | Nit |
| QA-23 | Nit | Results look current after a filter change | Verified | none |
| QA-24 | Nit | Dash cleanup misses some dash characters | Verified | none |
| QA-25 | Nit | Clipboard fallback leaves a hidden textarea | Verified | none |
| QA-26 | Nit | Favorite ids collide | Verified | none |
| QA-27 | Nit | Documented commands rewrite tracked files | Verified | none |
| QA-28 | Nit | Smaller accessibility items | Verified | none |
| QA-29 | Nit | Smaller file handling items | Verified | none |
| QA-30 | Nit | Regenerate message when Claude repeats itself | Verified | none |
| QA-31 | new | A long unbroken server message makes the page wider than the screen | Open | Minor |
| QA-32 | new | A real CSV whose first cell starts with `ID3` or `OTTO` is refused as audio or a font | Open | Minor |
| QA-33 | new | Mac Roman files and files with one bad byte are read as Windows 1252 and garbled text is quoted | Open | Minor |
| QA-34 | new | Unterminated quote edge cases: "10,000 quotation marks" and the 60 line break limit | Open | Nit |
| QA-35 | new | Keyboard focus drops to the page body after Cancel | Open | Nit |
| QA-36 | new | Few hooks from reviews that do not use the sample's vocabulary | Open | Minor |
| QA-37 | new | Complaint mode puts "Sound familiar?" in front of praise | Open | Nit |

## 4. Finding detail

Each entry keeps the round one finding in short form, then the retest.

### QA-01 Review sourced hooks miss the quality bar

- Round one severity: Major
- Status: Partly fixed. What remains is a Nit.
- Round one: 22 of 40 sample hooks graded under 7 (mean 6.2). 23 of 40 were canned template lines shown with a "Review sourced" badge over a quote that often did not back them or said the opposite. Spans were cut mid thought. A one row file gave 9 hooks, a three row file 17.
- What changed: the sample now gives 24 hooks, 21 of them the customer's own words and 3 "Written lines". Each card says which kind it is ("Customer words" with "Original quote", or "Written line" with "Review behind this line"). A written line is shown only when a review sentence contains the words that back it. Lines the code grades under 7 are left out and counted in a note. One row gives 2 hooks, three rows give 4.
- Retest against the bar the brief sets:
  1. Nothing under 7 shown by default: 32 of 33 hooks I graded are at 7 or higher (section 5). One sample line gets a 6 from me: `"Fits my two different speedlights, which saved me buying two sets."` It is a feature statement, not a scroll stopper. That is a one point judgment call on one line, which is why this is not marked Verified outright.
  2. Every quote supports its hook: yes for all four written lines I saw. "Grid it, gel it. One snap each." sits over "I stack a blue gel and a grid for a moody rim light at receptions." "What if your whole lighting kit fit in one pocket?" sits over "The whole kit squashed into a side pocket." "Flash, minus the fear." sits over "I called myself a natural light photographer for five years because I was scared of flash." "Still fixing mixed light in post?" sits over "No more fixing mixed light in post, it is a game changer."
  3. Exact slice rule: holds. Every "Original quote" and every span in quotation marks was found verbatim in the raw file, by code, for the sample CSV, the sample XLSX and every well formed file in the run. Each quote is used once.
  4. No span is cut mid thought any more. The three cut lines from round one are either complete now or gone.
- Evidence: `r2/04-reviews-sample.log`, `sample-csv-result.json` (round two data), `r2/rf-orig-b.json` (`26-one-row.csv`, `26b-three-rows.csv`), `r2/rf-q01.json`, `r2/shots/rf-q01-fresh-csv.png`.
- See QA-36 for the other side of the stricter bar: thin output on unfamiliar reviews.

### QA-02 A long header question is read as a review

- Round one severity: Major
- Status: Partly fixed. What remains is Minor.
- Round one: a survey export whose third column header was a long question came out as "7 reviews", columns named "Column 1" to "Column 3", no rating column, and the brand's question shown in quotation marks as a customer testimonial.
- Retest, original files: `32-survey-header.csv` and `32b-survey-header-statement.csv` are now read correctly. The question is kept as the column name, the rating column is found, 6 reviews.
- Variations that pass: Google Forms style with a Timestamp column, a semicolon file with a question header, two long question headers in one file, an XLSX survey, "What our customers told us...", and 45 of 49 combinations of seven realistic prompts across seven column layouts (`r2/hdr3.mjs`). Every layout with three or more columns passed.
- What remains:
  1. A prompt written as a statement, in a file with one or two columns, is still read as data and can still be shown as a customer quote. Steps: save this as `.csv` and upload it (it is `r2/files4/v02l-statement-prompt-two-columns.csv`).

```
Stars,We would love to hear how the kit saved your first dance coverage last season
5,I used to dread dark receptions with no ceiling to bounce off. Now I snap the sphere on and the light looks soft every time.
4,"Swapping modifiers takes about two seconds, which saved my first dance coverage. I only wish the price was a little lower."
5,The orange gel matched the tungsten room before the first frame. No more fixing mixed light in post.
5,The magnets are strong and the grip stays on my flash through a twelve hour wedding.
5,"I was scared of flash for years. This kit made it simple, and now I am confident shooting indoors at night."
4,It squashes flat in my bag and gives me big soft light in tiny apartments.
```

     Expected: 6 reviews, "Stars" as the rating column, the prompt as a column name. Actual: "7 rows, 2 columns. 7 reviews used.", columns "Column 1" and "Column 2", no rating column, and hook 6 of 8 is `"We would love to hear how the kit saved your first dance coverage last season"` with the "Customer words" badge and "Original quote" caption. The same happens with the single column version (`v02m`) and with `Name,` or `Id,` as the first column. The app does say "This file has no header row, so the columns are numbered and the first row is read as a review", which is why this is Minor and not Major: the user is told, and the case needs a narrow file shape.
  2. `v02e-first-person-prompt.csv` (`Stars,My favorite thing about my MagMod kit and how I use it on a wedding day from start to finish`): header read as data and the rating column lost, but the prompt is not turned into a hook.
  3. A headerless single column file whose first review is very short ("Love it.") or ends in a question mark loses that review as the column name, with no note (`r2/files/v02h`, `v02i`). Nit.
- Evidence: `r2/rf-v02.json`, `r2/rf-v02l.json`, `r2/hdr2.mjs` and `r2/hdr3.mjs` output. Code: `isHeaderRow`, `src/lib/csv.js` line 288. A known header word in the first column ("Stars") does not outweigh a sentence in the second.

### QA-03 Windows 1252 CSV files are decoded as UTF 8

- Round one severity: Major
- Status: Verified
- Round one: curly quotes and accents became U+FFFD in the preview, in hooks and in the "original quote", with no warning.
- Retest: `23-cp1252.csv` is read as Windows 1252. The summary says so, a warning suggests saving as "CSV UTF-8", and the quote shows the customer's curly quotes and "café" correctly.
- Variations that pass: Windows 1252 with semicolons and CRLF, Latin 1, UTF 16 big and little endian without a byte order mark, and a file that already contains U+FFFD (warning, a "damaged" note, the damaged sentence is not quoted).
- A related case that does not pass is filed as new finding QA-33.
- Evidence: `r2/rf-orig-b.json`, `r2/rf-v03.json`. Code: `decodeBytes`, `src/lib/ingest.js` line 103.

### QA-04 Images and other binary files are accepted as review data

- Round one severity: Minor
- Status: Partly fixed. What remains is a Nit.
- Round one: a PNG gave "98 rows, 1 column. 95 reviews used" and a hook made of binary bytes. A PDF, random bytes and JSON were mined too.
- Retest: PNG, woff2, random bytes, PDF, JSON and old `.xls` are refused by name. New: BMP, WebP, ICO, JPEG, gzip, docx, TIFF and GIF are refused whatever the extension. Control characters and NUL padding inside a real CSV are tolerated.
- What remains: text files that are not spreadsheets still load with no error and no warning. An SVG gives "1 row, 4 columns. 1 review used." An HTML page gives "4 rows, 1 column". Markdown and NDJSON load. An XML file yields one hook from text inside its tags. README line 124 says such a file "still loads, with a warning"; I saw no warning for these five.
- The stricter sniffing also causes a regression, filed as QA-32.
- Evidence: `r2/rf-v04.json` (`v04d`, `v04e`, `v04i`, `v04m`, `v04p`).

### QA-05 One unterminated quote swallows the rest of a CSV

- Round one severity: Minor
- Status: Verified
- Round one: one open quote made the whole file one cell and hooks quoted CSV debris.
- Retest: `24-unterminated-quote.csv` gives 39 rows and a warning that a quotation mark was never closed. Variations with an open quote in the middle of the file and with two open quotes recover with a correct warning. Inch marks inside cells are fine.
- Two edge cases are filed as QA-34.
- Evidence: `r2/rf-orig-b.json`, `r2/rf-v05.json`.

### QA-06 Very long cells freeze the page

- Round one severity: Minor
- Status: Verified
- Round one: a 200 KB cell of one repeated word froze the page for 25 s; a 1.28 MB cell for 9.4 s.
- Retest: the same two files take 112 ms and 129 ms, with a note that the cell was cut at 6,000 characters. New: 4,000 rows of 5,999 characters (24 MB) 14.8 s with a longest stall of 987 ms; one 20 MB cell 3.1 s with a stall of 1,710 ms; a 3 MB cell with no spaces 261 ms; 5,000 columns 313 ms. The 24 MB, 160,000 row file takes 14.5 s with a longest stall of 1,004 ms.
- Evidence: `r2/rf-orig-a.json`, `r2/rf-v06.json`.

### QA-07 Theme clustering noise

- Round one severity: Minor
- Status: Open
- Round one: the Durability theme collected unrelated sentences ("Editing time dropped"), was flagged as mostly complaints and so lost its best praise; catch all themes had junk names; pain quotes were misfiled.
- Retest: junk catch all names ("three", "wish", "hour") are gone. The core problem is not fixed and now costs more, because a theme flagged "Mostly complaints" has its praise blocked from hooks as well.
- Steps: upload `r2/files/q01-fresh.csv` (24 reviews I wrote, average rating 4.2). Read the Themes panel.
- Expected: a theme is called "Mostly complaints" only when most of what is said about it is a complaint, and sentences sit under themes they are about.
- Actual: 8 of 15 themes are flagged "Mostly complaints". Each has only one to three sentences, and one complaint out of two is enough. Examples:
  1. "Weight on the flash": flagged because of one complaint. The other sentence, "This weighs less than my lunch." (5 stars), is then never offered as a hook.
  2. "Price and value": flagged; "This year the lobby portraits paid for the whole kit in one weekend." is lost with it.
  3. "Creative control": holds "Arrived with a tear near the rim." (matched on "rim") and lists "The steam lit up and the background fell to black.", a 4 star praise, as a pain point.
  4. "Straps, velcro and tape": matched on "I do wish the carrying case had a strap".
  5. "Speed on set" includes "Great product, fast shipping, would recommend."
- The same pattern shows on other small files: 7 of 10 themes flagged in an 11 review file with a 4.3 average, 5 of 7 in an 8 review file.
- Evidence: `r2/themes.mjs` output, `r2/shots/rf-q01-fresh-csv.png`, `r2/rf-v03b.json`, `r2/rf-v04.json` (`v04l`). Code: `src/lib/reviews.js` line 915, `complaintLed = t.complaints > 0 && t.complaints >= t.sentences.length / 2`, with no minimum theme size.

### QA-08 Title rows above the header

- Round one severity: Minor
- Status: Partly fixed. What remains is Minor.
- Round one: an XLSX with a merged title row and blank rows above the header lost the header and counted it as a review.
- Retest: `21-merged-title-rows.xlsx` now reads correctly and a note lists the title rows that were set aside. A single title row and footer rows also pass.
- What remains:
  1. A CSV with title lines above the table. Steps: upload `r2/files/v08d-title-rows.csv`, which starts

```
MagMod review export
Generated 2025-06-01 by the reviews app

Order,Stars,Item,Comment
A1000,5,MagBox,Shot forty corporate headshots in a conference room ...
```

     Expected (README line 97): "Title lines and blank rows above the table are set aside and listed." Actual: "26 rows, 1 column. 26 reviews used.", the column is named "MagMod review export", ratings and products are lost, there is no warning, and one hook quotes CSV debris with the "Customer words" badge: `"A1017,4,MagGrid,My second shooter borrowed it at a barn wedding and I did not get it back until dessert."` Cause: `detectDelimiter`, `src/lib/csv.js` line 19, decides from the first line only; a title line has no delimiter, so the whole file becomes one column.
  2. An XLSX whose title rows fill two cells ("Report:", "MagMod reviews Q2") followed by blank rows (`v08b`): header lost ("Column 4"), rating column lost, the header counted as a review ("25 reviews used" for 24), no title note.
  3. A headerless file whose first two rows have an empty first cell (`v08f`): two real reviews are set aside as "title rows". They are listed in the note, so the user can see it.
- Evidence: `r2/rf-v08.json`. Code: `countTitleRows`, `src/lib/csv.js` line 354.

### QA-09 Multi sheet workbooks

- Round one severity: Minor
- Status: Verified
- Round one: only one sheet was mined and nothing said the others were ignored.
- Retest: `20b-two-review-sheets.xlsx` merges "2024" and "2025" and says so. `20-multi-sheet.xlsx` names the sheet used and lists the others with a reason. Variations: sheets with reordered columns and with upper case headers are merged correctly; a sheet with an extra column is skipped and named ("its columns differ"); a notes sheet is named ("no review text"). There is no picker, by design, and the README tells the user to save a differing sheet as its own file. That is acceptable.
- Evidence: `r2/rf-orig-b.json`, `r2/rf-v08.json`.

### QA-10 AI request cannot be cancelled

- Round one severity: Minor
- Status: Verified
- Round one: a hung connection locked the button for 241 seconds, with no cancel and no progress.
- Retest: a wait row shows the seconds waited, when it will give up, and a Cancel button. Measured limits on a hung connection: 46.1 s for 1 hook, 49 s for 6, 50 s for 8, 75.1 s for 50, 60 s for Sharpen. One request, no retries. Cancel by mouse or keyboard shows library hooks at once with "You cancelled the request to Claude. Showing hooks from the seed library instead." A late answer after Cancel is ignored. The next request works. The wait row survives a tab switch. Sharpen cancel keeps the offline hooks. A 429 with `retry-after: 20` now returns in 0.13 s.
- Evidence: `r2/06-hang.log`, `r2/a2a.log`, `r2/a4.log`, `r2/a4b.log`, `r2/s2.log`.
- A small focus issue after Cancel is filed as QA-35. A risk I could not test is in section 7.

### QA-11 HTTP 400 handling

- Round one severity: Minor
- Status: Verified
- Round one: every 400 was sent twice and the server's reason was thrown away.
- Retest: a plain 400 makes one request and shows `Anthropic said: "..."` with the server's words as text (HTML in the message is not executed). A 400 that complains about the fallback beta makes one retry without it, as designed. A low credit 400 gets its own message. 413 makes one request and shows the server's words. 500 and 429 make one request.
- The longer message causes a layout regression, filed as QA-31.
- Evidence: `r2/06b.log`, `r2/a2a.log`.

### QA-12 Key with a stray non ASCII character

- Round one severity: Minor
- Status: Verified
- Round one: a key with a Cyrillic or accented character sent nothing and blamed the internet connection.
- Retest: the same key is refused at save with a message that names the bad characters. Variations: surrounding quotes, line breaks, inner spaces and zero width characters are removed and the cleaned key is what gets sent; a curly apostrophe inside the key is removed without a word; a damaged key already in storage shows a note in Settings, sends nothing, and the Generate message is about the key.
- Evidence: `r2/08.log`, `r2/a2c.log`.

### QA-13 AI hooks tagged outside the selected filters

- Round one severity: Minor
- Status: Verified
- Round one: AI hooks with valid tags outside the selection were shown as normal matches.
- Retest: they are marked "Near match" with the filter that differs, and a notice says so. Variations with format, pain point and multi select persona filters behave the same.
- Evidence: `r2/06a.log` (A21), `r2/a2a.log`.

### QA-14 Sharpen with Claude

- Round one severity: Minor
- Status: Partly fixed. What remains is a Nit.
- Round one: invented words in single quotes or guillemets passed as customer words; after double quotes were stripped the invented claim stayed with no Needs proof badge; repairs and drops were not reported.
- Retest: all four round one items are fixed. The notice now gives counts and reasons, for example "Claude added 4 sharpened hooks. 9 more were left out: 6 put words in quotation marks that are not in the review, 2 had no matching quote or the wrong length, 1 repeated a line you already have."
- Variations that are dropped, correctly: German low quotes, single angle quotes, CJK brackets, backticks, a slice with an ellipsis, a slice taken from a different quote, a lower cased slice, and unquoted "Customers say...", "One photographer swears...", "Reviewers keep calling...". A number in a sharpened line forces Needs proof.
- What remains: three attribution patterns with no quotation marks are still shown, as a "Written line" with no Needs proof badge, above an unrelated "Review behind this line":
  - `Her words: *this dome rescued my whole busy season* and she meant it.`
  - `According to one wedding shooter, nothing else even comes close.`
  - `Real customer, real words: best light I ever had at a wedding.`
- Also confirmed: an honest paraphrase that uses a speech verb ("Photographers say ...") is dropped. That is the right side to err on.
- Evidence: `r2/07.log`, `r2/s2.log`, `r2/shots/sharpen-variations.png`. This needs a model answer that ignores its instructions, which I could only simulate.

### QA-15 The never claim list is enforced only by the prompt

- Round one severity: Minor
- Status: Partly fixed. What remains is a Nit.
- Round one: "Fits every flash ever made, guaranteed unbreakable" from the model was shown as a normal hook.
- Retest: that line is dropped and a notice names the claims. Review quotes that make such a claim are left out with a note. 0 of 402 seed hooks trip the guard.
- What remains, as expected from a pattern list:
  1. Rewordings pass: "Whatever flash you own, it fits. Done.", "Backed for life, built for wedding season chaos.", "Made for every flash in your bag.", "Zero setup. Zero light lost.", "Tough enough to outlive your camera bag."
  2. Two harmless lines are dropped: "Never lose the first dance to a slow modifier again." (read as "pieces cannot be lost") and "Fits any budget? No. Worth it? Yes."
- Evidence: `r2/claims-check.mjs` output, `r2/a2b.log`. Code: `src/lib/claims.js`.

### QA-16 Favorites and key silently not saved when storage is full or blocked

- Round one severity: Minor
- Status: Verified
- Round one: "Added to favorites." with nothing saved; Settings said "Key saved" with storage blocked.
- Retest: a banner says "Not saving. This browser's storage for this site is full..." and the toast reads "Added for this tab only. This browser's storage is full, so it will not be saved." The blocked case has matching wording. The banner fits at 375 and 320.
- Evidence: `r2/08.log`, `r2/lay.log`.

### QA-17 Two open tabs overwrite each other's favorites

- Round one severity: Minor
- Status: Verified
- Round one: a second tab wrote its stale list over the first tab's favorites.
- Retest: changes sync between tabs with no reload; removal syncs; a damaged list written by another tab is handled ("3 saved entries were damaged and could not be shown"); corrupt JSON is survived; lists merge when one tab cannot write; a key saved in one tab enables AI in the other and a key removed in one cannot be used from the other.
- Note: when both tabs add a favorite in the same instant, one was lost in 1 of 2 scripted runs. A person cannot click in two tabs at once, so I do not count it, but README line 65 ("two tabs never overwrite each other") is a little stronger than the code.
- Evidence: `r2/st2.log`.

### QA-18 No error boundary

- Round one severity: Minor
- Status: Verified
- Round one: one malformed stored favorite gave a blank page on every reload.
- Retest: every malformed shape from round one now loads, with bad fields dropped. A forced render error shows "Something broke. This tab hit an error. Nothing has been deleted..." with "Reload the app", "Try again without reloading" and "Clear saved favorites". The tab bar stays, Try again recovers, favorites survive. The screen is on brand (`r2/shots/error-screen.png`).
- Not tested: that the other tabs keep working while one is broken. My only way to force an error broke every panel at once.
- Evidence: `r2/08.log`, `r2/st2.log`.

### QA-19 Low contrast text on hook cards

- Round one severity: Minor
- Status: Verified
- Retest: the contrast audit finds nothing below 4.5 to 1 on any tab at 1280, 375 or 320.
- Evidence: `audit-d.json`, `audit-p.json`, `audit-w320.json` (round two data).

### QA-20 Keyboard

- Round one severity: Minor
- Status: Verified
- Round one: 75 tab stops before Generate; focus fell to the page body after removing a favorite.
- Retest: each chip group is one tab stop with arrow keys inside it. 14 stops from the tab list to Generate. Arrows, Home, End and wrap work; Space and Enter toggle and keep focus; Tab leaves the group and Shift+Tab returns to the same chip; a collapsed group is skipped; focus survives the Library list refresh. Removing a favorite moves focus to the next card, and to the heading when the list empties.
- Evidence: `r2/09.log`, `r2/k2.log` (Q1 to Q11; Q8 is my script reading native radio buttons through `aria-checked`, the arrows do switch Source).

### QA-21 Drag and drop

- Round one severity: Minor
- Status: Verified, with synthetic events only
- Retest: a file dropped beside the box is read by the Reviews tab and the browser does not navigate away. Two files at once: the first is read and a note names it and says one was ignored.
- Evidence: `r2/09.log`. A real drag from a desktop file manager could not be done here.

### QA-22 README statements that do not hold

- Round one severity: Minor
- Status: Partly fixed. What remains is a Nit.
- Fixed: the Node range (line 15 and `scripts/node-version.mjs`), binary files, the "does not freeze" claim, the sheets wording, the Playwright install line.
- New statements that do not fully hold:
  1. Line 97: "Title lines and blank rows above the table are set aside and listed." Not for a CSV (QA-08).
  2. Line 95: "never shows a damaged sentence as a quote". Not when the wrong encoding is guessed (QA-33).
  3. Line 124: a file that does not read like reviews "still loads, with a warning". No warning for SVG, HTML, Markdown, XML or NDJSON (QA-04).
  4. Line 126: "the longest pause under one second". I measured 1,004 ms on the same kind of file and 1,710 ms for one 20 MB cell. Close enough on another machine, but "about one second" is safer.
- Everything else I checked in the README matched, including the wait limits, the 24 sample hooks, key cleaning and the tap target sizes.

### QA-23 to QA-30

| Id | Round one | Round two retest | Status |
| --- | --- | --- | --- |
| QA-23 | Old cards stayed after a filter change with no hint | A note says "You changed the filters after these hooks were drawn" and offers Regenerate. Fits at 375 and 320 | Verified |
| QA-24 | Double hyphens and three dash characters passed; a spaced en dash lost its spaces | No dash character or double hyphen reaches the screen in any variation I sent, through Generate or through Sharpen. "Really, done in one snap." and "Setup in 10 to 20 seconds". One oddity: an em dash inside a compound becomes a comma ("A well, known trick") | Verified |
| QA-25 | Hidden textarea left behind when copy throws | Removed in every case (`02` C09) | Verified |
| QA-26 | Favorite ids collided on the first 60 characters | Ids are a hash of the whole text; three near identical hooks get three ids | Verified |
| QA-27 | `npm start` rewrote the lockfile; `npm run samples` changed the XLSX bytes | `npm start` uses `npm ci`; md5 of the lockfile and samples unchanged after start and after two `npm run samples` runs | Verified |
| QA-28 | Slider had no value text; Source ignored arrow keys; small targets | Slider reads "10 hooks". Source is a native radio group and arrows work; with no key the AI option cannot be selected. No small targets on phone widths. Desktop chips stay 34 px with a mouse, which the README states and which is above the 24 px minimum | Verified |
| QA-29 | XLSX named `.csv` rejected; UTF 16 without a mark rejected; English lines over German quotes; Pros and Cons half read; size checked late | XLSX named `.csv` is read with a note. UTF 16 without a mark is read. Non English gives 0 hooks and a warning. Pros and Cons are read together. 30 MB is refused before reading. A CSV named `.xlsx` still errors, with a message that says to rename it, which is fine | Verified |
| QA-30 | Repeats from Claude reported as "no usable hooks" | "Claude only sent back hooks that are already on screen or in the seed library, so there was nothing new to show." | Verified |

### QA-31 A long unbroken server message makes the page wider than the screen (new)

- Severity: Minor. A regression from the QA-11 fix.
- Status: Open
- Steps: phone width (375 or 320). Save any key, choose AI, press Generate while the API answers 400 `invalid_request_error` with this message: `output_config.format.schema.properties.hooks.items.properties.personas.items.enum: value_not_supported_for_this_particular_model_configuration_at_all`. Real Anthropic validation errors contain long dotted paths like this one.
- Expected: the notice wraps inside the screen.
- Actual: the page becomes 635 px wide on a 375 px or 320 px screen. Everything shrinks to the left half, the page scrolls sideways, and taps on the bottom tab bar miss. On desktop a 300 character token makes the page 2,355 px wide.
- Evidence: `r2/lay.log`, `r2/shots/lay-375-generate-long-server-message.png`, `r2/a2a.log`. Cause: `.notice`, `src/styles.css` line 363, has no `overflow-wrap`, unlike the hook card rules.

### QA-32 A real CSV that starts with certain letters is refused as a media file (new)

- Severity: Minor. A regression from the QA-04 fix.
- Status: Open
- Steps: upload a headerless CSV whose first cell begins with `ID3`, for example a first line of `ID3000,5,Shot forty corporate headshots in a conference room ...` (`r2/files/v04j-first-cell-ID3.csv`). Or one that begins with `OTTO` (`v04k`).
- Expected: the file is read.
- Actual: "This is an audio file. It does not look like a CSV or XLSX file." and, for `OTTO`, "This is a font file." The user cannot get past it without editing the file.
- Evidence: `r2/rf-v04.json`. Cause: `SIGNATURES`, `src/lib/ingest.js` line 34, matches printable magic numbers as a bare prefix. By reading the code, `GIF8`, `RIFF`, `BZh`, `Rar!`, `wOFF`, `8BPS` and `%PDF` behave the same; I ran only `ID3` and `OTTO`. A check that the rest of the first kilobyte is not plain text would fix it.

### QA-33 Garbled text is quoted when the encoding guess is wrong (new)

- Severity: Minor
- Status: Open
- Steps: (a) save the QA-03 file as Mac Roman instead of Windows 1252 (`r2/files/v03h-23-as-macroman.csv`). (b) Take a valid UTF 8 file with curly quotes and add one invalid byte anywhere (`v03i-23-utf8-bad-byte.csv`). Upload each.
- Expected: text decoded correctly, or the damaged sentences kept out of hooks, as README line 95 promises.
- Actual: both are "read as Windows 1252" with the general warning. Hooks then quote garbled text with the "Customer words" badge: (a) `"My second shooter said Òthat is the best light I have seenÓ and bought one."` (b) `"My second shooter said â€œthat is the best light I have seenâ€ and bought one.’"`. In (b) one bad byte in a whole UTF 8 file throws away the correct decoding of everything else.
- Evidence: `r2/rf-v03b.json`. Code: `decodeBytes`, `src/lib/ingest.js` lines 103 to 123: strict UTF 8 or else Windows 1252, nothing between. Suggested: when only a few bytes are invalid, decode as UTF 8 with replacement and mark those sentences damaged; treat the classic `â€` and `Ò...Ó` patterns as damaged.

### QA-34 Unterminated quote edge cases (new)

- Severity: Nit
- Status: Open
- Actual:
  1. A file whose last row opens a quote and has no final line break (`r2/files/v05b`) is parsed correctly, but the warning says "10,000 quotation marks were opened and never closed". Cause: the loop in `finishParse`, `src/lib/csv.js` line 208, counts each pass up to its guard of 10,000.
  2. A properly quoted cell with more than 60 line breaks (`v05d`, a long pasted review) is treated as unterminated and split apart: "73 rows, 4 columns. 8 reviews used, 53 blank rows skipped", rating column lost. Cause: `MAX_QUOTED_LINE_BREAKS = 60`, line 88.
- Evidence: `r2/rf-v05.json`.

### QA-35 Keyboard focus drops to the page body after Cancel (new)

- Severity: Nit
- Status: Open
- Steps: start an AI request, Tab to Cancel, press Enter. Same on Sharpen.
- Expected: focus returns to the Generate (or Sharpen) button.
- Actual: the wait row is removed and `document.activeElement` is the body, so a keyboard user starts again from the top.
- Evidence: `r2/a2a.log`, `r2/s2.log`. Code: `src/components/AiWait.jsx` line 37.

### QA-36 Few hooks from reviews that do not use the sample's vocabulary (new)

- Severity: Minor
- Status: Open
- Steps: upload `r2/files/q01-fresh.csv`: 24 detailed reviews I wrote for this round (food, pets, school photos, candles, recitals; columns Order, Stars, Item, Comment; average 4.2).
- Expected: a usable list. The file has at least ten lines a copywriter would lift.
- Actual: 3 hooks. The notes say 18 lines graded under 7 and 8 themes were skipped. Lines left out, with the app's own grade (`r2/grade.mjs`):
  - "The best thing I can say: guests stopped squinting." 6.8
  - "My second shooter borrowed it at a barn wedding and I did not get it back until dessert." 6.7
  - "Watched one video in the car, popped the dome on, and the pictures made my sister cry." 5.7
  - "Sets up quicker than my coffee order." 4.4
  - "The HR lady asked if I retouched them on the spot." 4.4
  - "This weighs less than my lunch." 4.0, and blocked by QA-07
  - "Senior portraits behind the bleachers at dusk used to end when the sun did." and "Bare flash gave me demon eyes and a shiny nose, the dome gives me fur you want to touch.": no standalone span found
  - Two lines the code graded 7.9 and 7.8 ("My daughter's quinceanera was in a dim banquet hall and I panicked." and "I dreaded dance recital season: ...") are not shown either, because they count as neither praise nor an old way story.
- A six review file gave 0 hooks.
- Why it matters: the three hooks shown are good, and the page is honest about what it left out, so nothing misleads. But the scoring rewards the word lists it was built on, and a marketer with a real export will get a much shorter list than the sample suggests. Sharpen with Claude is the intended way to get more, and I could not test that live.
- Evidence: `r2/rf-q01.json`, `r2/grade.mjs` output. Code: `quoteQuality`, `src/lib/reviews.js` line 1151.

### QA-37 Complaint mode puts "Sound familiar?" in front of praise (new)

- Severity: Nit
- Status: Open
- Steps: load the sample, tick "Use low star complaints as pains".
- Actual: hook 2 is `Sound familiar? "The MagBox opens like an umbrella and I am shooting before the toddler loses interest."` That sentence is praise from a 5 star review. In the same mode MagMod's own complaints become hooks ("The gels are small and I have already lost three of them at receptions."), which is what the option is for; its label says "Turn on for reviews of someone else's product."
- Evidence: `r2/rf-samplec.json`.

## 5. Review hook quality grades

Scale and rules are the same as round one: 1 to 10 for scroll stopping power, default settings, no key. A written line is graded as a line and loses two points when the quote under it does not support it. No hook lost points for that this round. Bar from the brief: nothing under 7 shown by default.

### Sample CSV (24 hooks)

Distribution: 8: 10 hooks. 7: 13. 6: 1. At or above 7: 23 of 24. Mean 7.4. Round one was 18 of 40 and a mean of 6.2.

| No | Kind | Hook | Grade | Note |
| --- | --- | --- | --- | --- |
| 1 | customer words | Sound familiar? "I used to dread receptions with black ceilings." | 7 | |
| 2 | customer words | "I used to turn down indoor sessions all winter." | 7 | |
| 3 | customer words | "I have not touched velcro or gaffer tape since I bought this." | 8 | |
| 4 | written line | Grid it, gel it. One snap each. | 7 | Backed by a review about stacking a gel and a grid |
| 5 | customer words | "My umbrella once blew into a lake." | 8 | Best opener in the list |
| 6 | customer words | "Before, I had flat on camera flash or nothing." | 7 | |
| 7 | customer words | "The magnets hold the diffuser on in wind that used to destroy my umbrellas." | 7 | |
| 8 | written line | What if your whole lighting kit fit in one pocket? | 7 | Backed: "squashed into a side pocket" |
| 9 | customer words | Sound familiar? "I wasted so much money on cheap diffusers before this." | 7 | |
| 10 | customer words | "My old softbox took ten minutes and a lot of swearing." | 8 | |
| 11 | customer words | "My old plastic dome cracked in a month." | 7 | About a rival's dome, which is the right use of an old way story |
| 12 | written line | Flash, minus the fear. | 7 | Backed: "scared of flash" |
| 13 | customer words | "Fits my two different speedlights, which saved me buying two sets." | 6 | A feature statement. The one line under the bar |
| 14 | customer words | "The first dance started early and I had maybe five seconds." | 8 | |
| 15 | customer words | "Every wedding photographer I follow seems to have one of these on their flash." | 7 | Needs the product in the picture |
| 16 | customer words | "If a setup takes more than five seconds I skip it." | 8 | |
| 17 | customer words | "It is like carrying a small window in my bag." | 8 | |
| 18 | customer words | "This kit made it simple enough that I finally tried, and my indoor sessions look ten times better." | 7 | Complete now; was cut mid thought in round one |
| 19 | customer words | "The MagBounce gives me window style light at 4pm in December" | 8 | |
| 20 | customer words | "I switched flash brands last year and was sure I would have to rebuy everything." | 7 | |
| 21 | customer words | "I looked like I knew what I was doing, which is half the job." | 8 | |
| 22 | customer words | "Flat even light made my portraits look like yearbook photos." | 7 | |
| 23 | customer words | "My old modifiers would have needed their own suitcase." | 8 | |
| 24 | customer words | "From bag to first frame in under a minute, by myself, in a parking lot." | 8 | |

### One row file (2 hooks) and three row file (4 hooks)

| File | Hook | Grade |
| --- | --- | --- |
| one row, three rows | Sound familiar? "I used to dread dark receptions with no ceiling to bounce off." | 7 |
| one row, three rows | "Now I snap the sphere on and the light looks soft every time." | 7 |
| three rows | "Swapping modifiers takes about two seconds, which saved my first dance coverage." | 8 |
| three rows | Still fixing mixed light in post? (written line, backed by "No more fixing mixed light in post") | 7 |

Round one gave 9 and 17 hooks for these files, mostly canned. Now every hook traces to a sentence in the file.

### Fresh file of mine (24 reviews, 3 hooks)

| Hook | Grade |
| --- | --- |
| "One softbox on a stick and everybody looked like they had slept eight hours." | 8 |
| "Last Friday we kept going forty minutes past sunset." | 7 |
| "Product shots for my candle shop used to mean a tent, two lamps and a bedsheet." | 8 |

### All review hooks graded this round

33 hooks shown across the four files (the one row hooks appear again in the three row file). 8: 13. 7: 19. 6: 1. Nothing below 6. Every quote supports its hook. Every quoted span is an exact slice of the file.

What is still weak is not what is shown but how little is shown for unfamiliar reviews (QA-36) and how themes are judged (QA-07).

## 6. Seed library

Checked by code on `src/data/hooks.json` in the clean copy (`r2/seed.py`):

| Check | Result |
| --- | --- |
| 300 or more hooks | 402, all ids unique |
| Every score 7 or higher | Yes. 7: 169, 8: 184, 9: 45, 10: 4. All whole numbers |
| No em or en dashes | None. No character in U+2010 to U+2015 or U+2212, no double hyphen |
| Every Stat hook carries `needsProof` | 25 of 25 |
| Every Testimonial hook carries `needsProof` | 27 of 27 |
| Every price hook carries `needsProof` | 8 hooks state a price figure (`$`, "bucks"); all 8 carry it. 5 more mention cost or pay with no figure and no claim ("How many inquiries did winter cost you?"); those are not price claims |
| No near duplicates | No exact duplicate after normalising. No pair at or above 0.6 word overlap or 0.4 three word overlap. With common words removed, no pair reaches 0.42 |
| Length | 6 to 16 words |

Also looked at: 15 hooks hold a number without `needsProof`. All are scene setting ("Gym opens at 2:30. Practice at 3."), not statistics. 15 hooks hold quoted speech without it; all are a client, an agent or a made up scene speaking, not a customer testimonial. No objection.

My own grades for a random sample of 40 (Python `random.seed(20261210)`, `random.sample(hooks, 40)`), 1 to 10 for scroll stopping power:

Distribution: 9: 4. 8: 18. 7: 15. 6: 3. Mean 7.6. 37 of 40 at 7 or higher.

Lines I score under 7:

| Id | Stored score | My grade | Hook | Why |
| --- | --- | --- | --- | --- |
| h0349 | 7 | 6 | My flash's free barn doors lost a hinge mid cocktail hour. | "free barn doors" takes a second read |
| h0345 | 7 | 6 | One flash twists, one clips, one straps. Magnets: snap, snap, snap. | The first sentence is hard to picture |
| h0360 | 7 | 6 | POV: tungsten reception, new flash. You're the gel holder now. | The payoff is unclear |

Best of the sample, at 9: h0403 "You bought the flash for her first Christmas. It's her fourth.", h0214 "85 teenagers in shoulder pads are reviewing your setup. Out loud.", h0086 "The DJ won't pause the first dance while you build a softbox.", h0004 "The planner found me at 9:40. "Sparklers moved up. Four minutes.""

All three lines under 7 are a single point below a stored score of 7, which is the level of disagreement I would expect between graders. I do not count it as a finding.

As reported by the build team, not checked by me (ASSUMPTIONS.md items 26 to 32, 40 and 41): two reviewers who wrote none of the lines graded and audited 412 candidates; 300 passed the first round; lines any critic scored under 7 went back for up to three attempts; the stored score is the lowest any critic gave; a tightening pass replaced a line only when a blind critic scored the shorter version at least as well; the final library is 402 hooks with 261 under 12 words; 10 slots stayed empty; one persona and angle pair (pro switching gear with fear of flash) has no hook on purpose.

## 7. Engineers' flags, judged

| Flag | My view |
| --- | --- |
| AI wait limit is 46 to 75 seconds (60 for Sharpen), with Cancel and a counter | Works as described and is a large improvement. Risk I cannot test: a real answer of 50 hooks, with no streaming, may take close to or over 75 seconds, in which case the largest requests would always fall back to the library. Try it once with a real key before relying on it |
| Non beta 400 and 413 make one request and show the server's message | Correct and more useful. It introduced QA-31 |
| Malformed keys are refused at save | Good. The message names the bad characters |
| A key with inner spaces is cleaned and sent | Fine. The cleaned key is what leaves the browser |
| Sharpen drops text that claims customer speech without a verbatim slice, which may drop honest paraphrases | Confirmed: an honest "Photographers say ..." line is dropped. Right trade. The notice says how many were left out and why |
| Desktop mouse chips stay 34 px tall | Acceptable. Above the 24 px minimum, documented, and 44 px on touch and narrow screens |
| Review cells capped at 6,000 characters with a note | Fine. The note appears |
| Multi sheet workbooks merge matching sheets and name the skipped ones, no picker | Fine. Every skipped sheet is named with a reason |
| A CSV named `.xlsx` still errors | Fine. The message says to rename it to `.csv` |
| Old way stories from complaint led themes can still be quoted | Right call. On the sample it yields "My old plastic dome cracked in a month." about a rival's product. In a file of complaints about old MagMod gear ("My old MagGrip tore in a month", `r2/files2/o1-old-magmod.csv`) none of them was quoted |
| Drop outside the box tested with synthetic events only | Same limit for me. Untested with a real drag |

## 8. What could not be tested

- The live Claude API. No key was available and none could be requested. Not verified: that `claude-sonnet-5-5` with structured output, the `server-side-fallback-2026-07-01` beta and `fallbacks: "default"` is accepted by the real service; real CORS preflight; real error bodies; whether real answers arrive inside the 46 to 75 second limits; and above all the quality of real AI hooks and real sharpened review hooks. The request shape was checked against the API documentation by reading, not by running.
- Browsers other than Chromium. No Firefox, Safari or real phone. Touch behaviour and tap targets were measured under emulation.
- Real screen readers. Roles, names and live region text were checked by code.
- Real operating system zoom and a real drag from a file manager.
- Error boundary isolation between tabs (see QA-18).
- Node versions other than 22.23.5, and Windows or macOS.
- Files made by real Excel or by real review platforms. All my files were written by script, and the fresh review file was written by me, so it shares my habits.
- The README instruction to install Playwright.
- Memory use on a low end device near the 25 MB limit.

## 9. Verdict

Round one found three Majors, all in review ingestion. All three are resolved at that level:

- QA-01: the canned lines over unrelated quotes are gone. The sample now gives 24 hooks, 23 of them at 7 or higher by my grading and one at 6, every quote backs its hook, and every quoted span is an exact slice.
- QA-02: survey question headers are kept as headers in every layout I could think of with three or more columns. A narrow one or two column case remains and the app warns about it.
- QA-03: Windows 1252 files are decoded correctly and labelled.

Of the other 27 findings, 21 are fully verified and none of the leftovers is worse than Minor. The fixes brought four small regressions or side effects (QA-31, QA-32, QA-34, QA-35) and none of them touches saved data or shows a false claim. Generate, Library, Favorites, export, key handling, storage, two tab sync, the error screen, keyboard flow and layout at 375 and 320 all held up. The seed library passes every check by code, and 37 of a random 40 hooks grade 7 or higher by my own reading.

There are zero open Blockers and zero open Majors, so this build is signed off. It is signed off with 7 Minors and 8 Nits on the list, and with one thing nobody has yet seen: the app talking to the real Claude API. Before real ad copy is drawn from uploaded reviews, I would fix QA-08, QA-31, QA-07, QA-32, QA-33 and QA-02, in that order, and run one live request of 50 hooks to check the 75 second limit.

Status: SIGNED OFF.
