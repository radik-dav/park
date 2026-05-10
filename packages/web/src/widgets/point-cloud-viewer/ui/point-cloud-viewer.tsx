import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { useEffect, useRef, type ReactElement } from 'react'

import { buildVertexColorsFromPositions } from '../lib/build-vertex-colors-from-z'
import { usePointCloudViewerStore } from '../model/use-point-cloud-viewer-store'

function fitCameraToSphere(
  camera: THREE.PerspectiveCamera,
  controls: OrbitControls,
  center: THREE.Vector3,
  radius: number
): void {
  const safeRadius = Math.max(radius, 1e-6)
  const fovRadians = THREE.MathUtils.degToRad(camera.fov)
  const distance = safeRadius / Math.sin(fovRadians / 2)
  controls.target.copy(center)
  camera.position.copy(center.clone().add(new THREE.Vector3(0, distance * 0.35, distance)))
  camera.near = Math.max(safeRadius / 512, 0.001)
  camera.far = Math.max(safeRadius * 64, camera.near * 10)
  camera.updateProjectionMatrix()
  controls.update()
}

export function PointCloudViewer(): ReactElement {
  const sceneData = usePointCloudViewerStore((state) => state.scene)
  const mountRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (sceneData === null || mountRef.current === null) {
      return
    }

    if (typeof WebGLRenderingContext === 'undefined') {
      return
    }

    const mountNode = mountRef.current

    const getSize = (): { width: number; height: number } => {
      const width = mountNode.clientWidth > 0 ? mountNode.clientWidth : 640
      const height = mountNode.clientHeight > 0 ? mountNode.clientHeight : 360
      return { width, height }
    }

    let { width, height } = getSize()

    const renderer = new THREE.WebGLRenderer({
      antialias: false,
      powerPreference: 'high-performance',
    })
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    renderer.setSize(width, height)
    mountNode.appendChild(renderer.domElement)

    const threeScene = new THREE.Scene()
    threeScene.background = new THREE.Color(0x0f1115)

    const camera = new THREE.PerspectiveCamera(55, width / height, 0.001, 1e9)
    const controls = new OrbitControls(camera, renderer.domElement)
    controls.enableDamping = true
    controls.dampingFactor = 0.06
    controls.rotateSpeed = 0.85
    controls.panSpeed = 0.8
    controls.zoomSpeed = 1.1
    controls.screenSpacePanning = true

    const ambientLight = new THREE.AmbientLight(0xffffff, 0.45)
    threeScene.add(ambientLight)

    const hemisphere = new THREE.HemisphereLight(0xc8d8ff, 0x302020, 0.35)
    threeScene.add(hemisphere)

    const directionalLight = new THREE.DirectionalLight(0xffffff, 0.55)
    directionalLight.position.set(8, 12, 6)
    threeScene.add(directionalLight)

    const positions = new Float32Array(sceneData.points.length * 3)
    sceneData.points.forEach((point, index) => {
      const baseIndex = index * 3
      positions[baseIndex] = point.x
      positions[baseIndex + 1] = point.y
      positions[baseIndex + 2] = point.z
    })

    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
    const colors = buildVertexColorsFromPositions(positions)
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3))

    const pointPixelSize =
      positions.length >= 900_000 ? 1.25 : positions.length >= 100_000 ? 1.5 : 2

    const material = new THREE.PointsMaterial({
      size: pointPixelSize,
      vertexColors: true,
      sizeAttenuation: true,
      depthWrite: false,
      transparent: true,
      opacity: 1,
    })
    const points = new THREE.Points(geometry, material)
    threeScene.add(points)

    geometry.computeBoundingSphere()
    const sphere = geometry.boundingSphere
    if (sphere !== null) {
      fitCameraToSphere(camera, controls, sphere.center, sphere.radius)
    }

    let animationFrameId = 0
    const animate = (): void => {
      animationFrameId = requestAnimationFrame(animate)
      controls.update()
      renderer.render(threeScene, camera)
    }
    animate()

    const resizeObserver = new ResizeObserver(() => {
      ;({ width, height } = getSize())
      camera.aspect = width / height
      camera.updateProjectionMatrix()
      renderer.setSize(width, height)
    })
    resizeObserver.observe(mountNode)

    return () => {
      cancelAnimationFrame(animationFrameId)
      resizeObserver.disconnect()
      controls.dispose()
      threeScene.remove(points)
      geometry.dispose()
      material.dispose()
      renderer.dispose()
      if (mountNode.contains(renderer.domElement)) {
        mountNode.removeChild(renderer.domElement)
      }
    }
  }, [sceneData])

  if (sceneData === null) {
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
      <p>Формат: {sceneData.format}</p>
      <p>Точек: {sceneData.points.length}</p>
      <p className="text-sm text-slate-600">
        Вращение — левая кнопка мыши, панорамирование — правая, масштаб — колёсико.
      </p>
      <div
        ref={mountRef}
        className="h-[min(55vh,480px)] w-full min-h-[280px] rounded border border-slate-200"
      />
    </section>
  )
}
