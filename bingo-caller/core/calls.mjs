/**
 * Bingo game modes, traditional UK 90-ball calls, and spoken callout formatters.
 */

export const MODES = Object.freeze({
  '90': Object.freeze({
    id: '90',
    label: '90-Ball UK',
    shortLabel: '90-Ball',
    min: 1,
    max: 90,
    stages: Object.freeze(['1 Line', '2 Lines', 'Full House']),
  }),
  '75': Object.freeze({
    id: '75',
    label: '75-Ball US',
    shortLabel: '75-Ball',
    min: 1,
    max: 75,
    columns: Object.freeze(['B', 'I', 'N', 'G', 'O']),
    stages: Object.freeze(['Any Line', 'Four Corners', 'X Pattern', 'Full House']),
  }),
  '30': Object.freeze({
    id: '30',
    label: '30-Ball Speed',
    shortLabel: '30-Ball',
    min: 1,
    max: 30,
    stages: Object.freeze(['Full House']),
  }),
});

export const CALL_STYLES = Object.freeze({
  classic: 'Classic Rhymes',
  short: 'Short & Clear',
  digits: 'Number + Digits',
});

export const UK_CALLS = Object.freeze({
  1: "Kelly's Eye",
  2: 'One Little Duck',
  3: 'Cup of Tea',
  4: 'Knock at the Door',
  5: 'Man Alive',
  6: 'Half a Dozen',
  7: 'Lucky Seven',
  8: 'Garden Gate',
  9: "Doctor's Orders",
  10: "Prime Minister's Den",
  11: 'Legs Eleven',
  12: 'One Dozen',
  13: 'Unlucky for Some',
  14: "Valentine's Day",
  15: 'Young and Keen',
  16: 'Sweet Sixteen',
  17: 'Dancing Queen',
  18: 'Coming of Age',
  19: 'Goodbye Teens',
  20: 'One Score',
  21: 'Key of the Door',
  22: 'Two Little Ducks',
  23: 'Thee and Me',
  24: 'Two Dozen',
  25: 'Duck and Dive',
  26: 'Pick and Mix',
  27: 'Gateway to Heaven',
  28: 'In a State',
  29: 'Rise and Shine',
  30: 'Dirty Gertie',
  31: 'Get Up and Run',
  32: 'Buckle My Shoe',
  33: 'All the Threes',
  34: 'Ask for More',
  35: 'Jump and Jive',
  36: 'Three Dozen',
  37: 'More than Eleven',
  38: 'Christmas Cake',
  39: 'Steps',
  40: 'Life Begins',
  41: 'Time for Fun',
  42: 'Winnie the Pooh',
  43: 'Down on Your Knees',
  44: 'Droopy Drawers',
  45: 'Halfway There',
  46: 'Up to Tricks',
  47: 'Four and Seven',
  48: 'Four Dozen',
  49: 'PC',
  50: 'Half a Century',
  51: 'Tweak of the Thumb',
  52: 'Danny La Rue',
  53: 'Here Comes Herbie',
  54: 'Clean the Floor',
  55: 'Snakes Alive',
  56: 'Shotts Bus',
  57: 'Heinz Varieties',
  58: 'Make Them Wait',
  59: 'Brighton Line',
  60: 'Five Dozen',
  61: 'Bakers Bun',
  62: 'Turn the Screw',
  63: 'Tickle Me',
  64: 'Red Raw',
  65: 'Old Age Pension',
  66: 'Clickety Click',
  67: 'Stairway to Heaven',
  68: 'Saving Grace',
  69: 'Favourite of Mine',
  70: 'Three Score and Ten',
  71: 'Bang on the Drum',
  72: 'Six Dozen',
  73: 'Queen Bee',
  74: 'Hit the Floor',
  75: 'Strive and Strive',
  76: 'Trombones',
  77: 'Sunset Strip',
  78: "Heaven's Gate",
  79: 'One More Time',
  80: 'Eight and Blank',
  81: 'Stop and Run',
  82: 'Straight On Through',
  83: 'Time for Tea',
  84: 'Seven Dozen',
  85: 'Staying Alive',
  86: 'Between the Sticks',
  87: 'Torquay in Devon',
  88: 'Two Fat Ladies',
  89: 'Nearly There',
  90: 'Top of the Shop',
});

/**
 * Returns the B-I-N-G-O column letter for a 75-ball number (1-75).
 * @param {number} num
 * @returns {string}
 */
export function getLetterFor75(num) {
  if (num < 1 || num > 75 || !Number.isInteger(num)) {
    throw new RangeError(`75-ball number must be an integer 1..75, got ${num}`);
  }
  const letters = MODES['75'].columns;
  return letters[Math.floor((num - 1) / 15)];
}

/**
 * Formats a ball label for display on the ball badge / history strip.
 * @param {number} num
 * @param {'90'|'75'|'30'} mode
 * @returns {string}
 */
export function formatBallLabel(num, mode = '90') {
  if (mode === '75') {
    return `${getLetterFor75(num)}-${num}`;
  }
  return String(num);
}

/**
 * Returns a short descriptive callout subtitle for UI display.
 * @param {number} num
 * @param {'90'|'75'|'30'} mode
 * @returns {string}
 */
export function getBallCallout(num, mode = '90') {
  if (mode === '90') {
    return UK_CALLS[num] || `Number ${num}`;
  }
  if (mode === '75') {
    return `Under ${getLetterFor75(num)}`;
  }
  return `Speed Ball ${num}`;
}

/**
 * Formats the phrase spoken by Web Speech synthesis for a called ball.
 * @param {number} num
 * @param {'90'|'75'|'30'} mode
 * @param {'classic'|'short'|'digits'} callStyle
 * @returns {string}
 */
export function formatSpokenCall(num, mode = '90', callStyle = 'classic') {
  if (mode === '75') {
    const letter = getLetterFor75(num);
    if (callStyle === 'digits' && num >= 10) {
      const [d1, d2] = String(num).split('');
      return `${letter}, ${num}, ${d1} and ${d2}`;
    }
    return `${letter}, ${num}`;
  }

  if (mode === '30') {
    if (callStyle === 'digits' && num >= 10) {
      const [d1, d2] = String(num).split('');
      return `${d1} and ${d2}, ${num}`;
    }
    return `Number ${num}`;
  }

  // 90-ball UK
  const rhyme = UK_CALLS[num];
  if (callStyle === 'classic' && rhyme) {
    return `${rhyme}, number ${num}`;
  }
  if (callStyle === 'digits') {
    if (num < 10) return `On its own, number ${num}`;
    const [d1, d2] = String(num).split('');
    return `${d1} and ${d2}, ${num}`;
  }
  return `Number ${num}`;
}
