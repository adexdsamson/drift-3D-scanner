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
  [seepage.text]: [2, 0.2],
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
