# MagMod Hook Lab: hook taxonomy and strategy

Source: `research/customers.md` (search sourced, nothing page verified). Machine readable version: `src/data/taxonomy.json`. Slot plan for the copy team: `research/writing-plan.json`.

## 1. How the taxonomy works

Every hook is tagged on five axes.

| Axis | Count | What it answers |
|---|---|---|
| Persona | 13 | Who is reading. |
| Angle | 14 | Which reason to care we are arguing. |
| Pain point | 24 | Which specific frustration, in their words, the hook touches. |
| Format | 10 | The structural shape of the line. |
| Tone | 5 | The voice it is delivered in. |

Persona, angle and pain point decide what the hook says. Format decides how it opens. Tone decides how it sounds. A good hook is one persona in one real shooting situation, one pain, one angle. If a hook could be read by any photographer about any product, it has no persona and no pain in it yet.

The writing plan gives each persona 28 slots: every angle twice (two formats, two situations), every format at least twice, every tone at least three times. That is 364 hooks with no empty cells in the persona by angle grid.

Each pain point in the JSON lists the personas it hits hardest and the angles it pairs with best. Those lists are guidance, not a fence. The plan also uses a pain point for other personas when the situation genuinely fits (for example, every persona has a price objection).

## 2. Persona by angle heat map

H = High, M = Med, L = Low. The rating says how hard the angle lands for that persona, so it tells us where the strongest ads will come from. Every cell still gets two hooks.

Column key: Spd = Speed on Set, Set = Setup Time, Dur = Durability, Con = Consistency, Port = Portability, Miss = Missed Shots Cost Money, Crea = Creative Looks, Gel = Gels / Color, Eco = Ecosystem, Val = Value vs Cost, Soc = Social Proof, Id = Identity / Status, Fear = Fear of Flash, B/A = Before / After.

| Persona | Spd | Set | Dur | Con | Port | Miss | Crea | Gel | Eco | Val | Soc | Id | Fear | B/A |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| wedding | H | H | M | H | M | H | H | H | M | M | M | M | L | H |
| portrait | M | H | M | M | H | M | H | L | M | M | M | M | M | H |
| newborn | M | M | L | H | M | H | M | M | L | M | H | M | H | H |
| event | H | M | M | H | H | M | M | H | L | M | M | H | L | H |
| sports | H | H | H | H | M | M | H | H | M | M | L | M | L | M |
| commercial | H | M | L | H | L | M | H | H | M | M | L | H | L | H |
| real-estate | H | H | M | H | M | M | L | M | L | H | M | L | M | H |
| hobbyist | L | M | M | M | M | M | H | M | M | H | H | H | M | H |
| beginner | L | M | L | M | L | H | M | L | L | M | H | H | H | H |
| pro-switcher | M | M | H | M | M | L | M | M | H | H | H | M | L | M |
| travel | M | M | H | M | H | M | H | M | M | M | M | M | L | M |
| run-and-gun | H | H | H | M | H | H | M | M | M | L | M | M | L | M |
| educator | H | H | M | H | L | L | H | M | H | M | M | M | H | H |

Sharpest tension per persona (the one sentence the best hooks keep circling):

| Persona | Sharpest tension |
|---|---|
| wedding | The ceiling is black, there is nothing to bounce off, and the moment will not wait for a softbox. |
| portrait | They want softbox quality light, but they work alone, in wind, with a sandbag for an assistant. |
| newborn | The window light is gone by three in winter, and flash still feels scary to them and to the parents. |
| event | Forty foot black ceiling, purple uplights, six hours on camera, and the CEO cannot look bad. |
| sports | Two hundred athletes in two hours, and the light still has to look edgy, not like a yearbook. |
| commercial | The job needs surgical control of light, the client is watching, and the current tools are tape and cinefoil. |
| real-estate | Bare bounce works until the dark wood room, and there are four more houses today. |
| hobbyist | They want an obvious jump in quality, but a drawer of cheap diffusers already burned them. |
| beginner | "Natural light photographer" is a label covering one bad night with a flash. |
| pro-switcher | Every flash switch orphans a bin of modifiers, and the kit that came with the new flash cost $50. |
| travel | If it does not fit in the carry on it stays home, and so does the shot it would have made. |
| run-and-gun | Anything that takes longer than five seconds, or needs two hands, does not get used. |
| educator | Students need a visible win in ten minutes, and the teacher cannot look like a paid shill. |

