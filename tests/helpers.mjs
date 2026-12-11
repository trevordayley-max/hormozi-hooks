import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { normalizeTaxonomy } from '../src/lib/taxonomy.js'

export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
export const read = (relative) => fs.readFileSync(path.join(root, relative), 'utf8')
export const readBytes = (relative) => new Uint8Array(fs.readFileSync(path.join(root, relative)))
export const readJson = (relative) => JSON.parse(read(relative))

/** The real data files, exactly as the app loads them. */
export const realTaxonomy = () => normalizeTaxonomy(readJson('src/data/taxonomy.json'))
export const realHooks = () => readJson('src/data/hooks.json')

/** A small fixed taxonomy so tests do not depend on the contents of src/data. */
export const fixtureTaxonomy = () =>
  normalizeTaxonomy({
    personas: [
      { id: 'p-wedding', label: 'Wedding' },
      { id: 'p-newborn', label: 'Newborn' },
      { id: 'p-sports', label: 'Sports' },
    ],
    angles: [
      { id: 'a-speed', label: 'Speed on Set' },
      { id: 'a-durability', label: 'Durability' },
      { id: 'a-value', label: 'Value vs Cost' },
    ],
    formats: [
      { id: 'f-question', label: 'Question' },
      { id: 'f-claim', label: 'Bold Claim' },
      { id: 'f-testimonial', label: 'Testimonial' },
      { id: 'f-pain', label: 'Pain Call Out' },
    ],
    tones: [
      { id: 't-bold', label: 'Bold' },
      { id: 't-witty', label: 'Witty' },
      { id: 't-empathetic', label: 'Empathetic' },
    ],
    painPoints: [
      { id: 'pp-setup', label: 'Setup eats the shoot', description: 'Slow setup.' },
      { id: 'pp-harsh', label: 'Flash looks harsh and flat', description: 'Harsh light.' },
      { id: 'pp-price', label: 'Price doubt', description: 'Is it worth the cost.' },
    ],
  })

let n = 0
export function hook(text, overrides = {}) {
  n += 1
  return {
    id: `t${String(n).padStart(4, '0')}`,
    text,
    personas: ['p-wedding'],
    angle: 'a-speed',
    painPoint: 'pp-setup',
    format: 'f-question',
    tone: 't-bold',
    product: '',
    needsProof: false,
    score: 7,
    ...overrides,
  }
}

/** 24 distinct hooks spread across the fixture taxonomy. */
export function fixtureHooks() {
  const subjects = ['softbox', 'gel', 'grid', 'dome', 'umbrella', 'bracket', 'strap', 'stand']
  const openers = ['Why does your', 'Nobody warned you about the', 'Retire the']
  const personas = ['p-wedding', 'p-newborn', 'p-sports']
  const angles = ['a-speed', 'a-durability', 'a-value']
  const formats = ['f-question', 'f-claim', 'f-testimonial', 'f-pain']
  const tones = ['t-bold', 't-witty', 't-empathetic']
  const pains = ['pp-setup', 'pp-harsh', 'pp-price']
  const out = []
  let i = 0
  for (const opener of openers) {
    for (const subject of subjects) {
      out.push(
        hook(`${opener} ${subject} number ${i} keep ${['failing', 'slipping', 'stalling', 'sagging'][i % 4]} mid ${['dance', 'toast', 'game'][i % 3]}`, {
          personas: [personas[i % 3]],
          angle: angles[i % 3],
          painPoint: pains[(i + 1) % 3],
          format: formats[i % 4],
          tone: tones[Math.floor(i / 2) % 3],
          score: 5 + (i % 5),
        }),
      )
      i += 1
    }
  }
  return out
}
