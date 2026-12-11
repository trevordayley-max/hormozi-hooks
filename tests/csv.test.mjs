import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseCsv, parseCsvAsync, parseCsvTable, rowsToTable, isHeaderRow, countTitleRows, detectDelimiter, toCsv, escapeCsvCell, stripBom, MAX_QUOTED_LINE_BREAKS } from '../src/lib/csv.js'

test('parses a simple comma file', () => {
  const { rows, delimiter } = parseCsv('a,b,c\n1,2,3\n')
  assert.equal(delimiter, ',')
  assert.deepEqual(rows, [['a', 'b', 'c'], ['1', '2', '3']])
})

test('strips a UTF-8 byte order mark', () => {
  assert.equal(stripBom('﻿Review'), 'Review')
  const table = parseCsvTable('﻿Review,Rating\nNice,5')
  assert.deepEqual(table.headers, ['Review', 'Rating'])
})

test('quoted fields keep commas, doubled quotes and newlines', () => {
  const text = 'id,review\n1,"Fast, easy, awesome"\n2,"She said ""wow"" twice"\n3,"line one\nline two\r\nline three"\n'
  const { rows } = parseCsv(text)
  assert.equal(rows.length, 4)
  assert.equal(rows[1][1], 'Fast, easy, awesome')
  assert.equal(rows[2][1], 'She said "wow" twice')
  assert.equal(rows[3][1], 'line one\nline two\r\nline three')
})

test('handles CRLF, lone CR and a missing final newline', () => {
  assert.deepEqual(parseCsv('a,b\r\n1,2\r\n3,4').rows, [['a', 'b'], ['1', '2'], ['3', '4']])
  assert.deepEqual(parseCsv('a,b\r1,2\r3,4\r').rows, [['a', 'b'], ['1', '2'], ['3', '4']])
})

test('drops rows that are completely blank', () => {
  const { rows } = parseCsv('a,b\n\n1,2\n,\n   \n3,4\n\n\n')
  assert.deepEqual(rows, [['a', 'b'], ['1', '2'], ['3', '4']])
})

test('keeps empty cells in the middle and at the end of a row', () => {
  assert.deepEqual(parseCsv('a,b,c\n1,,3\n4,5,\n').rows, [['a', 'b', 'c'], ['1', '', '3'], ['4', '5', '']])
})

test('detects semicolon, tab and pipe delimiters', () => {
  assert.equal(detectDelimiter('a;b;c\n1;2;3\n'), ';')
  assert.equal(detectDelimiter('a\tb\tc\n1\t2\t3\n'), '\t')
  assert.equal(detectDelimiter('a|b|c\n1|2|3\n'), '|')
  assert.deepEqual(parseCsv('id;text\n1;"semi; inside"\n').rows[1], ['1', 'semi; inside'])
  assert.deepEqual(parseCsv('id\ttext\n1\tGreat, really great\n').rows[1], ['1', 'Great, really great'])
})

test('prefers the delimiter that is consistent across lines when text contains commas', () => {
  const text = 'id;review;stars\n1;Soft, even, lovely light;5\n2;Pricey, but good, I guess, maybe;3\n'
  assert.equal(detectDelimiter(text), ';')
  assert.equal(parseCsv(text).rows[2][1], 'Pricey, but good, I guess, maybe')
})

test('ignores delimiters inside quotes when detecting', () => {
  const text = 'id\treview\n1\t"a,b,c,d,e,f"\n2\t"g,h,i,j,k,l"\n'
  assert.equal(detectDelimiter(text), '\t')
})

test('a single column of sentences is not split on its commas', () => {
  const text = 'Review\nGreat light, quick to swap, love it\nToo pricey\nSoft, even, flattering, and tough\n'
  const table = parseCsvTable(text)
  assert.deepEqual(table.headers, ['Review'])
  assert.equal(table.rows.length, 3)
  assert.equal(table.rows[0][0], 'Great light, quick to swap, love it')
})

test('explicit delimiter overrides detection', () => {
  assert.deepEqual(parseCsv('a;b,c\n', { delimiter: ',' }).rows, [['a;b', 'c']])
})

test('stray quotes inside unquoted fields are kept as typed', () => {
  const { rows } = parseCsv('id,review\n1,5" softbox is "fine"\n')
  assert.equal(rows[1][1], '5" softbox is "fine"')
})

test('an unterminated quote does not lose the rest of the file', () => {
  // QA-05: the open quote ends at its own line, so the next record survives as a record.
  const { rows, unterminatedQuotes } = parseCsv('id,review\n1,"never closed\n2,still here')
  assert.equal(rows.length, 3)
  assert.deepEqual(rows[1], ['1', 'never closed'])
  assert.deepEqual(rows[2], ['2', 'still here'])
  assert.equal(unterminatedQuotes, 1)
})