## 3. Pain points

| id | Label | Emotion underneath | Hits hardest | Pairs best with |
|---|---|---|---|---|
| `harsh-flash` | Direct flash looks like a snapshot | Embarrassment: this looks amateur | hobbyist, beginner, event, wedding, portrait | before-after, creative-looks, fear-of-flash, identity-status |
| `nowhere-to-bounce` | Nothing to bounce off | Panic in front of paying clients | wedding, event, real-estate, run-and-gun, travel | consistency, missed-shots, before-after |
| `slow-setup` | Setup eats the shoot | Impatience and guilt while the client waits | portrait, wedding, commercial, educator, sports | setup-time, missed-shots, value-vs-cost |
| `missed-moment` | Missed the moment fiddling with gear | Regret about the photo they did not get | wedding, run-and-gun, event, sports | missed-shots, speed-on-set |
| `fear-of-flash` | Flash scares me | Shame and impostor feelings | beginner, newborn, hobbyist, educator | fear-of-flash, identity-status, before-after, social-proof |
| `fiddly-attachments` | Velcro, straps and gaffer tape | Irritation at feeling clumsy | wedding, run-and-gun, commercial, event, pro-switcher | speed-on-set, setup-time, ecosystem |
| `fragile-gear` | Gear that breaks mid job | Dread of failing mid job | travel, wedding, run-and-gun, sports | durability, value-vs-cost |
| `lost-pieces` | Small pieces lost in the dark | Nagging worry and minutes wasted hunting | wedding, event, run-and-gun, commercial | gels-color, ecosystem, speed-on-set |
| `bulky-kit` | Kit is too bulky to carry | Fatigue and resentment of the gear | travel, portrait, event, real-estate, run-and-gun, wedding | portability, setup-time |
| `no-assistant` | Solo with no assistant | Feeling stretched thin and alone | portrait, run-and-gun, travel, newborn, real-estate | portability, setup-time, speed-on-set |
| `color-mismatch` | Mixed light and ugly color | Frustration and hours lost in editing | event, wedding, sports, real-estate, newborn | gels-color, consistency, before-after |
| `inconsistent-results` | Different room, different results | Anxiety and lack of control | wedding, event, real-estate, sports, educator | consistency, identity-status, social-proof |
| `modifier-graveyard` | Drawer full of useless diffusers | Skepticism: I have been burned before | hobbyist, pro-switcher, beginner, educator | value-vs-cost, social-proof, ecosystem |
| `light-spill` | Light spilling everywhere | Frustration at not being in control | commercial, sports, wedding, educator, real-estate | creative-looks, before-after, consistency |
| `flash-kills-mood` | Flash kills the room's mood | Disappointment that the photo lost the feeling | wedding, event, newborn, beginner | creative-looks, gels-color, fear-of-flash, before-after |
| `turning-down-work` | Turning down indoor and winter work | Quiet shame and worry about lost income | beginner, newborn, portrait, hobbyist | missed-shots, fear-of-flash, identity-status, value-vs-cost |
| `mismatched-mounts` | Every flash needs different modifiers | Annoyance at money and gear wasted | pro-switcher, educator, commercial, sports | ecosystem, value-vs-cost, consistency, setup-time |
| `price-doubt` | A hundred bucks for rubber? | Fear of getting ripped off | hobbyist, pro-switcher, beginner, educator, real-estate, wedding, portrait | value-vs-cost, social-proof, durability |
| `fit-doubt` | Will it fit my flash? | Hesitation and distrust | pro-switcher, hobbyist, educator, wedding | ecosystem, social-proof |
| `flat-boring-light` | Flat, forgettable light | Restlessness: my work looks ordinary | sports, portrait, commercial, hobbyist, educator | creative-looks, identity-status, before-after, gels-color |
| `no-reach` | The flash doesn't reach | Feeling outgunned by the situation | sports, portrait, wedding, travel, event | creative-looks, consistency |
| `clock-pressure` | No time, too many shots | Stress and a racing mind | sports, real-estate, wedding, event, run-and-gun | speed-on-set, setup-time, missed-shots |
| `watched-while-fumbling` | Fumbling while the client watches | Self consciousness and fear of looking unprofessional | commercial, newborn, event, educator, wedding | identity-status, speed-on-set, setup-time |
| `light-runs-out` | The good light is gone | Helplessness at the mercy of the weather and the clock | newborn, portrait, beginner, hobbyist, real-estate | consistency, fear-of-flash, missed-shots, before-after |

