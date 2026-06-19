import { describe, expect, it } from 'vitest'

import { mapAnnotationV1ToCuboids } from './map-annotation-v1-to-cuboids'

describe('mapAnnotationV1ToCuboids', () => {
  it('маппит cuboid-объекты в store-модель', () => {
    const cuboids = mapAnnotationV1ToCuboids({
      objects: [
        {
          id: 'cuboid-1',
          class: { label: 'Авто' },
          shape: {
            type: 'cuboid',
            cuboid: {
              center: { x: 1, y: 2, z: 3 },
              size: { x: 4, y: 5, z: 6 },
              rotation: {
                type: 'euler-xyz-radians',
                eulerXyz: { x: 0.1, y: 0.2, z: 0.3 },
              },
            },
          },
        },
      ],
    })

    expect(cuboids).toEqual([
      {
        id: 'cuboid-1',
        className: 'Авто',
        position: [1, 2, 3],
        rotation: [0.1, 0.2, 0.3],
        scale: [4, 5, 6],
      },
    ])
  })
})