test('unquoted cells are trimmed, quoted cells keep their spaces', () => {
  const { rows } = parseCsv('a,b\n  padded  ,"  kept  "\n')
  assert.deepEqual(rows[1], ['padded', '  kept  '])
})

test('empty input gives no rows', () => {
  assert.deepEqual(parseCsv('').rows, [])
  assert.deepEqual(parseCsv('﻿').rows, [])
  assert.deepEqual(parseCsv('\n\n\n').rows, [])
})

test('rowsToTable pads ragged rows and repairs blank or repeated headers', () => {
  const table = rowsToTable([['Review', '', 'Review'], ['a'], ['b', 'c', 'd', 'e']])
  assert.deepEqual(table.headers, ['Review', 'Column 2', 'Review (2)', 'Column 4'])
  assert.deepEqual(table.rows, [['a', '', '', ''], ['b', 'c', 'd', 'e']])
})

test('rowsToTable treats a first row of sentences as data, not a header', () => {
  const sentence = 'I bought this for a wedding and it was honestly the best thing I have added to my bag this year.'
  const table = rowsToTable([[sentence, '5'], ['Another long enough review that reads like a sentence would.', '4']])
  assert.equal(table.hadHeader, false)
  assert.deepEqual(table.headers, ['Column 1', 'Column 2'])
  assert.equal(table.rows.length, 2)
})

test('escapeCsvCell quotes only when needed', () => {
  assert.equal(escapeCsvCell('plain'), 'plain')
  assert.equal(escapeCsvCell('a,b'), '"a,b"')
  assert.equal(escapeCsvCell('say "hi"'), '"say ""hi"""')
  assert.equal(escapeCsvCell('two\nlines'), '"two\nlines"')
  assert.equal(escapeCsvCell(' padded '), '" padded "')
  assert.equal(escapeCsvCell(null), '')
  assert.equal(escapeCsvCell(undefined), '')
  assert.equal(escapeCsvCell(8), '8')
  assert.equal(escapeCsvCell(true), 'yes')
})

test('formula injection guard prefixes = + - @ with a single quote', () => {
  assert.equal(escapeCsvCell('=SUM(A1:A9)'), "'=SUM(A1:A9)")
  assert.equal(escapeCsvCell('+1 for this'), "'+1 for this")
  assert.equal(escapeCsvCell('-2 stars'), "'-2 stars")
  assert.equal(escapeCsvCell('@mention'), "'@mention")
  assert.equal(escapeCsvCell('  =HYPERLINK("http://x")'), '"\'  =HYPERLINK(""http://x"")"')
  assert.equal(escapeCsvCell('=1+1,2'), '"\'=1+1,2"')
  // Real numbers are not formulas and stay numeric.
  assert.equal(escapeCsvCell(-5), '-5')
  // Ordinary text is untouched.
  assert.equal(escapeCsvCell('a = b'), 'a = b')
  assert.equal(escapeCsvCell('=SUM(A1)', { guardFormulas: false }), '=SUM(A1)')
})

test('toCsv and parseCsv round trip awkward values', () => {
  const rows = [
    ['hook', 'note'],
    ['He said "snap", then left', 'multi\nline'],
    ['semi;colon', 'tab\there'],
    ['emoji \u{1F525}', ''],
    ['  spaces  ', 'trailing comma,'],
  ]
  const text = toCsv(rows)
  assert.ok(text.includes('\r\n'))
  assert.deepEqual(parseCsv(text, { delimiter: ',' }).rows, rows)
})

test('parses 20,000 rows quickly', () => {
  const lines = ['id,product,rating,review']
  for (let i = 0; i < 20000; i++) lines.push(`${i},MagSphere,${(i % 5) + 1},"Row ${i}: soft light, quick swap, and a ""wow"" from the client"`)
  const started = Date.now()
  const { rows } = parseCsv(lines.join('\n'))
  assert.equal(rows.length, 20001)
  assert.equal(rows[20000][3], 'Row 19999: soft light, quick swap, and a "wow" from the client')
  assert.ok(Date.now() - started < 3000, 'parse should take well under three seconds')
})

/* ───────────── fix round: QA-02, QA-05, QA-06, QA-08 ───────────── */

test('QA-02 isHeaderRow judges the first row against the rows below it', () => {
  const below = [
    ['3/1/2025 10:02:11', '5', 'I used to dread dark receptions with no ceiling to bounce off. Now I snap the sphere on.'],
    ['3/2/2025 09:15:40', '4', 'Swapping modifiers takes about two seconds, which saved my first dance coverage.'],
    ['3/3/2025 18:44:02', '5', 'My old softbox took ten minutes and a lot of swearing, this takes one.'],
  ]
  const question = ['Timestamp', 'How many stars would you give it?', 'What did you love about your MagMod gear, and what is the one thing you would change if you could?']
  const statement = ['Timestamp', 'Stars', 'Tell us about your experience with the MagMod gear you bought and how it changed the way you light a room']
  assert.equal(isHeaderRow(question, below), true, 'a survey question is a header however long it is')
  assert.equal(isHeaderRow(statement, below), true, 'labels above dates and numbers make it a header')
  assert.equal(isHeaderRow(below[0], below.slice(1)), false, 'a date above dates and a number above numbers is data')
  assert.equal(isHeaderRow(['My old softbox took ten minutes and a lot of swearing, this takes one.'], [['I used to dread dark receptions with no ceiling to bounce off.']]), false)
  assert.equal(isHeaderRow(['Comments'], [['I used to dread dark receptions with no ceiling to bounce off.'], ['Fast and soft.']]), true)
  assert.equal(isHeaderRow(['Review', 'Rating'], []), true, 'a row of labels with nothing under it is still a header')
})