Three of these are objections as much as pains (`price-doubt`, `fit-doubt`, `modifier-graveyard`). Hooks on them should say the doubt out loud first and answer it honestly. See section 6.

## 4. Format playbook

Example hooks below are illustrations of the shape. Any example with a customer voice or a number that is not a section 9 fact would carry needsProof true.

### question
- **Structure:** one pointed question the reader answers in their head. The honest answer is the pain.
- **When it works:** the reader already knows the answer and does not like it. Best with specific rooms and specific moments.
- **Trap:** questions with an easy "no" or "who cares" ("Want better photos?"). If it could be asked about any product, cut it.
- **Examples:** "What's your plan when the ceiling is black?" / "How many shots did you skip last Saturday because the setup took too long?"

### bold-claim
- **Structure:** one confident promise, stated flat, concrete enough to picture.
- **When it works:** speed, setup and portability angles, where the claim is something the reader can imagine testing.
- **Trap:** sliding into claims we cannot support (indestructible, fits every flash, no light loss) or into mush (revolutionary, next level).
- **Examples:** "Change your entire lighting look in one second." / "Soft light in a tent. No ceiling required."

### stat
- **Structure:** one number first, then the benefit the photographer feels.
- **When it works:** when the number is a real product fact from research section 9 and the benefit follows in the same breath.
- **Trap:** invented or rounded up numbers, and numbers with no feeling attached. A stat that is not in section 9 needs proof.
- **Examples:** "MagSphere 2 is 40 percent lighter than the original. Your flash head will notice." / "2,292 backers put $902,043 behind a softbox that sets up in seconds."

### testimonial
- **Structure:** first person, one specific situation, one specific result, plain speech.
- **When it works:** skeptical personas (hobbyist, pro-switcher, beginner) and any objection that sounds better answered by a peer than by a brand.
- **Trap:** invented names, job titles or star ratings, and voices that sound like ad copy. Always needsProof true until matched to a real review.
- **Examples:** "I haven't touched Velcro since my second wedding with these." / "I expected one more gimmick for the drawer. It's the only modifier I actually use."

### contrarian
- **Structure:** state a belief photographers repeat, then flip it.
- **When it works:** "I just bounce", "flash looks fake", "bare flash is faster", "I'm a natural light photographer".
- **Trap:** mocking the reader or their current gear. Flip the belief, respect the person.
- **Examples:** "You're not a natural light photographer. You just had one bad night with a flash." / "Bouncing off the ceiling is a great plan. Until the ceiling is black."

### pain-callout
- **Structure:** name the bad moment in their words, in fragments if needed. No solution in the first line.
- **When it works:** when the scene is specific enough that the reader says "that was me on Saturday".
- **Trap:** generic pain ("tired of bad lighting?") and piling three pains into one line.
- **Examples:** "Black ceiling. Nothing to bounce off. Grand entrance in ninety seconds." / "Everything's purple from the uplights, and you're the one fixing skin tones at midnight."

### story-opener
- **Structure:** the first line of a story, mid scene, with a detail only someone who was there would know.
- **When it works:** durability, missed shots and fear of flash, where the stakes are a single moment.
- **Trap:** slow windups ("Let me tell you about the time") and stories that resolve in the first line, leaving no reason to read on.
- **Examples:** "The wind took my umbrella into the lake." / "The planner gave me four minutes for night portraits. I used three."

### us-vs-them
- **Structure:** old way on one side, MagMod way on the other, parallel wording.
- **When it works:** Velcro versus magnets, rods versus seconds, gel sheets versus rigid gels, brand locked mounts versus one grip.
- **Trap:** trashing a named competitor or hiding where they win. Compare on facts and concede price when price is their edge.
- **Examples:** "Rods and speedrings: minutes. Magnets: seconds." / "Gel sheets and gaffer tape, or one rigid gel that snaps on. Your call."

