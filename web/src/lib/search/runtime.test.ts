import { expect, it } from 'vitest'
import transformers from '../../../node_modules/@huggingface/transformers/package.json'
import ours from '../../../package.json'

// `overrides` swaps the Node runtime, which this app does not use, for a small package of the same version.
it('replaces onnxruntime-node with the version that transformers asks for', () => {
  const swapped = ours.overrides['@huggingface/transformers']['onnxruntime-node']
  expect(swapped, 'after an update of transformers, change overrides in package.json').toBe(
    `npm:onnxruntime-common@${transformers.dependencies['onnxruntime-node']}`,
  )
})
