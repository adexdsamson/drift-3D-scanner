// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, expect, it } from 'vitest'
import html from '../index.html?raw'

const MESSAGE = 'Drift couldn’t load. Reload the page.'
const root = () => document.getElementById('root')!

beforeAll(() => {
  const script = new DOMParser().parseFromString(html, 'text/html').querySelector('script:not([src])')
  // Runs it as the page does, before the app.
  new Function(script?.textContent ?? '')()
})
beforeEach(() => (document.body.innerHTML = '<div id="root"></div>'))
afterEach(() => (document.head.innerHTML = ''))

function fail(tag: string, attributes: Record<string, string> = {}) {
  const element = document.createElement(tag)
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value)
  document.head.append(element)
  element.dispatchEvent(new Event('error'))
}

it.each([
  ['script', { type: 'module' }],
  ['link', { rel: 'modulepreload' }],
])('offers a reload when a part of the app can’t be loaded: %s', (tag, attributes) => {
  fail(tag, attributes)
  fail(tag, attributes)
  expect(root().textContent).toContain(MESSAGE)
  expect(root().querySelectorAll('button')).toHaveLength(1)
  expect(root().querySelector('button')!.textContent).toBe('Reload')
})

it('says nothing for a picture, a style sheet or an error in the code', () => {
  fail('img')
  fail('link', { rel: 'stylesheet' })
  window.dispatchEvent(new ErrorEvent('error', { message: 'Some error' }))
  expect(root().childElementCount).toBe(0)
})

it('leaves the app alone when it is already on the page', () => {
  root().innerHTML = '<p>The app</p>'
  fail('link', { rel: 'modulepreload' })
  expect(root().innerHTML).toBe('<p>The app</p>')
})
