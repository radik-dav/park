import type { PointCloudLodNode } from '@/entities/point-cloud'
import * as THREE from 'three'
import { describe, expect, it, vi } from 'vitest'

import { createMeasurePickPoints } from './create-measure-pick-points'
import { projectedMeasurePoint, resolveMeasureHit } from './resolve-measure-hit'

function makeNode(): PointCloudLodNode {
  return {
    center: [0, 0, -5],
    halfSize: 10,
    offset: 0,
    pointCount: 1,
    renderPointCount: 1,
    subtreePointCount: 1,
    children: [],
  }
}

function makeRaycaster(): THREE.Raycaster {
  const raycaster = new THREE.Raycaster(new THREE.Vector3(), new THREE.Vector3(0, 0, -1), 0.1, 100)
  raycaster.params.Points.threshold = 0.1
  return raycaster
}

function makePoints(positions: Float32Array): THREE.Points {
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  return new THREE.Points(geometry, new THREE.PointsMaterial())
}

describe('resolveMeasureHit', () => {
  it('progressive возвращает projected point и не вызывает raycast скрытого объекта', () => {
    const pickPoints = makePoints(new Float32Array([0, 0, -5]))
    const raycastSpy = vi.spyOn(pickPoints, 'raycast')

    const hit = resolveMeasureHit({
      mode: 'progressive',
      raycaster: makeRaycaster(),
      pickPoints,
      nodes: [makeNode()],
      positions: new Float32Array([0, 0, -5]),
    })

    expect(hit?.point.z).toBeCloseTo(-5)
    expect(raycastSpy).not.toHaveBeenCalled()
  })

  it('legacy вызывает raycast скрытого полного объекта и возвращает первый hit', () => {
    const pickPoints = makePoints(new Float32Array([0, 0, -5, 0, 0, -2]))
    pickPoints.visible = false
    const raycastSpy = vi.spyOn(pickPoints, 'raycast')

    const hit = resolveMeasureHit({
      mode: 'legacy-overview',
      raycaster: makeRaycaster(),
      pickPoints,
      nodes: [],
      positions: new Float32Array(),
    })

    expect(hit?.point.z).toBeCloseTo(-2)
    expect(raycastSpy).toHaveBeenCalledOnce()
  })

  it('full использует видимые полные точки', () => {
    const pickPoints = makePoints(new Float32Array([0, 0, -5]))

    const hit = resolveMeasureHit({
      mode: 'full',
      raycaster: makeRaycaster(),
      pickPoints,
      nodes: [],
      positions: new Float32Array(),
    })

    expect(pickPoints.visible).toBe(true)
    expect(hit?.point.z).toBeCloseTo(-5)
  })

  it('проецирует hit в координаты измерения и сохраняет null', () => {
    expect(projectedMeasurePoint(null)).toBeNull()
    expect(
      projectedMeasurePoint({
        point: new THREE.Vector3(1, 2, 3),
        sourcePoint: new THREE.Vector3(1, 2, 3),
        sourceIndex: 0,
        distance: 3,
        distanceToRay: 0,
      })
    ).toEqual([1, 2, 3])
  })
})

describe('createMeasurePickPoints', () => {
  it('не добавляет в progressive scene скрытый объект с полными позициями', () => {
    const scene = new THREE.Scene()
    const positions = new Float32Array([0, 0, -5, 1, 0, -5])
    const pickPoints = createMeasurePickPoints('progressive', positions)
    if (pickPoints !== null) scene.add(pickPoints)

    expect(pickPoints).toBeNull()
    expect(
      scene.children.some(
        (child) =>
          !child.visible &&
          child.type === 'Points' &&
          (child as THREE.Points).geometry.getAttribute('position').count === positions.length / 3
      )
    ).toBe(false)
  })

  it('сохраняет скрытый полный pick-объект для legacy overview', () => {
    const positions = new Float32Array([0, 0, -5, 1, 0, -5])
    const pickPoints = createMeasurePickPoints('legacy-overview', positions)

    expect(pickPoints).not.toBeNull()
    expect(pickPoints?.visible).toBe(false)
    expect(pickPoints?.geometry.getAttribute('position').count).toBe(positions.length / 3)
    expect(pickPoints?.geometry.getAttribute('position').array).toBe(positions)
  })
})
