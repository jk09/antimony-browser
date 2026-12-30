import { describe, expect, it } from 'vitest'
import type { Passage } from '../shared/page-scripts'
import { TranslationCache } from './cache'

const part = (id: number, text: string, keep = false) => ({ id, text, keep })

describe('TranslationCache', () => {
  it('knows a passage again by its text and language, whatever its ids', () => {
    const cache = new TranslationCache()
    const passage: Passage = [part(1, 'Run '), part(2, 'x()', true), part(3, ' now')]
    cache.add(
      'Slovak',
      [passage, [part(4, 'One')]],
      [
        { id: 1, text: 'Spusti ' },
        { id: 3, text: ' teraz' },
      ],
    )
    const again: Passage = [part(7, 'Run '), part(8, 'x()', true), part(9, ' now')]
    expect(cache.known('slovak', [again, [part(4, 'One')]])).toEqual({
      texts: [
        { id: 7, text: 'Spusti ' },
        { id: 9, text: ' teraz' },
      ],
      unknown: [[part(4, 'One')]],
    })
    expect(cache.known('German', [again]).unknown).toEqual([again])
  })

  it('knows a passage by its parts when they were translated one by one', () => {
    const cache = new TranslationCache()
    cache.add(
      'Slovak',
      [[part(1, 'One')], [part(2, 'two')]],
      [
        { id: 1, text: 'Jeden' },
        { id: 2, text: 'dva' },
      ],
    )
    const passage: Passage = [part(5, 'One'), part(6, 'two'), part(7, '.')]
    expect(cache.known('Slovak', [passage]).texts.map(({ text }) => text)).toEqual([
      'Jeden',
      'dva',
      '.',
    ])
  })

  it('drops the oldest beyond its size', () => {
    const cache = new TranslationCache(1)
    cache.add(
      'Slovak',
      [[part(1, 'One')], [part(2, 'Two')]],
      [
        { id: 1, text: 'Jeden' },
        { id: 2, text: 'Dva' },
      ],
    )
    expect(cache.known('Slovak', [[part(1, 'One')], [part(2, 'Two')]]).texts).toEqual([
      { id: 2, text: 'Dva' },
    ])
  })
})
