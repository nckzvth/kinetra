import { describe, expect, it } from 'vitest'
import { parseProgramInput } from './ProgramShare'

describe('parseProgramInput', () => {
  const code = 'xVPLbtswEPwXnWWAFEU9cnSu0zYwmg9IcwqC2FpbtJs2Uz9EH9h4j-_5'
  it('finds the code in a link, a message, or on its own', () => {
    expect(parseProgramInput(`https://nckzvth.github.io/kinetra/?program=${code}`)).toBe(code)
    expect(parseProgramInput(`Try this https://nckzvth.github.io/kinetra/?program=${code} 💪`)).toBe(code)
    expect(parseProgramInput(code)).toBe(code)
  })
  it('ignores anything else', () => {
    expect(parseProgramInput('')).toBeNull()
    expect(parseProgramInput('hello there')).toBeNull()
    expect(parseProgramInput('https://example.com/?invite=sam')).toBeNull()
  })
})
