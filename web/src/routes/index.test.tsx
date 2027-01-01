// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react'
import { RouterProvider } from 'react-router'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { router } from '.'

vi.mock('@/pages/review/ReviewPage', () => ({
  ReviewPage: () => {
    throw new Error('Secret detail')
  },
}))

beforeEach(() => vi.spyOn(console, 'error').mockImplementation(() => {}))
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

it('shows a plain page, and no stack, when the app breaks', async () => {
  render(<RouterProvider router={router} />)
  expect(await screen.findByRole('heading', { name: 'Something went wrong' })).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Reload the page' })).toBeTruthy()
  expect(screen.queryByText(/Secret detail|Unexpected Application Error/)).toBeNull()
})

it('shows the way home from an address that does not exist', async () => {
  render(<RouterProvider router={router} />)
  await act(() => router.navigate('/nowhere'))
  expect(screen.getByRole('heading', { name: 'This page doesn’t exist' })).toBeTruthy()
  expect(screen.getByRole('link', { name: 'Open Drift' }).getAttribute('href')).toBe('/')
})
