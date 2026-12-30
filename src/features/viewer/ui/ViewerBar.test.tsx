// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { fakeApi } from '../../../app/renderer/fake-api'
import { defaultSettings, type ViewerMode } from '../ipc'
import { ViewerBar } from './ViewerBar'
import { ViewerButton } from './ViewerButton'

afterEach(cleanup)

async function show(mode: ViewerMode, settings = defaultSettings) {
  const fake = fakeApi()
  render(
    <>
      <ViewerButton />
      <ViewerBar />
    </>,
  )
  await act(async () => fake.emit.viewer({ mode, settings }))
  return fake.api.viewer
}
const bar = () => screen.queryByRole('region', { name: 'Viewer settings' })

describe('the viewer’s controls', () => {
  it('has a button for any page, and the bar only while the viewer is on', async () => {
    const api = await show('off')
    expect(bar()).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Viewer mode', pressed: false }))
    expect(api.toggle).toHaveBeenCalledOnce()
    cleanup()
    await show('none')
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('changes font, size, background and column width', async () => {
    const { update } = await show('on')
    fireEvent.change(screen.getByRole('combobox', { name: 'Font' }), { target: { value: 'mono' } })
    expect(update).toHaveBeenLastCalledWith({ font: 'mono' })
    fireEvent.click(screen.getByRole('button', { name: 'Larger text' }))
    expect(update).toHaveBeenLastCalledWith({ size: 19 })
    fireEvent.click(screen.getByRole('button', { name: 'Dark' }))
    expect(update).toHaveBeenLastCalledWith({ background: '#22252a' })
    fireEvent.change(screen.getByLabelText('Other background colour'), {
      target: { value: '#123456' },
    })
    expect(update).toHaveBeenLastCalledWith({ background: '#123456' })
    fireEvent.change(screen.getByRole('slider', { name: 'Width' }), { target: { value: '90' } })
    expect(update).toHaveBeenLastCalledWith({ width: 90 })
  })

  it('stops at the limits and goes back to the defaults', async () => {
    const { update } = await show('on', { ...defaultSettings, size: 32 })
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Larger text' }).disabled).toBe(
      true,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Reset' }))
    expect(update).toHaveBeenLastCalledWith(defaultSettings)
  })

  it('says when the page has nothing to simplify', async () => {
    await show('empty')
    expect(screen.getByRole('status').textContent).toContain('Nothing to simplify')
  })
})
