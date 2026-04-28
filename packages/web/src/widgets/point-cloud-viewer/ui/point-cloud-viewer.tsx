import * as THREE from 'three'
import { useEffect, useRef, type ReactElement } from 'react'

import { usePointCloudViewerStore } from '../model/use-point-cloud-viewer-store'

export function PointCloudViewer(): ReactElement {
  const scene = usePointCloudViewerStore((state) => state.scene)
  const mountRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (scene === null || mountRef.current === null) {
      return
    }

    if (typeof WebGLRenderingContext === 'undefined') {
      return
    }

    const mountNode = mountRef.current
    const width = mountNode.clientWidth > 0 ? mountNode.clientWidth : 640
    const height = mountNode.clientHeight > 0 ? mountNode.clientHeight : 360

    const renderer = new THREE.WebGLRenderer({ antialias: true })
    renderer.setSize(width, height)
    mountNode.appendChild(renderer.domElement)

    const threeScene = new THREE.Scene()
    const camera = new THREE.PerspectiveCamera(60, width / height, 0.1, 1000)
    camera.position.z = 10

    const positions = new Float32Array(scene.points.length * 3)
    scene.points.forEach((point, index) => {
      const baseIndex = index * 3
      positions[baseIndex] = point.x
      positions[baseIndex + 1] = point.y
      positions[baseIndex + 2] = point.z
    })

    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
    const material = new THREE.PointsMaterial({ color: 0x00a3ff, size: 0.05 })
    const points = new THREE.Points(geometry, material)
    threeScene.add(points)

    renderer.render(threeScene, camera)

    return () => {
      threeScene.remove(points)
      geometry.dispose()
      material.dispose()
      renderer.dispose()
      if (mountNode.contains(renderer.domElement)) {
        mountNode.removeChild(renderer.domElement)
      }
    }
  }, [scene])

  if (scene === null) {
    return (
      <section className="space-y-2 rounded border border-slate-300 p-4">
        <h2>Просмотр облака точек</h2>
        <p>Сцена пока не загружена</p>
      </section>
    )
  }

  return (
    <section className="space-y-2 rounded border border-slate-300 p-4">
      <h2>Просмотр облака точек</h2>
      <p>Формат: {scene.format}</p>
      <p>Точек: {scene.points.length}</p>
      <div ref={mountRef} className="h-[360px] w-full rounded border border-slate-200" />
    </section>
  )
}