test('QA-02 rowsToTable: a long header is kept, a first review is not eaten', () => {
  const long = 'Please tell us in your own words what you think of the product and what we could do better next time'
  const withHeader = rowsToTable([['id', long], ['1', 'I used to dread dark receptions with no ceiling to bounce off.'], ['2', 'My old softbox took ten minutes and a lot of swearing.']])
  assert.equal(withHeader.hadHeader, true)
  assert.equal(withHeader.headers[1], long)
  assert.equal(withHeader.rows.length, 2)
  const noHeader = rowsToTable([['1', 'I used to dread dark receptions with no ceiling to bounce off.'], ['2', 'My old softbox took ten minutes and a lot of swearing.'], ['3', 'The magnets hold on in wind that used to destroy my umbrellas.']])
  assert.equal(noHeader.hadHeader, false)
  assert.deepEqual(noHeader.headers, ['Column 1', 'Column 2'])
  assert.equal(noHeader.rows.length, 3)
})

test('QA-08 countTitleRows sets aside a title and a date line above the table', () => {
  const rows = [['Review export', '', ''], ['Run on 3 March', '', ''], ['Date', 'Stars', 'Review'], ['2025-03-01', '5', 'Soft light every time.'], ['2025-03-02', '4', 'Fast to swap.']]
  assert.equal(countTitleRows(rows), 2)
  assert.equal(countTitleRows(rows.slice(2)), 0)
  assert.equal(countTitleRows([['Only one column'], ['of plain text'], ['in this file']]), 0, 'a single column file has no title rows')
  const table = rowsToTable(rows)
  assert.deepEqual(table.headers, ['Date', 'Stars', 'Review'])
  assert.deepEqual(table.titleRows, ['Review export', 'Run on 3 March'])
  assert.equal(table.rows.length, 2)
})

test('QA-05 an unterminated quote is closed at the end of its line and counted', () => {
  const text = 'id,review\n1,"I love it\n2,Second review here\n3,"Properly, quoted"\n4,Last one'
  const parsed = parseCsv(text)
  assert.equal(parsed.unterminatedQuotes, 1)
  assert.deepEqual(parsed.rows, [['id', 'review'], ['1', 'I love it'], ['2', 'Second review here'], ['3', 'Properly, quoted'], ['4', 'Last one']])
  // A real multi line cell is still one cell.
  const fine = parseCsv('id,review\n1,"Line one\nLine two"\n2,Next')
  assert.equal(fine.unterminatedQuotes, 0)
  assert.equal(fine.rows[1][1], 'Line one\nLine two')
})

test('QA-05 a quoted cell that swallows too many lines is treated as unterminated', () => {
  const lines = ['id,review', '1,"Opened and never closed']
  for (let i = 2; i < MAX_QUOTED_LINE_BREAKS + 40; i++) lines.push(`${i},Review number ${i} is fine`)
  const parsed = parseCsv(lines.join('\n'))
  assert.equal(parsed.unterminatedQuotes, 1)
  assert.equal(parsed.rows.length, lines.length)
  assert.deepEqual(parsed.rows[1], ['1', 'Opened and never closed'])
  assert.deepEqual(parsed.rows[parsed.rows.length - 1], [String(MAX_QUOTED_LINE_BREAKS + 39), `Review number ${MAX_QUOTED_LINE_BREAKS + 39} is fine`])
})

test('QA-06 parseCsvAsync gives the same rows as parseCsv and pauses between slices', async () => {
  const lines = ['id,review,rating']
  for (let i = 0; i < 4000; i++) lines.push(`${i},"Review ${i}, with a comma and a ""quote""${i % 7 === 0 ? '\nand a second line' : ''}",${(i % 5) + 1}`)
  const text = lines.join('\r\n')
  let pauses = 0
  const sliced = await parseCsvAsync(text, { sliceChars: 5000, pause: async () => { pauses += 1 } })
  const whole = parseCsv(text)
  assert.deepEqual(sliced.rows, whole.rows)
  assert.equal(sliced.delimiter, whole.delimiter)
  assert.equal(sliced.unterminatedQuotes, 0)
  assert.ok(pauses >= 10, `paused ${pauses} times`)
})
