// Word lists for review mining. These are plain language concepts, not taxonomy ids.
// Each concept is linked to whatever angles and pain points exist in taxonomy.json at runtime
// (see linkConcepts in reviews.js), so renaming or removing taxonomy entries never breaks mining.
//
// Entry syntax: "word" matches a whole word (plural insensitive), "prefix*" matches a word start,
// "two words" matches a phrase.

export const POSITIVE_WORDS = [
  'love', 'loved', 'loving', 'amazing', 'awesome', 'great', 'perfect', 'perfectly', 'best', 'fantastic', 'excellent',
  'incredible', 'favorite', 'favourite', 'easy', 'easier', 'happy', 'impressed', 'recommend*', 'beautiful', 'gorgeous',
  'brilliant', 'solid', 'worth', 'lifesaver', 'life saver', 'flawless', 'obsessed', 'wonderful', 'glad', 'delighted',
  'thrilled', 'game changer', 'gamechanger', 'no brainer', 'must have', 'saved', 'finally', 'magic', 'stunning',
  'confident', 'reliable', 'blown away', 'never going back', 'worth every penny',
]

export const NEGATIVE_WORDS = [
  'hate', 'hated', 'disappoint*', 'frustrat*', 'annoy*', 'terrible', 'awful', 'horrible', 'useless', 'waste', 'broke',
  'broken', 'flimsy', 'overpriced', 'expensive', 'pricey', 'heavy', 'bulky', 'lost', 'lose', 'losing', 'fell', 'falls',
  'fall off', 'slip*', 'loose', 'struggl*', 'fumbl*', 'fiddl*', 'wrestl*', 'pain', 'nightmare', 'stress*', 'panic*',
  'dread*', 'scared', 'afraid', 'intimidat*', 'nervous', 'harsh', 'ugly', 'washed out', 'missed', 'problem', 'issue',
  'complain*', 'return', 'returned', 'returning', 'refund', 'regret', 'unfortunately', 'difficult', 'awkward', 'worse',
  'worst', 'sag*', 'droop*', 'tore', 'torn', 'ripped', 'crack*', 'steep', 'downside', 'drawback', 'meh', 'sadly',
  'top heavy', 'too much', 'not worth', 'hard to', 'weak', 'weaker', 'missing', 'costs extra', 'cost extra',
  'think hard', 'not cheap', 'wish', 'complaint',
]

/** Signs that a pain is about the old way of working, not about this product. */
export const OLD_WAY_PATTERN = /\b(?:used to|my old|our old|the old|before|until|would have|anymore|any more|back when)\b/i

export const NEGATIONS = new Set([
  'not', 'no', 'never', 'dont', 'doesnt', 'didnt', 'isnt', 'wasnt', 'cant', 'wont', 'without', 'zero', 'stopped', 'longer',
])

export const FIRST_PERSON = new Set(['i', 'im', 'ive', 'id', 'ill', 'my', 'me', 'we', 'our', 'mine', 'myself'])

/** Words that make a line concrete: places, moments, time. */
export const CONCRETE_WORDS = [
  'second', 'minute', 'hour', 'reception', 'ceremony', 'church', 'gym', 'session', 'shoot', 'wedding', 'client',
  'bride', 'groom', 'dance', 'venue', 'ceiling', 'ballroom', 'studio', 'bag', 'pocket', 'softbox', 'umbrella',
  'speedlight', 'strobe', 'newborn', 'baby', 'kitchen', 'listing', 'game', 'court', 'sideline', 'dark', 'outdoor',
  'indoor', 'night', 'sunset', 'portrait', 'headshot', 'gig', 'job', 'season', 'toddler', 'family',
]

/** Signals of a before and after story. */
export const CHANGE_PHRASES = [
  'used to', 'no more', 'no longer', 'instead of', 'never again', 'switched', 'now i', 'now my', 'ever since',
  'night and day', 'before i', 'until i', 'replaced', 'upgrade*',
]

