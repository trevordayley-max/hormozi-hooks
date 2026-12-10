// An XLSX file is a zip archive, and every file inside a zip carries the time it was added. That
// makes two builds of the same workbook differ byte for byte. pinZipDates sets every one of those
// times to one fixed moment so the same input always gives the same file.

const LOCAL_HEADER = 0x04034b50
const CENTRAL_HEADER = 0x02014b50
const END_OF_DIRECTORY = 0x06054b50

// 1 January 2026, 00:00:00 in the zip (MS-DOS) format: date = (year - 1980) << 9 | month << 5 | day.
export const PINNED_DOS_DATE = ((2026 - 1980) << 9) | (1 << 5) | 1
export const PINNED_DOS_TIME = 0

/** Returns a copy of the archive with every file time set to the pinned moment. Throws on a file that is not a zip. */
export function pinZipDates(bytes, { date = PINNED_DOS_DATE, time = PINNED_DOS_TIME } = {}) {
  const out = Uint8Array.from(bytes)
  const view = new DataView(out.buffer)
  // The end of central directory record sits at the end, before an optional comment.
  let end = -1
  for (let i = out.length - 22; i >= Math.max(0, out.length - 22 - 0xffff); i--) {
    if (view.getUint32(i, true) === END_OF_DIRECTORY) {
      end = i
      break
    }
  }
  if (end < 0) throw new Error('Not a zip archive: no end of central directory record.')
  const entries = view.getUint16(end + 10, true)
  let at = view.getUint32(end + 16, true)
  for (let n = 0; n < entries; n++) {
    if (at + 46 > out.length || view.getUint32(at, true) !== CENTRAL_HEADER) throw new Error('Not a zip archive: broken central directory.')
    view.setUint16(at + 12, time, true)
    view.setUint16(at + 14, date, true)
    const local = view.getUint32(at + 42, true)
    if (local + 30 > out.length || view.getUint32(local, true) !== LOCAL_HEADER) throw new Error('Not a zip archive: broken file header.')
    view.setUint16(local + 10, time, true)
    view.setUint16(local + 12, date, true)
    at += 46 + view.getUint16(at + 28, true) + view.getUint16(at + 30, true) + view.getUint16(at + 32, true)
  }
  return out
}
