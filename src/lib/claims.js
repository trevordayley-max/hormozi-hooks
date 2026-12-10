// Claims MagMod cannot support, from research/taxonomy.md section 6 ("Never claim").
// One shared guard for every place a line can become a headline: review quotes, offline theme
// lines and AI output. Pure functions, no imports, safe under Node and the browser.
//
// The patterns look for the claim being asserted. A denial ("it is not cheap", "there is some light
// loss") is not a claim, so a few patterns check for a negation first.

const NOT = "(?:not|never|isn't|isnt|wasn't|wasnt|aren't|arent|hardly|far from)"
const CANNOT = "(?:never|won't|wont|will not|can't|cant|cannot|could not|couldn't|does not|doesn't|doesnt|do not|don't|dont|did not|didn't|didnt|has not|hasn't|have not|haven't|impossible to)"
const COMPETITORS = '(?:godox|rogue|profoto|westcott|gary fong|fong|lightsphere|light sphere|flashbender|flash bender|ak-?r1|clic|neewer|rapid ?box)'

/**
 * Each rule: id, the plain words shown to the user, and the patterns that mean the claim is being
 * made. `unless` cancels a match when the same text denies the claim.
 */
export const NEVER_CLAIM_RULES = [
  {
    id: 'fits-everything',
    label: 'fits every flash',
    patterns: [
      /\bfits?\s+(?:on\s+|onto\s+|over\s+)?(?:every|any|all|each)\b/i,
      /\bfits?\s+(?:on\s+)?(?:everything|anything)\b/i,
      /\b(?:works?|compatible|pairs?)\s+(?:with|on)\s+(?:every|any|all|each)\s+(?:\w+\s+){0,2}?(?:flash(?:es)?|speedlights?|speedlites?|strobes?|brands?|models?)\b/i,
      /\b(?:works?|compatible)\s+(?:with|on)\s+(?:everything|anything)\b/i,
      /\buniversal(?:ly)?\s+(?:fit|fitting|compatible|mount)\b/i,
      /\bone size fits all\b/i,
      /\b(?:every|any|all)\s+(?:flash(?:es)?|speedlights?|speedlites?)\s+(?:fits?|works?)\b/i,
    ],
  },
  {
    id: 'indestructible',
    label: 'indestructible or unbreakable',
    patterns: [
      /\b(?:indestructible|unbreakable|bullet\s?proof|bomb\s?proof|unkillable)\b/i,
      new RegExp(`\\b${CANNOT}\\s+(?:ever\\s+)?(?:be\\s+)?(?:break|breaks|broken|destroy|destroyed|tear|tears|torn|crack|cracks|wear out|wears out)\\b`, 'i'),
      /\bimpossible to (?:break|destroy|damage|kill)\b/i,
      /\blasts?\s+forever\b/i,
    ],
  },
  {
    id: 'lifetime-warranty',
    label: 'lifetime warranty',
    patterns: [
      /\blife\s?time\s+(?:warranty|guarantee|replacement|coverage)\b/i,
      /\b(?:warranty|guarantee|guaranteed|covered)\s+for\s+life\b/i,
      /\b(?:lasts?|will last|built to last)\s+a\s+lifetime\b/i,
      /\bforever\s+(?:warranty|guarantee)\b/i,
    ],
  },
  {
    id: 'never-falls-off',
    label: 'never falls off',
    patterns: [
      new RegExp(`\\b${CANNOT}\\s+(?:ever\\s+|once\\s+)?(?:fall|falls|fell|fallen|come|comes|came|pop|pops|popped|slip|slips|slipped|slide|slides|get knocked|be knocked)\\s+off\\b`, 'i'),
      /\b(?:impossible to|no way to)\s+knock\s+(?:it\s+)?off\b/i,
    ],
  },
  {
    id: 'newborn-safety',
    label: 'safe for newborns',
    patterns: [
      /\b(?:safe|safer|safest|safely|safety|harmless|gentle|gentler)\b[^.!?]{0,50}\b(?:newborns?|bab(?:y|ies)|infants?)\b/i,
      /\b(?:newborns?|bab(?:y|ies)|infants?)\b[^.!?]{0,50}\b(?:safe|safer|safest|safely|harmless|eyes?|eyesight)\b/i,
      new RegExp(`\\b${CANNOT}\\s+(?:ever\\s+)?(?:wake|wakes|woke|startle|startles|startled|hurt|hurts|harm|harms|damage)\\b[^.!?]{0,30}\\b(?:newborns?|bab(?:y|ies)|infants?|eyes?|him|her|them)\\b`, 'i'),
      /\b(?:slept|sleeps?|sleeping)\s+(?:right\s+)?through\s+(?:the|every|each|my)\s+(?:flash|pop|shot)/i,
    ],
  },
  {
    id: 'cheap',
    label: 'affordable or cheap',
    patterns: [
      /\b(?:affordable|inexpensive|budget friendly|low cost|low priced|dirt cheap)\b/i,
      /\b(?:is|are|was|were|it's|its|so|really|pretty|very|surprisingly|super)\s+cheap\b/i,
      /\b(?:a|such a|total|absolute)\s+(?:bargain|steal)\b/i,
    ],
    unless: [new RegExp(`\\b${NOT}\\s+(?:exactly\\s+|that\\s+|very\\s+|really\\s+|so\\s+)?(?:affordable|inexpensive|cheap|budget friendly|a bargain|a steal)\\b`, 'i')],
  },
  {
    id: 'no-light-loss',
    label: 'no light loss',
    patterns: [
      /\b(?:no|zero|without(?:\s+any)?|never\s+any|hardly\s+any|barely\s+any)\s+(?:real\s+|noticeable\s+)?(?:light|power)\s+loss\b/i,
      new RegExp(`\\b${CANNOT}\\s+(?:lose|loses|lost|eat|eats|cost|costs|rob|robs)\\s+(?:you\\s+|me\\s+)?(?:any|a single|one)\\s+(?:light|power|stops?|output)\\b`, 'i'),
      /\blos(?:e|es|ing)\s+(?:no|zero)\s+(?:light|power|stops?)\b/i,
    ],
  },
  {
    id: 'beats-competitor',
    label: 'better than a named competitor',
    patterns: [
      new RegExp(`\\b(?:better|softer|nicer|cleaner|prettier|superior|beats?|blows away|destroys|crushes|outperforms?)\\b[^.!?]{0,40}\\b${COMPETITORS}\\b`, 'i'),
      new RegExp(`\\b${COMPETITORS}\\b[^.!?]{0,40}\\b(?:is|are|was|were|looks?)\\s+(?:worse|harsher|uglier|inferior|garbage|junk|trash)\\b`, 'i'),
    ],
  },
  {
    id: 'cannot-be-lost',
    label: 'pieces cannot be lost',
    patterns: [
      new RegExp(`\\b${CANNOT}\\s+(?:ever\\s+)?(?:be\\s+)?(?:lose|loses|lost|misplace|misplaced)\\b`, 'i'),
      /\bimpossible to (?:lose|misplace)\b/i,
    ],
  },
  {
    id: 'ad200-pro-ii',
    label: 'Godox AD200 Pro II compatibility',
    patterns: [/\bAD\s?-?200\s?Pro\s?(?:II|2|ii)\b/i],
  },
]

function tidy(text) {
  // Curly apostrophes and odd spacing would otherwise dodge the patterns.
  return String(text ?? '')
    .replace(/[‘’‚′`]/g, "'")
    .replace(/\s+/g, ' ')
}

/** Every never claim rule the text trips, as [{ id, label }]. An empty list means the text is clean. */
export function findNeverClaims(text) {
  const s = tidy(text)
  if (!s.trim()) return []
  const found = []
  for (const rule of NEVER_CLAIM_RULES) {
    if (rule.unless && rule.unless.some((p) => p.test(s))) continue
    if (rule.patterns.some((p) => p.test(s))) found.push({ id: rule.id, label: rule.label })
  }
  return found
}

/** True when the text asserts a claim the brand must not make. */
export function assertsNeverClaim(text) {
  return findNeverClaims(text).length > 0
}

/** "fits every flash and lifetime warranty", for notices. */
export function describeNeverClaims(found) {
  const labels = [...new Set((found || []).map((f) => f.label))]
  if (labels.length <= 1) return labels[0] || ''
  return `${labels.slice(0, -1).join(', ')} and ${labels[labels.length - 1]}`
}
