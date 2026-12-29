import { describe, expect, it } from 'vitest'
import { parseTopics, TOPIC_TEXT_LIMIT, topicPrompt, topicTerms, type TopicSource } from './topics'

const page = (overrides: Partial<TopicSource> = {}): TopicSource => ({
  id: 1,
  url: 'https://example.com/secret-path',
  title: 'Lhotse',
  description: null,
  text: 'A mountain.',
  textHash: 'h',
  ...overrides,
})

describe('topicTerms', () => {
  it('keeps the most used words, without filler words, the same every time', () => {
    const text = 'The route and the Mountain. A mountain route, mountain; 1984 is on it.'
    expect(topicTerms(text)).toBe('mountain route')
    expect(topicTerms(text)).toBe(topicTerms(text))
  })

  it('counts a word with and without accents once and keeps at most 60', () => {
    expect(topicTerms('Tatranské tatranske chaty')).toBe('tatranské chaty')
    const many = Array.from(
      { length: 90 },
      (_, i) => `word${String.fromCharCode(97 + (i % 26))}${i}`,
    )
    expect(topicTerms(many.join(' ')).split(' ')).toHaveLength(60)
  })
})

describe('topic requests', () => {
  it('send titles and the start of the text as untrusted data, never addresses', () => {
    const prompt = topicPrompt([page({ text: 'x'.repeat(TOPIC_TEXT_LIMIT + 50) }), page()])
    expect(prompt).toContain('<untrusted_page number="1">\nTitle: Lhotse')
    expect(/x+/.exec(prompt.split('Lhotse')[1]!)![0]).toHaveLength(TOPIC_TEXT_LIMIT)
    expect(prompt).not.toContain('secret-path')
  })

  it('read numbered lines and ignore the rest', () => {
    const answer = 'Here you go:\n1: climbing, Nepal\n2) maps\n2: again\n9: unknown'
    expect([...parseTopics(answer, 2)]).toEqual([
      [1, 'climbing, Nepal'],
      [2, 'maps'],
    ])
  })
})