### curiosity-gap
- **Structure:** promise a result or a trick, hold back the how.
- **When it works:** creative looks and before and after, where a visual payoff can follow the hook.
- **Trap:** clickbait with no payoff, or gaps so vague nobody cares ("You won't believe this trick").
- **Examples:** "The one modifier that never leaves my flash on a wedding day." / "Same tent, same flash, ten seconds apart. Guess what changed."

### pov
- **Structure:** "POV:" plus a present tense scene the reader is standing in.
- **When it works:** identity and speed angles, and any moment where being ready feels good.
- **Trap:** scenes about the product instead of the photographer, and POVs that are just a feature list.
- **Examples:** "POV: the DJ just turned every light purple and you're already gelled." / "POV: 200 athletes, two hours, and you never touched the rim lights twice."

## 5. Tone guide

| Tone | Sounds like | Do | Don't |
|---|---|---|---|
| bold | Short, flat, sure of itself. | Make one claim and stop. "Three lights. One system." | Don't shout, stack superlatives or claim what we cannot back up. |
| witty | A photographer joking with another photographer about shared misery. | Aim the joke at the situation: Velcro, tents, the drawer of junk. | Don't aim it at the reader, at natural light shooters or at a named competitor. |
| empathetic | A peer who has been there. | Name the fear or the frustration first, in their words, before any product. | Don't pity, lecture or turn it into therapy. No shaming. |
| urgent | The moment is happening right now. | Use real clocks from the job: ninety seconds, four more houses, dark by four. | Don't invent sale deadlines or fake scarcity. |
| expert | A seasoned shooter explaining what works. | Be specific: CTO, grid, feather, drag the shutter. | Don't use jargon as decoration, and never "illumination" or "luminaire". |

Brand voice underneath every tone: playful, confident, photographer to photographer. The reader does their best work when they are not worried about their gear.

## 6. Messaging rules from the research

**Lead with**
1. The situation where the usual trick fails: black ceiling, tent, forty foot ballroom, dark wood room, windy field. "Great until the ceiling is black" is the strongest single idea in the research.
2. Speed. One snap, one second, one hand. Setup that is short enough that the shot actually happens.
3. The system, not the dome. Critics already call the sphere a pricey diffuser cap, so lead with stacking, control and the range of looks. Do not use "diffuser" as the only description.
4. Control and color: grids for spill, gels that match the room.
5. Toughness and packability: squash it, stuff it, it springs back.
6. Their words. Use the language bank: deer in headlights, raccoon eyes, black hole background, sail in the wind, drawer of junk, snap, stack, lives on my flash.

**Never claim**
- Lifetime warranty. It is a 1 year limited warranty and a 30 day satisfaction guarantee.
- Indestructible, bulletproof as a literal promise, or "never falls off".
- "Fits every flash" or "fits everything". Say "most speedlights" and point to the fit guide. Round head fit has real complaints on record.
- Anything about newborn safety, baby eyes or "will not wake the baby". No medical or safety claim in either direction, ever.
- "Affordable" or "cheap". Price is the top complaint. Do not pretend otherwise.
- "No light loss". MagMod's own claim is less than one stop for the MagSphere, and it must be attributed.
- Better light quality than a named competitor. Opinion is split (some testers prefer the Lightsphere).
- That pieces cannot be lost. Loss is not covered by warranty.
- Any unverified spec: MagGrid beam angle, MagSnoot stages, MagBounce size multiplier, MagBeam stop gain, FocusDiffuser gain, MagShoe one handed tilt, the 99 percent elasticity figure, two flash support on MagRing 2, Wedding Pro Bundle contents.
- Compatibility with the Godox AD200 Pro II for MagSphere 2 with MagGrip 2 (reported not compatible).
- Mush words: revolutionary, innovative, best in class, unparalleled, elevate, unlock, seamless, next level. And say photographers or shooters, not content creators.

**The price objection**
- Say it first, in their words ("A hundred bucks for rubber?"). Concede that it costs more than a diffuser cap, an umbrella or the kit that came with the flash.
- Then make the case on speed, toughness and years of paid use: cost per shot actually taken, the shot that got skipped, the cap that cracked, the modifiers orphaned by the last flash switch.
- Useful anchors: Starter Kit 2 is about $110 for three pieces, and there is a 30 day satisfaction guarantee.
- For real estate, position as a time saver for the rooms where bounce fails, not a must have.

