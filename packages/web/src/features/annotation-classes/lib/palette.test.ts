import { describe, expect, it } from 'vitest'

import { CLASS_PALETTE, colorForClassId, pickFreeColor } from './palette'

describe('colorForClassId', () => {
  it('детерминирована: один id — один цвет', () => {
    expect(colorForClassId('car')).toBe(colorForClassId('car'))
    expect(colorForClassId('person-x')).toBe(colorForClassId('person-x'))
  })

  it('возвращает цвет из палитры', () => {
    for (const id of ['car', 'tram', 'sign', 'багги', 'x'.repeat(100)]) {
      expect(CLASS_PALETTE).toContain(colorForClassId(id))
    }
  })
})

describe('pickFreeColor', () => {
  it('отдаёт первый свободный цвет палитры', () => {
    expect(pickFreeColor([], 'a')).toBe(CLASS_PALETTE[0])
    expect(pickFreeColor([CLASS_PALETTE[0] ?? ''], 'a')).toBe(CLASS_PALETTE[1])
  })

  it('игнорирует регистр занятых цветов', () => {
    expect(pickFreeColor(['#3B82F6'], 'a')).toBe(CLASS_PALETTE[1])
  })

  it('при исчерпанной палитре — детерминированный цвет по seed', () => {
    const all = [...CLASS_PALETTE]
    expect(pickFreeColor(all, 'tram')).toBe(colorForClassId('tram'))
  })
})