/** Emotional phrases worth lifting word for word. Checked longest first. */
export const EMOTION_PHRASES = [
  'worth every penny', 'never going back', "can't live without", 'cant live without', 'waste of money', 'game changer',
  'gamechanger', 'life saver', 'lifesaver', 'blown away', 'no brainer', 'must have', 'best purchase', 'saved my',
  'night and day', 'fell in love', 'in love with', 'love', 'loved', 'obsessed', 'hate', 'hated', 'frustrating',
  'frustrated', 'disappointed', 'disappointing', 'annoying', 'annoyed', 'nightmare', 'stressful', 'panic', 'regret',
  'scared', 'terrified', 'intimidated', 'intimidating', 'nervous', 'confident', 'amazing', 'incredible', 'awesome',
  'terrible', 'useless', 'magic', 'finally', 'dread', 'dreaded', 'relief', 'thrilled', 'impressed',
]

export const INTENSIFIERS = new Set([
  'so', 'really', 'absolutely', 'totally', 'literally', 'honestly', 'truly', 'such', 'total', 'complete', 'completely',
  'super', 'very', 'actually', 'seriously', 'pretty',
])

/** Topic words that are too common in photo gear reviews to be a theme on their own. */
export const GENERIC_WORDS = new Set(
  (
    'flash flashes light lights lighting photo photos photography photographer photographers picture pictures camera ' +
    'product products magmod item items bought buy buying purchase purchased order ordered review reviews star stars ' +
    'great good nice well like love really work works worked working time times little definitely since year years ' +
    'month months week weeks day days first back come came went going need needed want wanted think thought know feel ' +
    'feels look looks looking sure quite maybe pretty always never every everything something anything nothing take ' +
    'takes took have having been being does doing done gets getting give gave keep keeps kept shot shots shoot shoots ' +
    'shooting gear stuff kind bit way ways people person getting using modifier modifiers seem seems able thanks thank ' +
    'highly easily super actually already around another though although while without through could should would ' +
    'still even much many more most less than that this these those with from into over under they them their there ' +
    'when what which where your yours ours mine just very also only other some such both each then else ever'
  ).split(' '),
)

/**
 * Concepts found in photography gear reviews.
 * `hints` are matched against taxonomy ids, labels, keywords and descriptions to find the angle and
 * pain point a concept belongs to. `templates` are offline hook starters, grouped by kind.
 */