**Natural light shooters**
- Invite, never shame. The enemy is one bad first attempt, not the photographer and not natural light.
- Frame flash as a choice that adds options: winter, evenings, indoor work, a calendar that does not depend on the sun.
- Agree that bad flash looks fake and kills the mood. Then show that gels and grids exist to keep the room looking like the room.
- Offer one simple recipe and a quick win, not theory.

**Competitors**
We may name these, and only to compare on facts. Give them their strength first, then state the difference. No cheap shots, no nicknames.

| Competitor | Concede | Compare on |
|---|---|---|
| Godox AK-R1 | Great value, snaps straight onto round heads, often bundled. We lose on price every time. | Godox round heads only and hard plastic, versus a grip for most flashes, squashable pieces, and growth into softboxes and strobes. |
| Rogue Round Flash Kit, FlashBender | Lighter and less expensive. | Hold strength and size of the system. Snap on stacking versus straps. |
| Profoto Clic | Fast, beautiful, premium. We lose on prestige. | Works on Profoto flashes only, versus magnetic speed for the flash already owned. |
| Westcott FJ80 magnetic kits, Rapid Box Switch | Good integrated systems. | Tied to one flash or to brand inserts, versus one grip for most flashes. |
| Gary Fong Lightsphere | Simple, one piece, some testers prefer its light. | Size in the bag, modularity, number of looks. Never claim better light quality. |
| Diffuser caps, umbrellas, softboxes, bounce cards | Low cost or free, and a softbox is bigger and softer per dollar. | Speed, durability, wind, what happens when there is no ceiling. Keep these generic rather than naming a brand. |

## 7. Proof rules

**Rule:** set `needsProof: true` on any hook that contains a number or a customer style claim (testimonial voice, "pros say", "owners report", ratings, years of use). The only exception is a number that is a product fact listed in section 9 of the research. Every testimonial format hook is needsProof true, with no invented names.

Even the section 9 facts are search sourced, not page verified, so everything gets checked against the live product page before an ad runs. Ranked by how safe they are:

**Safest (stable, historical or structural)**
- Founded in 2013 by a working wedding photographer, launched on Kickstarter, based in Tucson, Arizona.
- MagBox Kickstarter: $902,043 from 2,292 backers on a $100,000 goal.
- MagGrip 2 has two rare earth magnets.
- Pro Gels: rigid polycarbonate, embedded magnets, six per set, stackable, no holder.
- Kit contents: Starter Kit 2 is three pieces (MagGrip 2, MagGrid 2, MagSphere 2). Professional Flash Kit 2 is five (adds MagBounce 2 and Pro Correction Gels).
- 1 year limited warranty and 30 day satisfaction guarantee (state the terms exactly).
- MagSphere 2 is 40 percent lighter than version 1 (use 40, not 50).

**Usable with care**
- Prices (Starter Kit 2 about $110, Professional Flash Kit 2 about $200): holiday sale prices were showing on the research date, so always say "about" and recheck.
- Ratings and review counts (5.0 from 65, 4.9 from 39, 4.8 from 12, about 4.6 from 246): they change, so recheck on the day.
- "Fits 99 percent of speedlites" is an Amazon listing line. Write "most speedlights" and point to the fit guide.
- "Less than one stop of light loss" is a manufacturer claim. Attribute it to MagMod and do not add the "2 to 4 times" competitor comparison.
- MagStand specs (about 9 ft and 5.1 lb, about 11 ft and 6.3 lb, 14 lb payload): say "about".
- MagGrip 2 is designed for round heads: true per the fit page, but pair it with "check the fit guide".
- Reflector XL mounts to Bowens style strobes. Profoto mount is sold separately.

**Always needsProof true**
- Anything from the cheat sheet or reviews that is not in section 9, including the MagGrip 2 price, "seconds versus minutes" setup comparisons and any time, money or percentage figure a writer works out themselves (for example 36 seconds per athlete).
- Any line built on a review excerpt. The excerpts in section 7 are not verified verbatim, so never print one in quotation marks as a customer quote.

**Product field:** name a product in the hook only when it is the natural answer to the situation. Use current names (MagSphere 2, MagGrid 2, MagBounce 2, MagSnoot 2, Pro Gels, MagBox Pro, MagBeam, MagMod XL, MagStand). The first generation MagGel is superseded by Pro Gels.
