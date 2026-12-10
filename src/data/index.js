// The one place the app loads its data files. Both files are owned by the content team and
// change often, so everything here is defensive: odd entries are skipped, never fatal.

import rawTaxonomy from './taxonomy.json'
import rawHooks from './hooks.json'
import { normalizeTaxonomy, indexTaxonomy } from '../lib/taxonomy.js'
import { dedupeHooks } from '../lib/dedupe.js'

export const taxonomy = normalizeTaxonomy(rawTaxonomy)
export const taxonomyIndex = indexTaxonomy(taxonomy)

function cleanHooks(list) {
  const out = []
  const source = Array.isArray(list) ? list : Array.isArray(list?.hooks) ? list.hooks : []
  source.forEach((raw, i) => {
    if (!raw || typeof raw.text !== 'string' || !raw.text.trim()) return
    out.push({
      id: typeof raw.id === 'string' && raw.id ? raw.id : `seed-${i + 1}`,
      text: raw.text.trim(),
      personas: Array.isArray(raw.personas) ? raw.personas.filter((p) => typeof p === 'string') : [],
      angle: typeof raw.angle === 'string' ? raw.angle : '',
      painPoint: typeof raw.painPoint === 'string' ? raw.painPoint : '',
      format: typeof raw.format === 'string' ? raw.format : '',
      tone: typeof raw.tone === 'string' ? raw.tone : '',
      product: typeof raw.product === 'string' ? raw.product : '',
      needsProof: raw.needsProof === true,
      score: typeof raw.score === 'number' && Number.isFinite(raw.score) ? raw.score : null,
      source: 'library',
    })
  })
  return out
}

const deduped = dedupeHooks(cleanHooks(rawHooks))

/** The seed library, with exact and near duplicate lines removed once at load. */
export const library = deduped.hooks
export const libraryDuplicatesRemoved = deduped.removed.length
