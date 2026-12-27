import { expect, it } from 'vitest'
import { generatePassword } from './generate'

const random = (max: number) => Math.floor(Math.random() * max)

it('generates 20 characters with every kind, different each time', () => {
  const passwords = Array.from({ length: 50 }, () => generatePassword(random))
  for (const password of passwords) {
    expect(password).toHaveLength(20)
    expect(password).toMatch(/[a-z]/)
    expect(password).toMatch(/[A-Z]/)
    expect(password).toMatch(/\d/)
    expect(password).toMatch(/[^a-zA-Z\d]/)
  }
  expect(new Set(passwords).size).toBe(50)
})
