// Word lists for review mining. These are plain language concepts, not taxonomy ids.
// Each concept is linked to whatever angles and pain points exist in taxonomy.json at runtime
// (see buildThemeDefinitions in reviews.js), so renaming or removing taxonomy entries never breaks mining.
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
  'hate', 'hated', 'disappoint*', 'frustrat*', 'annoy*', 'terrible', 'awful', 'horrible', 'useless', 'waste', 'wasted', 'wasting', 'broke',
  'broken', 'flimsy', 'overpriced', 'expensive', 'pricey', 'heavy', 'bulky', 'lost', 'lose', 'losing', 'fell off', 'falls off',
  'fell apart', 'falls apart', 'fall apart', 'falling apart', 'falling off', 'fell over', 'falls over', 'fell out', 'falls out',
  'fall off', 'slip*', 'loose', 'struggl*', 'fumbl*', 'fiddl*', 'wrestl*', 'pain', 'nightmare', 'stress*', 'panic*',
  'dread*', 'scared', 'afraid', 'intimidat*', 'nervous', 'harsh', 'ugly', 'washed out', 'missed', 'problem', 'issue',
  'complain*', 'return', 'returned', 'returning', 'refund', 'regret', 'unfortunately', 'difficult', 'awkward', 'worse',
  'worst', 'sag*', 'droop*', 'tore', 'torn', 'ripped', 'crack*', 'steep', 'downside', 'drawback', 'meh', 'sadly',
  'top heavy', 'too much', 'not worth', 'hard to', 'weak', 'weaker', 'missing', 'costs extra', 'cost extra',
  'think hard', 'not cheap', 'wish', 'complaint',
]

/**
 * Phrases that hold a negative word and say nothing negative: the words inside them are not counted
 * as a pain. "The toddler loses interest" is not a lost piece.
 */
export const NOT_NEGATIVE_PHRASES = [
  'loses interest', 'lose interest', 'lost interest', 'losing interest', 'lost count', 'lose count', 'lost track of time',
  'no problem', 'no problems', 'not a problem', 'no issue', 'no issues', 'not an issue', 'no complaint', 'no complaints',
  'no stress', 'stress free', 'no regrets', 'no regret', 'missed a shot since', 'broke the bank', 'break the bank',
  'heavy use', 'heavy duty', 'pain free', 'too much fun', 'fell in love', 'weak spot', 'lost for words',
]

/**
 * The reviewer's own fear or dread, told in the first person: "I panicked", "I dreaded recital
 * season". In a happy review that is the story of how things were before, not a complaint.
 */
export const OWN_FEAR_PATTERN =
  /\bi (?:was |felt |got |always |just |really |honestly |used to |would |had |still )*(?:so |too |really |completely |totally )?(?:panick\w*|dread\w*|scared|terrified|afraid|nervous|stress\w*|worried|intimidated|froze|avoided|gave up|struggled)\b/i

/** Signs that a pain is about the old way of working, not about this product. */
export const OLD_WAY_PATTERN =
  /\b(?:used to|my old|our old|the old|before(?:,| this| these| that| magmod| i (?:bought|got|had|found|switched|owned|started|tried))|until i|would have|anymore|any more|back when|for (?:\w+ )?years|in the past|previous(?:ly)?|back then|wasted)(?=[\s,.;:!?]|$)/i

export const NEGATIONS = new Set([
  'not', 'no', 'never', 'dont', 'doesnt', 'didnt', 'isnt', 'wasnt', 'cant', 'wont', 'without', 'zero', 'stopped', 'longer', 'nobody',
])

export const FIRST_PERSON = new Set(['i', 'im', 'ive', 'id', 'ill', 'my', 'me', 'we', 'our', 'mine', 'myself'])

