import { expect, it } from 'vitest'
import type { Comment } from '@/types/comment'
import { rank } from './search'

const comment = (number: number, text: string, ...replies: string[]) =>
  ({
    id: `c${number}`,
    number,
    text,
    replies: replies.map((reply, i) => ({ id: `r${i}`, text: reply })),
  }) as Comment

const rock = comment(1, 'Loose rock in the roof')
const seepage = comment(2, 'Seepage on the east wall')
const rubble = comment(3, 'Rubble at the junction', 'Water under it')
const all = [rock, seepage, rubble]

/** Stands in for the model. Not unit length, because only the direction may count. */
const VECTORS: Record<string, number[]> = {
  'water leaking': [1, 0],
  [rock.text]: [0, 9],
  [`${seepage.text} (water leak)`]: [2, 0.2],
  [rubble.text]: [1, 8],
  'Water under it': [5, 2],
}
const fakeEmbed = async (texts: string[]) => texts.map((text) => VECTORS[text])

it.each(['', '  '])('gives every comment for an empty query: "%s"', async (query) => {
  const noEmbed = () => Promise.reject(new Error('not needed'))
  expect(await rank(query, all)).toEqual(all)
  expect(await rank(query, all, noEmbed)).toEqual(all)
})

it('matches words only without a model', async () => {
  expect(await rank(' ROOF ', all)).toEqual([rock])
  expect(await rank('roof loose', all)).toEqual([rock])
  expect(await rank('roof water', all)).toEqual([])
  expect(await rank('water', all)).toEqual([rubble]) // in a reply
})

it('puts the closest in meaning first, by its text or its best reply', async () => {
  expect(await rank(' water leaking ', all, fakeEmbed)).toEqual([seepage, rubble, rock])
  expect(all).toEqual([rock, seepage, rubble])
})

it('keeps the order of comments that are equally close', async () => {
  expect(await rank('x', all, async (texts) => texts.map(() => [0, 0]))).toEqual(all)
})

it('passes on that the model failed', async () => {
  await expect(rank('x', all, () => Promise.reject(new Error('offline')))).rejects.toThrow('offline')
})

/** What `embed` is given for these comments. */
async function embedded(query: string, comments: Comment[]) {
  let given: string[] = []
  await rank(query, comments, async (texts) => {
    given = texts
    return texts.map(() => [1])
  })
  return given
}

it('gives the model plain words after mine terms in comments and replies, not in the query', async () => {
  const wet = comment(1, 'Seepage on the east wall', 'SPALLING near the sump')
  const before = structuredClone(wet)
  expect(await embedded('seepage', [wet])).toEqual([
    'seepage',
    'Seepage on the east wall (water leak)',
    'SPALLING near the sump (rock breaking off in flakes, drainage pit)',
  ])
  expect(wet).toEqual(before)
})

it.each([
  ['seeping', 'water leak'],
  ['spalled', 'rock breaking off in flakes'],
  ['Shotcrete', 'sprayed concrete'],
  ['rockbolt', 'steel anchor bolt'],
  ['rockbolts', 'steel anchor bolt'],
  ['rock bolt', 'steel anchor bolt'],
  ['rock bolts', 'steel anchor bolt'],
  ['rockfall', 'rock collapse'],
  ['rockfalls', 'rock collapse'],
  ['rock fall', 'rock collapse'],
  ['rock falls', 'rock collapse'],
  ['floor heave', 'floor bulging upwards'],
  ['misfire', 'unexploded blast'],
  ['misfired', 'unexploded blast'],
  ['misfires', 'unexploded blast'],
  ['methane', 'explosive gas'],
  ['crosscut', 'connecting tunnel'],
  ['drift', 'tunnel'],
  ['haulage road', 'truck road'],
  ['ventilation', 'fresh air supply'],
  ['sumps', 'drainage pit'],
  ['drifts', 'tunnel'],
  ['crosscuts', 'connecting tunnel'],
  ['cross-cut', 'connecting tunnel'],
  ['Cross-cuts', 'connecting tunnel'],
  ['cross cut', 'connecting tunnel'],
  ['rock-bolts', 'steel anchor bolt'],
  ['rock  bolt', 'steel anchor bolt'],
  ['rock\nfall', 'rock collapse'],
  ['floor \n heave', 'floor bulging upwards'],
  ['haulage roads', 'truck road'],
])('knows the mine term "%s"', async (term, plain) => {
  const text = `Check the ${term}.`
  expect((await embedded('x', [comment(1, text)]))[1]).toBe(`${text} (${plain})`)
})

it('matches whole words only', async () => {
  const text = 'A drifting sumpter saw adrift crosscutters, bedrock falls and rock, bolts'
  expect((await embedded('x', [comment(1, text)]))[1]).toBe(text)
})

it('adds the plain words once, however often the term is there', async () => {
  const text = 'Seepage, more seepage, still seeping'
  expect((await embedded('x', [comment(1, text)]))[1]).toBe(`${text} (water leak)`)
  expect((await embedded('x', [comment(1, text)]))[1]).toBe(`${text} (water leak)`)
})

it('does not use the mine terms to match words', async () => {
  const wet = comment(1, 'Seepage on the east wall')
  expect(await rank('water', [wet])).toEqual([])
  expect(await rank('leak', [wet])).toEqual([])
})
