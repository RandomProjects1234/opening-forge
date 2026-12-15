// Names for new gambits and traps (ported from Gambiteer's gambit/names.rs):
// deterministic per seed so a line keeps its name; the user can re-roll.

const ADJ = ['Thunder', 'Velvet', 'Midnight', 'Crimson', 'Wobbly', 'Rusty', 'Golden', 'Feral', 'Sneaky', 'Volcanic', 'Electric', 'Silent',
  'Howling', 'Cosmic', 'Frozen', 'Burning', 'Hungry', 'Haunted', 'Rogue', 'Lucky', 'Savage', 'Crooked', 'Glass', 'Iron', 'Neon',
  'Wild', 'Phantom', 'Rocket', 'Copper', 'Stormy', 'Mad', 'Scarlet', 'Brass', 'Turbo', 'Spicy', 'Grumpy', 'Polar', 'Jade'];
const NOUN = ['Goose', 'Anvil', 'Comet', 'Badger', 'Lantern', 'Trident', 'Pancake', 'Hydra', 'Falcon', 'Cobra', 'Avalanche', 'Meteor', 'Walrus',
  'Raccoon', 'Dragon', 'Tornado', 'Pirate', 'Volcano', 'Kraken', 'Gorilla', 'Viper', 'Hammer', 'Cannon', 'Wolf', 'Mammoth', 'Phoenix',
  'Rhino', 'Lightning', 'Pigeon', 'Spatula', 'Banshee', 'Comet', 'Jackal', 'Moose', 'Yeti', 'Squid', 'Ferret', 'Catapult', 'Boulder'];
const PEOPLE = ['Uncle Barry', 'Aunt Marge', 'Captain Pickles', 'Professor Waffles', 'Grandma Rosa', 'Sir Reginald', 'Lady Penelope', 'Big Tony',
  'Doctor Crumble', 'Baron Von Boom', 'Madame Zelda', 'Coach Dwayne', 'Old Man Jenkins', 'Cousin Vinny', 'Admiral Biscuit',
  'Count Dracovich', 'Mister Noodle', 'Chef Gustavo', 'Sheriff Buck', 'Duchess Fifi'];
const TRAP_NOUN = ['Snare', 'Net', 'Pitfall', 'Ambush', 'Mousetrap', 'Bear Trap', 'Sting', 'Cage', 'Swindle', 'Trapdoor'];

/** 64-bit style mixer on BigInt (same constants as Gambiteer). */
function mix(x) {
  const M = (1n << 64n) - 1n;
  x &= M;
  x ^= x >> 33n; x = (x * 0xff51afd7ed558ccdn) & M;
  x ^= x >> 33n; x = (x * 0xc4ceb9fe1a85ec53n) & M;
  x ^= x >> 33n;
  return x;
}
const at = (arr, v) => arr[Number(v % BigInt(arr.length))];

export function seedOf(text) {
  let h = 1469598103934665603n;
  for (const ch of String(text)) { h ^= BigInt(ch.codePointAt(0)); h = (h * 1099511628211n) & ((1n << 64n) - 1n); }
  return h;
}

/** `square` is the square of the offered piece, e.g. "f4". */
export function gambitName(seed, square = '') {
  const a = mix(BigInt(seed)), b = mix(a), c = mix(b);
  const adj = at(ADJ, a), noun = at(NOUN, b);
  const r = Number(c % 10n);
  if (r <= 3) return `The ${adj} ${noun} Gambit`;
  if (r <= 5) return `${at(PEOPLE, c / 10n)}'s Gambit`;
  if (r <= 7 && square) return `The ${square} ${noun} Gambit`;
  return `The ${noun} Gambit`;
}

export function trapName(seed, square = '') {
  const a = mix(BigInt(seed) ^ 0x9e3779b97f4a7c15n), b = mix(a), c = mix(b);
  const adj = at(ADJ, a), noun = at(TRAP_NOUN, b);
  const r = Number(c % 10n);
  if (r <= 4) return `The ${adj} ${noun}`;
  if (r <= 6) return `${at(PEOPLE, c / 10n)}'s ${noun}`;
  if (r <= 8 && square) return `The ${square} ${noun}`;
  return `The ${at(NOUN, c)} ${noun}`;
}