/** Words that make a line concrete: places, moments, time. */
export const CONCRETE_WORDS = [
  'second', 'minute', 'hour', 'reception', 'ceremony', 'church', 'gym', 'session', 'shoot', 'wedding', 'client',
  'bride', 'groom', 'dance', 'venue', 'ceiling', 'ballroom', 'studio', 'bag', 'pocket', 'softbox', 'umbrella',
  'speedlight', 'strobe', 'newborn', 'baby', 'kitchen', 'listing', 'game', 'court', 'sideline', 'dark', 'outdoor',
  'indoor', 'night', 'sunset', 'portrait', 'headshot', 'gig', 'job', 'season', 'toddler', 'family', 'window',
  'apartment', 'hallway', 'tent', 'barn', 'beach', 'field', 'banquet', 'dance floor', 'altar', 'aisle', 'cake', 'rings',
  'couple', 'guests', 'planner', 'wind', 'rain', 'winter', 'summer', 'december', 'january', 'golden hour', 'living room',
  'basement', 'hotel', 'restaurant', 'office', 'stage', 'locker room', 'car', 'trunk', 'airport', 'flight',
  // Work beyond weddings: food, pets, schools, shops, shows, homes, the street.
  'conference room', 'lobby', 'hall', 'bar', 'cafe', 'bakery', 'market', 'shop', 'store', 'counter', 'warehouse', 'garage',
  'backyard', 'park', 'parking lot', 'street', 'pier', 'school', 'classroom', 'class', 'bleachers', 'recital', 'auditorium',
  'theater', 'theatre', 'concert', 'festival', 'party', 'birthday', 'graduation', 'prom', 'quinceanera', 'house', 'lawn',
  'porch', 'dusk', 'dawn', 'twilight', 'noon', 'midnight', 'sunrise', 'morning', 'evening', 'weekend', 'friday', 'saturday',
  'sunday', 'dessert', 'dinner', 'lunch', 'breakfast', 'coffee', 'plate', 'candle', 'video',
]

/** Somebody other than the reviewer. A quote with a second person in it is a scene, not a caption. */
export const PEOPLE_WORDS = [
  'guests', 'guest', 'bride', 'groom', 'client', 'couple', 'sister', 'brother', 'mom', 'mother', 'dad', 'father', 'husband',
  'wife', 'daughter', 'son', 'kid', 'kids', 'child', 'children', 'baby', 'toddler', 'grandma', 'grandmother', 'grandpa',
  'parents', 'boss', 'owner', 'manager', 'planner', 'coordinator', 'lady', 'guy', 'second shooter', 'assistant', 'realtor',
  'teacher', 'coach', 'students', 'student', 'team', 'friend', 'friends', 'neighbor', 'everybody', 'everyone',
  'nobody', 'no one', 'people', 'crowd', 'audience', 'chef', 'dj', 'officiant', 'guitarist', 'dancer',
  'dancers', 'players', 'dog', 'cat', 'puppy', 'terrier', 'horse',
]

