// Plurals, and words written together, apart or with a hyphen, are found too.
// Mine terms the search model does not know, in plain words: someone who knows mining should review this list.
const MINE_TERMS: [terms: string[], plain: string][] = [
  [['seepage', 'seeping'], 'water leak'],
  [['spalling', 'spalled'], 'rock breaking off in flakes'],
  [['shotcrete'], 'sprayed concrete'],
  [['rock bolt'], 'steel anchor bolt'],
  [['rock fall'], 'rock collapse'],
  [['floor heave'], 'floor bulging upwards'],
  [['misfire', 'misfired'], 'unexploded blast'],
  [['sump'], 'drainage pit'],
  [['methane'], 'explosive gas'],
  [['cross cut'], 'connecting tunnel'],
  [['drift'], 'tunnel'],
  [['haulage road'], 'truck road'],
  [['ventilation'], 'fresh air supply'],
]

/** Each term as whole words, in any case. */
const PATTERNS = MINE_TERMS.map(
  ([terms, plain]) => [new RegExp(`\\b(${terms.join('|').replaceAll(' ', '[\\s-]*')})s?\\b`, 'i'), plain] as const,
)

/** The text, followed by the plain words for the mine terms in it: "Seepage (water leak)". */
export function withPlainWords(text: string) {
  const plain = PATTERNS.filter(([pattern]) => pattern.test(text)).map(([, words]) => words)
  return plain.length ? `${text} (${plain.join(', ')})` : text
}
