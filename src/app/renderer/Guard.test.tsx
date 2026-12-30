// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { Guard } from './Guard'

afterEach(cleanup)

it('puts a message in the place of a part that throws and leaves the others alone', () => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  const Broken = () => {
    throw new Error('bug')
  }
  render(
    <>
      <Guard part="The map">
        <Broken />
      </Guard>
      <Guard part="The assistant">
        <p>still here</p>
      </Guard>
    </>,
  )
  expect(screen.getByRole('alert').textContent).toContain('The map stopped working')
  expect(screen.getByRole('button', { name: 'Reload the interface' })).toBeTruthy()
  expect(screen.getByText('still here')).toBeTruthy()
})