/** What other people did because of the pictures or the gear. */
export const REACTION_PATTERN =
  /\b(?:asked (?:if|me|whether|who|what|how|where|for)|wanted to know|made (?:my|the|a|her|his|our|their) \w+(?: \w+)? (?:cry|smile|laugh|gasp)|cried|teared up|gasped|stopped (?:squinting|blinking|flinching|complaining|asking|noticing)|(?:nobody|no one) (?:notic\w+|blink\w+|squint\w+|flinch\w+|complain\w+)|did not even notice|didn't even notice|didn’t even notice|thought i (?:had|was|used|hired|brought)|could not believe|couldn't believe|couldn’t believe|borrowed (?:it|mine|them)|did not get it back|didn't get it back|didn’t get it back|never got it back|stole (?:it|mine)|complimented|printed (?:it|that|one|them)|ordered one|bought one)\b/i

/** A result the reviewer can count: the work paid off. */
export const PAYOFF_PATTERN =
  /\b(?:paid for (?:itself|themselves|the|my|our)|booked (?:me|us|three|two|four|five|another|again|solid|out)|rebooked|hired me|went pending|listed the house|sold (?:the|out|in)|got the job|kept going|kept shooting)\b/i

/** A comparison with something from everyday life: "quicker than my coffee order". */
export const EVERYDAY_COMPARISON_PATTERN =
  /(?<!\bfor )\b(?:\w{3,}er|less|more|fewer) than (?:my|a|an|the|our|any)\b(?! (?:old|other|previous|last|competition|rest|second|minute|hour|day|week|month|year|blink|moment|few|couple|dozen|hundred|thousand)\b)/i

/** What the light did, in words a reader can see. */
export const PICTURE_PATTERN =
  /\b(?:glow(?:ed|s|ing)?|lit up|fell to black|went black|circle of light|pool of light|shiny (?:nose|forehead|foreheads|skin|faces?)|demon eyes|red eyes|raccoon eyes|silhouettes?|catchlights?|sparkl\w+|stayed blue|you want to touch|looked like they had|you could touch)\b/i

/** Gear a photographer can picture. Naming one makes a quote concrete and gives pronouns something to point at. */
export const THING_WORDS = [
  'velcro', 'tape', 'gaffer', 'strap', 'softbox', 'umbrella', 'diffuser', 'dome', 'cap', 'grid', 'gel', 'snoot', 'sphere',
  'magnet', 'bracket', 'speedring', 'rods', 'stand', 'modifier', 'kit', 'grip', 'bounce', 'reflector', 'flash', 'speedlight',
  'strobe', 'camera', 'lens', 'setup',
]

/** Stock review phrases. A quote built on one says nothing a thousand other reviews do not say. */
export const CLICHE_PATTERN =
  /\b(?:game ?changers?|highly recommend(?:ed)?|would recommend|definitely recommend|love (?:it|this|these|them|the product)|loved (?:it|this|these|them)|great product|good product|nice product|awesome product|amazing product|excellent product|works great|works well|works as (?:described|advertised|expected)|as (?:described|advertised)|five stars?|5 stars?|must have|worth every penny|worth the money|best purchase|so happy|very happy|buy again|does the job|does what it says|no complaints|can(?:'|no)?t go wrong|life ?saver|well worth|fast shipping|great quality|good quality|great value|exactly what i (?:needed|wanted))\b/i

/** Number words that carry a fact when a unit follows them. */
export const NUMBER_WORD_PATTERN = /\b(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|twenty|thirty|forty|fifty|hundred|thousand|half|dozen|twice|\d+(?:[.,]\d+)?)\b/i
export const UNIT_PATTERN = /\b(?:\d+\s?(?:am|pm)|seconds?|minutes?|hours?|days?|nights?|weekends?|weeks?|months?|years?|seasons?|weddings?|shoots?|sessions?|gigs?|jobs?|times|stops?|feet|foot|bucks|dollars|kids|guests|people|frames|headshots)\b/i

/** Words a quote cannot end on: the thought is still open. */
export const DANGLING_ENDS = new Set(
  'a an the and or but so because that than then to of with for from in on at by my your our their his her its is are was were be been am have has had will would can could should i we you they he she when while if as tried got made used bought needed wanted like about into over why how what where who since until though although'.split(' '),
)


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
 * `hints` are matched against taxonomy ids and labels to find the angle and pain point a concept
 * belongs to.
 *
 * `lines` are hook lines written for the theme. A line is only ever shown above a review that backs
 * that exact line:
 *   needs   'struggle' = a pain told about the old way of working (or, when complaints are switched
 *           on, any pain); 'praise' = a happy sentence; 'any' = either, but never a complaint.
 *   (a concept may also carry `not`: phrases that use one of its words in another sense. A sentence
 *   that holds one is not filed under the concept. "Fast shipping" is not speed on set.)
 *   all     groups of words. The review sentence must contain at least one entry from every group.
 *           Every concrete noun in the line appears in a group, so a line about a softbox is never
 *           shown above a review that does not mention one.
 * Lines carry no numbers, no specs and nothing from the never claim list.
 */
export const CONCEPTS = [
  {
    key: 'speed',
    label: 'Speed on set',
    hints: ['speed', 'fast', 'quick', 'slow'],
    words: ['fast', 'faster', 'quick', 'quickly', 'quicker', 'speed', 'in seconds', 'few seconds', 'two seconds', 'five seconds', 'takes seconds', 'instant', 'instantly', 'snap*', 'swap*', 'on the fly', 'in a snap', 'rapid', 'in no time'],
    not: ['fast shipping', 'quick shipping', 'shipping was fast', 'shipping was quick', 'shipped fast', 'shipped quickly', 'fast delivery', 'quick delivery', 'delivery was fast', 'delivery was quick', 'arrived fast', 'arrived quickly', 'came fast', 'came quickly', 'quick response', 'fast response', 'quick reply', 'fast reply', 'quick refund', 'fast refund'],
    lines: [
      { kind: 'pain', needs: 'struggle', text: 'Every second spent fiddling with a modifier is a shot you never get back.', all: [['fiddl*', 'fumbl*', 'wrestl*', 'struggl*', 'fighting'], ['miss*', 'late', 'skip*', 'slow', 'minutes', 'forever', 'too long']] },
    ],
  },
  {
    key: 'setup',
    label: 'Setup and teardown',
    hints: ['setup', 'teardown', 'assemble', 'assembly'],
    words: ['setup', 'set up', 'setting up', 'assembl*', 'mount*', 'bracket', 'rods', 'speedring', 'teardown', 'tear down', 'pack up', 'put together', 'light stand', 'build'],
    lines: [
      { kind: 'question', needs: 'struggle', text: 'Why does your modifier take longer to set up than your shot?', all: [['set up', 'setup', 'setting up', 'assembl*', 'put together', 'build'], ['minutes', 'too long', 'slow', 'forever', 'took', 'ate', 'longer']] },
      { kind: 'pain', needs: 'struggle', text: 'Rods and speedrings were never on the shot list.', all: [['rod', 'rods'], ['speedring*', 'speed ring', 'speed rings']] },
    ],
  },
  {
    key: 'attachments',
    label: 'Straps, velcro and tape',
    hints: ['velcro', 'strap', 'tape', 'fiddly', 'attachment'],
    words: ['velcro', 'strap', 'tape', 'taped', 'gaffer', 'rubber band', 'bungee', 'fiddl*', 'fumbl*', 'wrestl*', 'attach*', 'clumsy'],
    not: ['carrying case', 'carry case', 'case had a strap', 'bag had a strap', 'shoulder strap', 'camera strap', 'wrist strap', 'neck strap', 'bag strap', 'tape measure'],
    lines: [
      { kind: 'pain', needs: 'any', text: 'Velcro and gaffer tape are not a lighting system.', all: [['velcro'], ['gaffer', 'tape', 'taped']] },
    ],
  },
  {
    key: 'durability',
    label: 'Durability',
    hints: ['durability', 'durable', 'tough', 'rugged', 'break'],
    words: ['durable', 'durability', 'sturdy', 'tough', 'dropped it', 'dropped them', 'dropped mine', 'drop it', 'been dropped', 'sat on', 'stepped on', 'crushed', 'survived', 'survive', 'indestructible', 'broke', 'broken', 'tore', 'torn', 'tear', 'ripped', 'crack*', 'well made', 'build quality', 'lasted', 'held up', 'holding up', 'holds up', 'felt flimsy', 'feels flimsy', 'feel flimsy', 'is flimsy', 'was flimsy', 'were flimsy', 'looks flimsy', 'too flimsy', 'flimsy plastic', 'beating', 'springs back', 'bounces back'],
    lines: [
      { kind: 'claim', needs: 'praise', text: 'Built for the bottom of your camera bag.', all: [['bag'], ['crush*', 'squash*', 'stuff*', 'sat on', 'dropped', 'bottom', 'beating', 'thrown', 'tossed']] },
      { kind: 'pain', needs: 'struggle', text: 'Cracked plastic does not survive wedding season.', all: [['crack*', 'broke', 'broken', 'shatter*', 'snapped'], ['plastic'], ['wedding', 'weddings', 'season']] },
    ],
  },
  {
    key: 'consistency',
    label: 'Consistent results',
    hints: ['consistency', 'consistent', 'inconsistent', 'reliable', 'predictable'],
    words: ['consistent', 'consistently', 'consistency', 'reliable', 'reliably', 'every time', 'predictable', 'repeatable', 'same result', 'same look', 'dependable'],
    lines: [
      { kind: 'question', needs: 'struggle', text: 'Can you get the same light twice, on purpose?', all: [['guess*', 'hit or miss', 'inconsistent', 'different every', 'never knew', 'room to room', 'unpredictable', 'luck']] },
    ],
  },
  {
    key: 'portability',
    label: 'Portability',
    hints: ['portability', 'portable', 'bulky', 'carry', 'compact', 'minimalist'],
    words: ['portable', 'compact', 'lightweight', 'bag', 'pocket', 'travel*', 'carry', 'carrying', 'fits in', 'fit in', 'fits into', 'squash*', 'pack', 'packs', 'packed', 'bulky', 'backpack', 'haul*', 'lug*', 'collaps*', 'folds', 'fold flat'],
    lines: [
      { kind: 'pain', needs: 'struggle', text: 'Your back did not sign up to haul a softbox all day.', all: [['softbox', 'softboxes'], ['haul*', 'lug*', 'carry*', 'carried', 'drag*', 'heavy', 'bulky']] },
      { kind: 'question', needs: 'praise', text: 'What if your whole lighting kit fit in one pocket?', all: [['pocket'], ['kit']] },
    ],
  },
  {
    key: 'missed',
    label: 'Missed moments',
    hints: ['missed', 'miss', 'moment'],
    words: ['missed', 'miss', 'moment', 'first dance', 'first kiss', 'fleeting', 'too late', 'keep up', 'ready in time', 'never miss', 'split second', 'caught the', 'caught every', 'caught it', 'grand entrance', 'bouquet'],
    lines: [
      { kind: 'pain', needs: 'struggle', text: 'The moment will not wait while you fix your flash.', all: [['moment', 'first dance', 'first kiss', 'entrance', 'toast', 'bouquet'], ['miss*', 'too late', 'not ready', 'still adjusting', 'fixing', 'fumbl*', 'fiddl*']] },
    ],
  },
  {
    key: 'lightQuality',
    label: 'Quality of light',
    hints: ['harsh', 'flat', 'snapshot'],
    words: ['soft', 'softer', 'flattering', 'harsh', 'flat', 'diffus*', 'natural', 'natural looking', 'skin tone', 'shadow', 'catchlight', 'wrap', 'wraps', 'even light', 'hot spot', 'hotspot', 'washed out', 'deer in headlights', 'window light', 'glow'],
    lines: [
      { kind: 'pain', needs: 'struggle', text: 'Flat, harsh flash is not a style. It is a modifier problem.', all: [['flat', 'harsh'], ['flash', 'light', 'photos', 'faces']] },
      { kind: 'question', needs: 'struggle', text: 'Tired of flash that looks like flash?', all: [['looks like flash', 'look like flash', 'looked like flash', 'flashy', 'deer in headlights', 'washed out', 'blown out', 'on camera flash look', 'snapshot']] },
    ],
  },
  {
    key: 'creative',
    label: 'Creative control',
    hints: ['creative', 'creativity', 'dramatic', 'boring', 'forgettable'],
    words: ['creative', 'creativity', 'dramatic', 'mood', 'moody', 'spotlight', 'snoot', 'grid', 'control', 'shape', 'shaping', 'sculpt*', 'background', 'rim light', 'rim lights', 'rim lighting', 'rim lit', 'effect', 'pattern', 'experiment*', 'spill', 'honeycomb', 'circle of light'],
    lines: [
      { kind: 'claim', needs: 'praise', text: 'Grid it, gel it. One snap each.', all: [['grid'], ['gel', 'gels'], ['snap*', 'stack*', 'swap*', 'pop*']] },
    ],
  },
  {
    key: 'color',
    label: 'Gels and color',
    hints: ['gel', 'color', 'colour', 'mixed'],
    words: ['gel', 'color', 'colour', 'tungsten', 'cto', 'orange', 'white balance', 'mixed light', 'mixed lighting', 'ambient', 'color cast', 'colour cast', 'warm', 'warm lamps', 'blue window', 'color temperature', 'colour temperature', 'kelvin', 'match the room'],
    lines: [
      { kind: 'question', needs: 'any', text: 'Still fixing mixed light in post?', all: [['mixed light', 'mixed lighting'], ['post', 'edit*', 'lightroom', 'fixing', 'correct*']] },
    ],
  },
  {
    key: 'ecosystem',
    label: 'One system that stacks',
    hints: ['ecosystem', 'system', 'stack', 'modular', 'compatible', 'mismatched'],
    words: ['stack', 'stacking', 'stackable', 'system', 'combine', 'combined', 'collection', 'compatible', 'interchangeable', 'ecosystem', 'works with', 'fits my', 'fits every', 'fits all', 'fits both', 'all my flashes', 'every flash', 'mix and match', 'whole kit', 'add on'],
    lines: [
      { kind: 'pain', needs: 'struggle', text: 'A drawer of modifiers that never fit the next flash.', all: [['drawer', 'box of', 'pile of', 'shelf'], ['modifier*', 'diffuser*', 'dome*', 'adapter*']] },
    ],
  },
  {
    key: 'value',
    label: 'Price and value',
    hints: ['value', 'cost', 'price', 'worth', 'expensive'],
    words: ['price', 'priced', 'pricey', 'expensive', 'overpriced', 'cost', 'costs', 'worth', 'cheap', 'cheaper', 'money', 'investment', 'paid', 'pay', 'dollar', 'budget', 'steep', 'afford*', 'penny'],
    lines: [
      { kind: 'pain', needs: 'struggle', text: 'Cheap modifiers cost more when they fail mid shoot.', all: [['cheap', 'cheaper', 'knock off', 'knockoff', 'bargain'], ['wasted', 'broke', 'broken', 'crack*', 'fail*', 'replac*', 'fell', 'tore', 'threw']] },
    ],
  },
  {
    key: 'confidence',
    label: 'Confidence with flash',
    hints: ['fear', 'afraid', 'scared', 'intimidating', 'intimidate', 'beginner', 'confidence'],
    words: ['scared of flash', 'afraid of flash', 'scared', 'afraid', 'intimidat*', 'nervous about flash', 'confidence', 'confident', 'beginner', 'newbie', 'easy to use', 'simple enough', 'natural light only', 'avoided flash', 'new to flash', 'terrified', 'overwhelm*', 'foolproof', 'no idea'],
    lines: [
      { kind: 'claim', needs: 'struggle', text: 'Flash, minus the fear.', all: [['scared', 'afraid', 'fear*', 'intimidat*', 'terrified', 'dread*'], ['flash']] },
      { kind: 'question', needs: 'struggle', text: 'Avoiding flash because it feels complicated?', all: [['avoid*', 'skip*', 'stayed away', 'natural light only', 'never used'], ['flash']] },
    ],
  },
  {
    key: 'magnetFit',
    label: 'Magnets and fit',
    hints: ['magnet', 'magnetic', 'fit', 'grip'],
    words: ['magnet', 'magnetic', 'grip', 'fall off', 'fell off', 'falls off', 'falling off', 'slip*', 'loose', 'tight', 'stays on', 'stayed on', 'stay put', 'snug', 'stretch*', 'knocked off', 'pops off', 'popped off', 'hold', 'holds'],
    lines: [
      { kind: 'pain', needs: 'struggle', text: 'A modifier that falls off mid shoot is worse than none.', all: [['fell off', 'falls off', 'fall off', 'falling off', 'popped off', 'pops off', 'knocked off', 'came off', 'flew off']] },
    ],
  },
  {
    key: 'weight',
    label: 'Weight on the flash',
    hints: ['weight', 'heavy'],
    words: ['heavy', 'heavier', 'weight', 'weighs', 'top heavy', 'front heavy', 'sag*', 'droop*', 'tip over', 'tipping'],
    lines: [
      { kind: 'pain', needs: 'struggle', text: 'Front heavy modifiers turn your flash head into a seesaw.', all: [['heavy', 'heavier', 'droop*', 'sag*', 'tip*', 'flop*'], ['flash head', 'head']] },
    ],
  },
  {
    key: 'lostPieces',
    label: 'Lost and missing pieces',
    hints: ['lost', 'lose', 'piece', 'missing'],
    words: ['lost', 'lose one', 'lose them', 'losing them', 'missing', 'misplac*', 'replacement', 'small pieces', 'left behind', 'disappear*', 'keep track'],
    lines: [],
  },
  {
    key: 'socialProof',
    label: 'Word of mouth',
    hints: ['social', 'proof', 'recommend', 'popular'],
    words: ['recommend*', 'everyone', 'other photographers', 'second shooter', 'friend', 'colleague', 'mentor', 'workshop', 'youtube', 'saw', 'told me', 'asked me', 'asks me', 'word of mouth', 'heard about'],
    lines: [],
    needsProof: true,
  },
  {
    key: 'identity',
    label: 'Looking like a pro',
    hints: ['identity', 'status', 'professional', 'watched'],
    words: ['professional', 'pro', 'pros', 'clients noticed', 'compliment*', 'impress*', 'legit', 'look the part', 'in front of clients', 'planner', 'vendors'],
    lines: [
      { kind: 'pain', needs: 'struggle', text: 'Fumbling with gear in front of clients never looks pro.', all: [['fumbl*', 'fiddl*', 'struggl*', 'wrestl*', 'fighting'], ['client', 'clients', 'couple', 'bride', 'guests', 'planner', 'in front of']] },
    ],
  },
  {
    key: 'beforeAfter',
    label: 'Before and after the switch',
    hints: ['before', 'after', 'switch', 'transformation'],
    words: ['used to', 'no more', 'no longer', 'instead of', 'switched', 'ever since', 'night and day', 'difference', 'changed', 'upgrade*', 'replaced', 'never going back', 'game changer', 'gamechanger'],
    lines: [],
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
