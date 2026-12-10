// The research digest that goes into every Claude prompt. Keep it short and factual.
// Source: research/customers.md and research/taxonomy.md (sections 6 and 7). Product facts there are
// search sourced, so anything specific still gets checked against the live product page before an ad runs.
// Nothing else in the app depends on the wording here.

export const BRAND_NAME = 'MagMod'

export const BRAND_CONTEXT = `
MagMod makes a magnetic flash modifier system for photographers. A stretchy grip with magnets goes
on the flash once, and after that every modifier snaps on, stacks and swaps in about a second, with
no straps, velcro or brackets. The pieces are squashable silicone that springs back after being
stuffed in a camera bag. The same snap on idea extends to softboxes, strobes and light stands.
Brand lines: "Fast. Easy. Awesome." and "Modular. Magnetic. Awesome."

Who buys it: working photographers who use flash under time pressure (weddings, events, portraits,
newborn, sports, real estate, commercial) and newer or natural light shooters who find flash
intimidating.

What to lead with, strongest first:
1. The situation where the usual trick fails: black ceiling, tent, forty foot ballroom, dark wood
   room, windy field. "Bounce is great until the ceiling is black" is the strongest single idea.
2. Speed: one snap, one second, one hand. Setup short enough that the shot actually happens.
3. The system, not the dome: stacking, control and the range of looks. Never describe it only as a
   diffuser.
4. Control and color: grids for spill, gels that match the room.
5. Toughness and packability: squash it, stuff it, it springs back.
6. Their words: deer in headlights, raccoon eyes, black hole background, sail in the wind, drawer
   of junk, snap, stack, lives on my flash.

Price is the top complaint, so never pretend it is cheap. When price comes up, say it first in
their words, concede it costs more than a diffuser cap, then make the case on speed, toughness and
years of paid use.

Natural light shooters: invite, never shame. The enemy is one bad first attempt, not the
photographer and not natural light. Flash is a choice that adds options.

Competitors: compare on facts only, give them their strength first, no cheap shots, no nicknames,
and never claim better light quality than a named competitor.

How the brand sounds: confident, plain spoken, a little playful, photographer to photographer.
Short punchy sentences. Say photographers or shooters, never content creators.
`.trim()

/**
 * Product names the app can recognise in reviews and offer to Claude. Names and plain descriptions
 * only, no specs. MagGel is the first generation gel holder: it stays here so older reviews are
 * recognised, and the note steers new hooks to Pro Gels.
 */
export const PRODUCTS = [
  { name: 'MagGrip', note: 'stretchy magnetic band that wraps the flash head, the base for everything' },
  { name: 'MagSphere', note: 'silicone dome that throws soft light in all directions' },
  { name: 'MagBounce', note: 'big white scoop that makes the light source larger when there is nothing to bounce off' },
  { name: 'MagGrid', note: 'stackable honeycomb grid that keeps light off the background and the guests' },
  { name: 'MagSnoot', note: 'collapsible snoot for a tight circle of light' },
  { name: 'Pro Gels', note: 'rigid magnetic gels that stack with no holder, for matching room light or adding color' },
  { name: 'MagGel', note: 'first generation gel holder, superseded by Pro Gels (prefer Pro Gels in new hooks)' },
  { name: 'MagBeam', note: 'collapsible fresnel lens that throws flash a long way' },
  { name: 'MagBox', note: 'softbox that mounts magnetically and goes up fast for off camera flash' },
  { name: 'MagRing', note: 'mount that holds the flash and the MagBox' },
  { name: 'MagShoe', note: 'cold shoe bracket for a light stand' },
  { name: 'MagStand', note: 'light stand built for fast setup' },
  { name: 'Starter Kit', note: 'MagGrip, MagGrid and MagSphere together, the usual way in' },
  { name: 'Professional Kit', note: 'the Starter Kit pieces plus MagBounce and correction gels' },
]

export const PRODUCT_NAMES = PRODUCTS.map((p) => p.name)

/** Claims the research says MagMod cannot support. Sent to Claude as hard limits. */
export const NEVER_CLAIM = [
  'A lifetime warranty. It is a 1 year limited warranty and a 30 day satisfaction guarantee.',
  'Indestructible, bulletproof as a literal promise, or that it never falls off.',
  'That it fits every flash or fits everything. Say "most speedlights".',
  'Anything about newborn safety, baby eyes or not waking the baby. No medical or safety claim in either direction.',
  'That it is affordable or cheap.',
  'No light loss.',
  'Better light quality than a named competitor.',
  'That pieces cannot be lost.',
  'Any spec you were not given here: beam angles, stops of gain, size multipliers, weights, percentages, prices, ratings or review counts.',
  'Compatibility with a specific flash model.',
]

/** The writing rules. Shared by generation and by "Sharpen with Claude". */
export const HOOK_RULES = [
  'Write hooks and headlines only: the first line that stops the scroll. No body copy, no offers, no calls to action, no hashtags, no emoji.',
  'Aim for under 12 words. Go longer only when the idea truly needs it, and never past 20 words.',
  'Be specific to photographers and to flash. If a line could sell any product, rewrite it.',
  'No mush words: revolutionary, innovative, best in class, unparalleled, game changing, unleash, elevate, unlock, seamless, next level.',
  'Never invent statistics, numbers, awards, or named customers, and never write a fake testimonial attributed to a person.',
  'Set needsProof to true on any hook that contains a number or a customer style claim: testimonial voice, "pros say", "owners report", ratings, years of use.',
  'Name a product only when it is the natural answer to the situation in the hook.',
  'Do not use em dashes or en dashes. Use a period, a comma or a colon instead.',
  'Every hook must be different in idea, not just in wording. Vary the sentence shapes.',
]