export const CONCEPTS = [
  {
    key: 'speed',
    label: 'Speed on set',
    hints: ['speed', 'fast', 'quick', 'slow'],
    words: ['fast', 'faster', 'quick', 'quickly', 'quicker', 'speed', 'in seconds', 'few seconds', 'two seconds', 'five seconds', 'takes seconds', 'instant', 'instantly', 'snap*', 'swap*', 'on the fly', 'in a snap', 'rapid', 'in no time'],
    templates: {
      pain: ['Every second spent fiddling with a modifier is a shot you never get back.'],
      question: ['What could you shoot with the time you spend swapping modifiers?'],
      beforeAfter: ['Before: dig, strap, adjust. After: snap, shoot.'],
      claim: ['Change your light faster than your subject changes their mind.'],
    },
  },
  {
    key: 'setup',
    label: 'Setup and teardown',
    hints: ['setup', 'teardown', 'assemble', 'assembly'],
    words: ['setup', 'set up', 'setting up', 'assembl*', 'mount*', 'bracket', 'rods', 'speedring', 'teardown', 'tear down', 'pack up', 'put together', 'light stand', 'build'],
    templates: {
      pain: ['Rods, speedrings and stands were never on the shot list.'],
      question: ['Why does your modifier take longer to set up than your shot?'],
      beforeAfter: ['Before: build, bolt, balance. After: open, snap, shoot.'],
      claim: ['Setup should take a snap, not a second shooter.'],
    },
  },
  {
    key: 'attachments',
    label: 'Straps, velcro and tape',
    hints: ['velcro', 'strap', 'tape', 'fiddly', 'attachment'],
    words: ['velcro', 'strap', 'tape', 'taped', 'gaffer', 'rubber band', 'bungee', 'fiddl*', 'fumbl*', 'wrestl*', 'attach*', 'clumsy'],
    templates: {
      pain: ['Velcro and gaffer tape are not a lighting system.'],
      question: ['Still strapping modifiers on with velcro?'],
      beforeAfter: ['Before: velcro, straps, tape. After: one magnetic snap.'],
      claim: ['No straps. No tape. Just magnets.'],
    },
  },
  {
    key: 'durability',
    label: 'Durability',
    hints: ['durability', 'durable', 'tough', 'rugged', 'break'],
    words: ['durable', 'durability', 'sturdy', 'tough', 'dropped', 'drop', 'survived', 'survive', 'indestructible', 'rubber', 'silicone', 'broke', 'broken', 'tore', 'torn', 'ripped', 'crack*', 'well made', 'build quality', 'built', 'lasts', 'lasted', 'held up', 'holding up', 'flimsy', 'beating'],
    templates: {
      pain: ['Cracked plastic domes do not survive wedding season.'],
      question: ['How many modifiers has your camera bag already crushed?'],
      beforeAfter: ['Before: handle with care. After: toss it in the bag.'],
      claim: ['Built for the bottom of your camera bag.'],
    },
  },
  {
    key: 'consistency',
    label: 'Consistent results',
    hints: ['consistency', 'consistent', 'inconsistent', 'reliable', 'predictable'],
    words: ['consistent', 'consistently', 'consistency', 'reliable', 'reliably', 'every time', 'predictable', 'repeatable', 'same result', 'same look', 'dependable'],
    templates: {
      pain: ['Great light at one shoot, guesswork at the next?'],
      question: ['Can you get the same light twice, on purpose?'],
      beforeAfter: ['Before: hope it works. After: know it will.'],
      claim: ['Same snap. Same light. Every shoot.'],
    },
  },
  {
    key: 'portability',
    label: 'Portability',
    hints: ['portability', 'portable', 'bulky', 'carry', 'compact', 'minimalist'],
    words: ['portable', 'compact', 'lightweight', 'bag', 'pocket', 'travel*', 'carry', 'carrying', 'fits in', 'fit in', 'fits into', 'squash*', 'pack', 'packs', 'packed', 'bulky', 'backpack', 'haul*', 'lug*', 'collaps*', 'folds', 'fold flat'],
    templates: {
      pain: ['Your back did not sign up to haul a softbox all day.'],
      question: ['What if your whole lighting kit fit in a jacket pocket?'],
      beforeAfter: ['Before: a rolling case of modifiers. After: one small pouch.'],
      claim: ['Big light that packs small.'],
    },
  },
  {
    key: 'missed',
    label: 'Missed moments',
    hints: ['missed', 'miss', 'moment'],
    words: ['missed', 'miss', 'moment', 'first dance', 'first kiss', 'fleeting', 'too late', 'keep up', 'ready in time', 'never miss', 'split second', 'caught', 'grand entrance', 'bouquet'],
    templates: {
      pain: ['The moment will not wait while you fix your flash.'],
      question: ['How many moments have you lost to a gear change?'],
      beforeAfter: ['Before: still adjusting when it happened. After: already shooting.'],
      claim: ['Be ready before the moment is.'],
    },
  },
  {
    key: 'lightQuality',
    label: 'Quality of light',
    hints: ['harsh', 'flat', 'soft', 'flattering', 'diffuse'],
    words: ['soft', 'softer', 'flattering', 'harsh', 'flat', 'diffus*', 'natural', 'natural looking', 'skin tone', 'shadow', 'catchlight', 'wrap', 'wraps', 'even light', 'hot spot', 'hotspot', 'washed out', 'deer in headlights', 'window light', 'glow'],
    templates: {
      pain: ['Flat, harsh flash is not a style. It is a modifier problem.'],
      question: ['Tired of flash that looks like flash?'],
      beforeAfter: ['Before: deer in headlights. After: soft, flattering light.'],
      claim: ['Make on camera flash look like window light.'],
    },
  },
  {
    key: 'creative',
    label: 'Creative control',
    hints: ['creative', 'creativity', 'dramatic', 'boring', 'forgettable'],
    words: ['creative', 'creativity', 'dramatic', 'mood', 'moody', 'spotlight', 'snoot', 'grid', 'control', 'shape', 'shaping', 'sculpt*', 'background', 'rim', 'effect', 'pattern', 'experiment*', 'spill'],
    templates: {
      pain: ['Bored of the same safe, flat flash photo?'],
      question: ['What would you shoot if shaping light took one second?'],
      beforeAfter: ['Before: light everywhere. After: light exactly where you want it.'],
      claim: ['Grid it, gel it, snoot it. One snap each.'],
    },
  },
  {
    key: 'color',
    label: 'Gels and color',
    hints: ['gel', 'color', 'colour', 'mixed'],
    words: ['gel', 'color', 'colour', 'tungsten', 'cto', 'orange', 'white balance', 'mixed light', 'mixed lighting', 'ambient', 'color cast', 'colour cast', 'warm', 'match the room'],
    templates: {
      pain: ['Orange room, blue flash, hours of color correction.'],
      question: ['Still fixing mixed light in post?'],
      beforeAfter: ['Before: gels taped to your flash. After: gels that snap on and stay.'],
      claim: ['Match the room light before the first frame.'],
    },
  },
  {
    key: 'ecosystem',
    label: 'One system that stacks',
    hints: ['ecosystem', 'system', 'stack', 'modular', 'compatible', 'mismatched'],
    words: ['stack', 'stacking', 'stackable', 'system', 'combine', 'combined', 'collection', 'compatible', 'interchangeable', 'ecosystem', 'works with', 'fits my', 'fits every', 'fits all', 'fits both', 'all my flashes', 'every flash', 'mix and match', 'whole kit', 'add on'],
    templates: {
      pain: ['A drawer full of modifiers that do not work together.'],
      question: ['What if every modifier you own fit every flash you own?'],
      beforeAfter: ['Before: one modifier per job. After: stack them all.'],
      claim: ['One system. Every look. Stack as you go.'],
    },
  },
  {
    key: 'value',
    label: 'Price and value',
    hints: ['value', 'cost', 'price', 'worth', 'expensive'],
    words: ['price', 'priced', 'pricey', 'expensive', 'overpriced', 'cost', 'costs', 'worth', 'cheap', 'cheaper', 'money', 'investment', 'paid', 'pay', 'dollar', 'budget', 'steep', 'afford*', 'penny'],
    templates: {
      pain: ['Cheap modifiers cost more when they fail mid shoot.'],
      question: ['Is a modifier a bargain if it costs you the shot?'],
      beforeAfter: ['Before: replacing cheap gear every season. After: buying once.'],
      claim: ['Buy your modifiers once.'],
    },
  },
  {
    key: 'confidence',
    label: 'Confidence with flash',
    hints: ['fear', 'afraid', 'scared', 'intimidating', 'intimidate', 'beginner', 'confidence'],
    words: ['scared', 'afraid', 'intimidat*', 'nervous', 'confidence', 'confident', 'beginner', 'newbie', 'learn', 'learning', 'easy to use', 'simple', 'natural light only', 'avoided flash', 'new to flash', 'terrified', 'overwhelm*', 'foolproof', 'no idea'],
    templates: {
      pain: ['Avoiding flash because it feels complicated?'],
      question: ['What if flash was the easy part?'],
      beforeAfter: ['Before: natural light only. After: any room, any time.'],
      claim: ['Flash, minus the fear.'],
    },
  },
  {
    key: 'magnetFit',
    label: 'Magnets and fit',
    hints: ['magnet', 'magnetic', 'fit', 'grip'],
    words: ['magnet', 'magnetic', 'grip', 'fall off', 'fell off', 'falls off', 'falling off', 'slip*', 'loose', 'tight', 'stays on', 'stayed on', 'stay put', 'snug', 'stretch*', 'knocked off', 'pops off', 'popped off', 'hold', 'holds'],
    templates: {
      pain: ['A modifier that falls off mid shoot is worse than none.'],
      question: ['Would your modifier survive the dance floor?'],
      beforeAfter: ['Before: tape and hope. After: magnets that hold.'],
      claim: ['Snap it on. Forget it is there.'],
    },
  },
  {
    key: 'weight',
    label: 'Weight on the flash',
    hints: ['weight', 'heavy'],
    words: ['heavy', 'heavier', 'weight', 'weighs', 'top heavy', 'front heavy', 'sag*', 'droop*', 'tip over', 'tipping'],
    templates: {
      pain: ['Front heavy modifiers turn your flash head into a seesaw.'],
      question: ['Is your modifier dragging your flash head down?'],
      claim: ['Shape the light without weighing down the flash.'],
    },
  },
  {
    key: 'lostPieces',
    label: 'Lost and missing pieces',
    hints: ['lost', 'lose', 'piece', 'missing'],
    words: ['lost', 'lose one', 'lose them', 'losing them', 'missing', 'misplac*', 'replacement', 'small pieces', 'left behind', 'disappear*', 'keep track'],
    templates: {
      pain: ['Small parts vanish in dark venues.'],
      question: ['How many gels have you left on a reception floor?'],
      claim: ['Fewer loose parts. Fewer lost pieces.'],
    },
  },
  {
    key: 'socialProof',
    label: 'Word of mouth',
    hints: ['social', 'proof', 'recommend', 'popular'],
    words: ['recommend*', 'everyone', 'other photographers', 'second shooter', 'friend', 'colleague', 'mentor', 'workshop', 'youtube', 'saw', 'told me', 'asked me', 'asks me', 'word of mouth', 'heard about'],
    templates: {
      pain: ['Wondering what the photographer next to you is using?'],
      question: ['What do working photographers tell each other to buy first?'],
      claim: ['The modifier photographers tell other photographers about.'],
    },
    needsProof: true,
  },
  {
    key: 'identity',
    label: 'Looking like a pro',
    hints: ['identity', 'status', 'professional', 'watched'],
    words: ['professional', 'pro', 'pros', 'clients noticed', 'compliment*', 'impress*', 'legit', 'look the part', 'in front of clients', 'planner', 'vendors'],
    templates: {
      pain: ['Fumbling with gear in front of clients never looks pro.'],
      question: ['Do your clients see a pro or a gear struggle?'],
      beforeAfter: ['Before: apologizing for setup time. After: already shooting.'],
      claim: ['Look as prepared as you actually are.'],
    },
  },
  {
    key: 'beforeAfter',
    label: 'Before and after the switch',
    hints: ['before', 'after', 'switch', 'transformation'],
    words: ['used to', 'no more', 'no longer', 'instead of', 'switched', 'ever since', 'night and day', 'difference', 'changed', 'upgrade*', 'replaced', 'never going back', 'game changer', 'gamechanger'],
    templates: {
      pain: ['Still doing flash the hard way?'],
      question: ['Remember your flash photos before you had real control?'],
      beforeAfter: ['Before: fighting your flash. After: forgetting it is there.'],
      claim: ['The switch you will wish you made sooner.'],
    },
  },
]

