import { describe, expect, it } from 'vitest'
import { stackColors, type Stack } from '../ipc'
import { giveLook } from './look'

type Look = Pick<Stack, 'color' | 'icon'>

describe('giveLook', () => {
  it('gives 50 stacks looks of their own, neighbours in different colours', () => {
    const stacks: Look[] = []
    for (let i = 0; i < 50; i++) stacks.push(giveLook({} as Look, stacks))
    expect(new Set(stacks.map((s) => `${s.color} ${s.icon}`)).size).toBe(50)
    expect(new Set(stacks.slice(0, 8).map((s) => s.color)).size).toBe(stackColors.length)
    stacks.slice(1).forEach((s, i) => expect(s.color).not.toBe(stacks[i]!.color))
  })

  it('keeps what a stack has and fills in the rest', () => {
    const others: Look[] = [{ color: 'red', icon: 'star' }]
    expect(giveLook({ color: 'red', icon: 'star' }, others)).toEqual(others[0])
    expect(giveLook({ color: 'red' } as Look, others)).toEqual({ color: 'red', icon: 'leaf' })
    expect(giveLook({ icon: 'cup' } as Look, others)).toEqual({ color: 'blue', icon: 'cup' })
  })
})
