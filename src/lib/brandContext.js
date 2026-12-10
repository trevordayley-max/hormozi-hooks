// The research digest that goes into every Claude prompt. Keep it short and factual.
// The orchestrator may refine BRAND_CONTEXT later; nothing else in the app depends on its wording.

export const BRAND_NAME = 'MagMod'

export const BRAND_CONTEXT = `
MagMod makes a magnetic flash modifier system for photographers. Modifiers snap onto a speedlight
or strobe with magnets, so changing or stacking light shapers takes a second instead of a fight
with straps, velcro and brackets. The parts are moulded silicone rubber, so they survive being
crushed in a camera bag. The brand line is "Fast. Easy. Awesome."

Who buys it: working photographers who use flash under time pressure (weddings, events, portraits,
newborn, sports, real estate, commercial) and newer shooters who find flash intimidating.

What they care about, in their words: not missing the moment, getting set up fast, flash that does
not look like flash, gear that works the same way every time, a small bag, looking calm and
professional in front of clients, and not wasting money on gear that breaks or gets left at home.

How the brand sounds: confident, plain spoken, a little playful, photographer to photographer.
Short punchy sentences. No jargon walls, no hype words, no corporate tone.
`.trim()

/** Product names the app can recognise in reviews and offer to Claude. Names only, no claims. */
export const PRODUCTS = [
  { name: 'MagGrip', note: 'silicone band that adds the magnetic mount to a speedlight' },
  { name: 'MagSphere', note: 'omnidirectional diffuser for soft, even light' },
  { name: 'MagBounce', note: 'bounce diffuser that enlarges the light source' },
  { name: 'MagGrid', note: 'grid that narrows and controls the beam' },
  { name: 'MagSnoot', note: 'collapsible snoot for a tight spot of light' },
  { name: 'MagGel', note: 'rigid color gels and holder for correction and creative color' },
  { name: 'MagBeam', note: 'fresnel lens that extends flash reach' },
  { name: 'MagBox', note: 'fast setup softbox for off camera flash' },
  { name: 'MagShoe', note: 'cold shoe mount for light stands' },
  { name: 'MagRing', note: 'bracket that mounts one or two flashes into a softbox' },
]

export const PRODUCT_NAMES = PRODUCTS.map((p) => p.name)

/** The writing rules. Shared by generation and by "Sharpen with Claude". */
export const HOOK_RULES = [
  'Write hooks and headlines only: the first line that stops the scroll. No body copy, no offers, no calls to action, no hashtags, no emoji.',
  'Aim for under 12 words. Go longer only when the idea truly needs it, and never past 20 words.',
  'Be specific to photographers and to flash. If a line could sell any product, rewrite it.',
  'No generic fluff: avoid words like revolutionary, game changing, unleash, elevate, next level, take it to the next level.',
  'Never invent statistics, numbers, awards, or named customers, and never write a fake testimonial attributed to a person.',
  'If a hook contains a number or a customer style claim that would need a real source, set needsProof to true.',
  'Do not use em dashes or en dashes. Use a period, a comma or a colon instead.',
  'Every hook must be different in idea, not just in wording. Vary the sentence shapes.',
]
