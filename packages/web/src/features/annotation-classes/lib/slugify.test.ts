import { describe, expect, it } from 'vitest'

import { slugifyLabel } from './slugify'

describe('slugifyLabel', () => {
  it('нормализует ascii-метки', () => {
    expect(slugifyLabel('Car')).toBe('car')
    expect(slugifyLabel('My Class 2')).toBe('my-class-2')
    expect(slugifyLabel('  --weird__name--  ')).toBe('weird-name')
  })

  it('возвращает null для меток без ascii-букв/цифр', () => {
    expect(slugifyLabel('Автомобиль')).toBeNull()
    expect(slugifyLabel('!!!')).toBeNull()
    expect(slugifyLabel('   ')).toBeNull()
  })

  it('возвращает null для слишком длинного slug', () => {
    expect(slugifyLabel('a'.repeat(65))).toBeNull()
  })
})