/**
 * Persona signals. `hints` link the group to whatever persona ids exist in the taxonomy,
 * `words` are what to look for in the review itself.
 */
export const PERSONA_SIGNALS = [
  { hints: ['wedding'], words: ['wedding', 'bride', 'groom', 'reception', 'ceremony', 'first dance', 'bridal', 'elopement'] },
  { hints: ['portrait'], words: ['portrait', 'headshot', 'senior', 'family session', 'engagement session'] },
  { hints: ['newborn'], words: ['newborn', 'baby', 'babies', 'infant', 'maternity'] },
  { hints: ['event'], words: ['event', 'corporate', 'conference', 'party', 'gala', 'fundraiser'] },
  { hints: ['sport', 'sports'], words: ['sport', 'game', 'gym', 'athlete', 'court', 'sideline', 'basketball', 'volleyball', 'wrestling'] },
  { hints: ['commercial', 'product'], words: ['commercial', 'catalog', 'ecommerce', 'product shoot', 'product shots', 'tabletop'] },
  { hints: ['estate'], words: ['real estate', 'interior', 'listing', 'property', 'realtor', 'airbnb'] },
  { hints: ['hobbyist', 'hobby'], words: ['hobby', 'hobbyist', 'amateur', 'for fun', 'enthusiast', 'weekend shooter'] },
  { hints: ['beginner'], words: ['beginner', 'newbie', 'new to flash', 'just starting', 'first flash', 'first speedlight', 'afraid of flash', 'scared of flash'] },
  { hints: ['travel', 'minimalist'], words: ['travel', 'trip', 'backpack', 'carry on', 'hiking', 'destination', 'airport'] },
  { hints: ['run', 'gun'], words: ['run and gun', 'on the move', 'fast paced', 'photojournal*', 'street'] },
  { hints: ['educator'], words: ['teach', 'teaching', 'students', 'my workshop', 'my class', 'mentoring'] },
  { hints: ['switching', 'switcher'], words: ['switched from', 'used to use', 'replaced my', 'sold my'] },
]
