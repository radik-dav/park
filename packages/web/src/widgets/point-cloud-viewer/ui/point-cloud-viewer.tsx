import type { CuboidAnnotation } from '@/entities/cuboid-annotation'
import { findClassById, useAnnotationClassesStore } from '@/features/annotation-classes'
import { computePresetCameraPosition, useCameraPresetsStore } from '@/features/camera-presets'
import { formatDistance, useMeasureDistanceStore } from '@/features/measure-distance'
import { publishPointCloudViewerMetrics } from '@/shared/perf/point-cloud-perf-debug'
import { useCuboidAnnotationStore } from '@/widgets/cuboid-annotation'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { TransformControls } from 'three/examples/jsm/controls/TransformControls.js'
import { useEffect, useRef, type ReactElement } from 'react'

import { buildLodView } from '../lib/build-lod-view'
import {
  buildVertexColorsFromPositions,
  readPositionsZRange,
} from '../lib/build-vertex-colors-from-z'
import { computePointWorldSize } from '../lib/compute-point-world-size'
import { createCirclePointTexture } from '../lib/create-circle-point-texture'
import { PointCloudLodController } from '../lib/point-cloud-lod-controller'
import { usePointCloudViewerStore } from '../model/use-point-cloud-viewer-store'

const EDGE_COLOR_SELECTED = 0x22d3ee
const EDGE_COLOR_REST = 0x64748b
const TAP_MOVE_THRESHOLD_PX = 6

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

interface CuboidGroupPayload {
  group: THREE.Group
  hitSurface: THREE.Mesh
  edgeLines: THREE.LineSegments
}

function applyCuboidToGroup(payload: CuboidGroupPayload, data: CuboidAnnotation): void {
  const group = payload.group
  group.position.set(data.position[0], data.position[1], data.position[2])
  group.rotation.set(data.rotation[0], data.rotation[1], data.rotation[2])
  group.scale.set(data.scale[0], data.scale[1], data.scale[2])
}

function readCuboidFromGroup(groupNode: THREE.Object3D): Omit<CuboidAnnotation, 'classId' | 'id'> {
  return {
    position: [groupNode.position.x, groupNode.position.y, groupNode.position.z],
    rotation: [groupNode.rotation.x, groupNode.rotation.y, groupNode.rotation.z],
    scale: [groupNode.scale.x, groupNode.scale.y, groupNode.scale.z],
  }
}

function createCuboidGroupPayload(id: string): CuboidGroupPayload {
  const group = new THREE.Group()
  group.name = `cuboid-${id}`
  group.userData['cuboidId'] = id

  const boxGeom = new THREE.BoxGeometry(1, 1, 1)
  const invisibleSurface = new THREE.Mesh(
    boxGeom,
    new THREE.MeshBasicMaterial({
      transparent: true,
      opacity: 0,
      depthWrite: false,
    })
  )
  invisibleSurface.name = `cuboid-hit-${id}`
  invisibleSurface.userData['cuboidId'] = id

  const edgeGeomWireframe = new THREE.EdgesGeometry(boxGeom)
  const edgeStrokeMaterialOutline = new THREE.LineBasicMaterial({ color: EDGE_COLOR_REST })
  const edgeLines = new THREE.LineSegments(edgeGeomWireframe, edgeStrokeMaterialOutline)
  edgeLines.name = `cuboid-edges-${id}`

  group.add(invisibleSurface)
  group.add(edgeLines)

  return { group, hitSurface: invisibleSurface, edgeLines }
}

function disposeCuboidPayload(payload: CuboidGroupPayload): void {
  payload.group.remove(payload.hitSurface)
  payload.group.remove(payload.edgeLines)

  const hitSolidGeometryCarrier = payload.hitSurface.geometry
  hitSolidGeometryCarrier.dispose()

  const hitSurfaceMaterialCarrier = payload.hitSurface.material
  if (hitSurfaceMaterialCarrier instanceof THREE.Material) {
    hitSurfaceMaterialCarrier.dispose()
  }

  const edgeWireframeGeomCarrier = payload.edgeLines.geometry
  edgeWireframeGeomCarrier.dispose()

  const strokedOutlineMaterialCarrier = payload.edgeLines.material
  if (strokedOutlineMaterialCarrier instanceof THREE.Material) {
    strokedOutlineMaterialCarrier.dispose()
  }
}

function detachTransformControls(controlInstance: TransformControls): void {
  controlInstance.detach()
}

export function PointCloudViewer(): ReactElement {
  const sceneData = usePointCloudViewerStore((state) => state.scene)
  const mountRef = useRef<HTMLDivElement>(null)
  const measureLabelRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (sceneData?.kind !== 'point_cloud' || mountRef.current === null) {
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

    // Бинарный контракт (ADR-022): позиции уже Float32Array интерлива x,y,z —
    // отдаём в GPU без промежуточного копирования.
    // Обзорный LOD (ADR-023): на сценах больше бюджета рендерим октри-выборку,
    // пикинг/измерение — по полным данным (скрытый объект ниже).
    const lodView = buildLodView(sceneData)
    const positions = lodView.renderPositions

    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
    const colors = buildVertexColorsFromPositions(positions)
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3))
    geometry.computeBoundingSphere()

    // sizeAttenuation: true → size в мировых единицах, поэтому размер
    // вычисляем от масштаба сцены, иначе точки сливаются в «кашу».
    // При активном LOD точек меньше — компенсируем размер (pointSizeScale),
    // иначе прореженная сцена выглядит дырявой.
    const boundingRadius = geometry.boundingSphere?.radius ?? 0
    const basePointSize = computePointWorldSize(boundingRadius)
    const circlePointTexture = createCirclePointTexture()

    const material = new THREE.PointsMaterial({
      size: basePointSize * lodView.pointSizeScale,
      vertexColors: true,
      sizeAttenuation: true,
      map: circlePointTexture,
      alphaTest: 0.5,
      depthWrite: false,
      transparent: true,
      opacity: 1,
    })
    const points = new THREE.Points(geometry, material)
    threeScene.add(points)

    // Пикинг/измерение по полным данным (ADR-023): при активном LOD raycast
    // по рендер-объекту бил бы по прореженному облаку, поэтому в сцену
    // добавляется скрытый THREE.Points с полными позициями. Рендер-проход его
    // пропускает (visible = false), intersectObject работает.
    let pickPoints = points
    let pickGeometry: THREE.BufferGeometry | null = null
    let pickMaterial: THREE.PointsMaterial | null = null
    if (lodView.isOverviewLod) {
      pickGeometry = new THREE.BufferGeometry()
      pickGeometry.setAttribute('position', new THREE.BufferAttribute(lodView.pickPositions, 3))
      pickGeometry.computeBoundingSphere()
      pickMaterial = new THREE.PointsMaterial()
      const hiddenPickPoints = new THREE.Points(pickGeometry, pickMaterial)
      hiddenPickPoints.visible = false
      threeScene.add(hiddenPickPoints)
      pickPoints = hiddenPickPoints
    }

    const sphereForCamera = geometry.boundingSphere
    if (sphereForCamera !== null) {
      fitCameraToSphere(camera, controls, sphereForCamera.center, sphereForCamera.radius)
    }

    const lodNodes = sceneData.lodNodes
    const lodController =
      lodView.mode === 'progressive' && lodNodes !== undefined
        ? new PointCloudLodController({
            scene: threeScene,
            camera,
            nodes: lodNodes,
            positions: sceneData.positions,
            overview: points,
            zRange: readPositionsZRange(positions),
            basePointSize,
            texture: circlePointTexture,
          })
        : null

    const cuboidsLayer = new THREE.Group()
    cuboidsLayer.name = 'cuboid-annotations-root'
    threeScene.add(cuboidsLayer)

    const transformControls = new TransformControls(camera, renderer.domElement)
    transformControls.setSpace('world')
    const transformOverlayAsObject3d = transformControls as unknown as THREE.Object3D
    threeScene.add(transformOverlayAsObject3d)

    const cuboidsMap = new Map<string, CuboidGroupPayload>()
    const raycaster = new THREE.Raycaster()
    // Измерение расстояний (issue #57): попадание по точкам облака с
    // масштабно-адаптивным порогом.
    raycaster.params.Points.threshold = Math.max(boundingRadius / 100, 1e-3)
    const pointerNdc = new THREE.Vector2()
    let transformDraggingFlag = false

    // Слой измерения: линия + маркеры на концах, перестраивается по стору.
    const measureLayer = new THREE.Group()
    measureLayer.name = 'measure-distance-root'
    threeScene.add(measureLayer)
    const measureAccentColor = 0x22d3ee
    const measureMarkerRadius = Math.max(boundingRadius / 200, 1e-3)
    const measureLabelNode = measureLabelRef.current

    const measureDisposables: { dispose: () => void }[] = []

    const clearMeasureLayer = (): void => {
      for (const child of [...measureLayer.children]) {
        measureLayer.remove(child)
      }
      for (const disposable of measureDisposables.splice(0)) {
        disposable.dispose()
      }
    }

    const syncMeasureVisualization = (): void => {
      const measureState = useMeasureDistanceStore.getState()
      renderer.domElement.style.cursor = measureState.isActive ? 'crosshair' : ''

      clearMeasureLayer()
      if (!measureState.isActive || measureState.pointA === null) {
        return
      }

      const pointA = new THREE.Vector3(...measureState.pointA)
      const markerGeometryA = new THREE.SphereGeometry(measureMarkerRadius, 12, 8)
      const markerMaterialA = new THREE.MeshBasicMaterial({ color: measureAccentColor })
      measureDisposables.push(markerGeometryA, markerMaterialA)
      const markerA = new THREE.Mesh(markerGeometryA, markerMaterialA)
      markerA.position.copy(pointA)
      measureLayer.add(markerA)

      if (measureState.pointB === null) {
        return
      }
      const pointB = new THREE.Vector3(...measureState.pointB)
      const markerGeometryB = new THREE.SphereGeometry(measureMarkerRadius, 12, 8)
      const markerMaterialB = new THREE.MeshBasicMaterial({ color: measureAccentColor })
      measureDisposables.push(markerGeometryB, markerMaterialB)
      const markerB = new THREE.Mesh(markerGeometryB, markerMaterialB)
      markerB.position.copy(pointB)
      measureLayer.add(markerB)

      const lineGeometry = new THREE.BufferGeometry().setFromPoints([pointA, pointB])
      const lineMaterial = new THREE.LineBasicMaterial({
        color: measureAccentColor,
        depthTest: false,
      })
      measureDisposables.push(lineGeometry, lineMaterial)
      const line = new THREE.Line(lineGeometry, lineMaterial)
      line.renderOrder = 1
      measureLayer.add(line)
    }
    syncMeasureVisualization()

    transformControls.addEventListener('dragging-changed', (evtSignalDragging: unknown): void => {
      const unwrapDraggingBoolUnknown = evtSignalDragging as { value?: boolean }
      transformDraggingFlag = unwrapDraggingBoolUnknown.value === true
      controls.enabled = !transformDraggingFlag
    })

    const syncStoreFromThreeGroup = (id: string, groupParent: THREE.Object3D): void => {
      const extracted = readCuboidFromGroup(groupParent)
      useCuboidAnnotationStore.getState().updateCuboidTransform(id, extracted)
    }

    transformControls.addEventListener('change', (): void => {
      const attachment = transformControls.object
      if (!(attachment instanceof THREE.Group) || attachment.userData['cuboidId'] === undefined)
        return
      const cuboidIdentification = attachment.userData['cuboidId'] as string
      syncStoreFromThreeGroup(cuboidIdentification, attachment)
    })

    const pickMeshes: THREE.Object3D[] = []

    const reconcileVisualization = (): void => {
      const widgetStateCuboids = useCuboidAnnotationStore.getState().cuboids
      const selectedCuboidIdentification = useCuboidAnnotationStore.getState().selectedId
      const controlModeApplied = useCuboidAnnotationStore.getState().transformMode

      transformControls.setMode(controlModeApplied)

      const activeIdentifierSet = new Set(widgetStateCuboids.map((cuboidAnnot) => cuboidAnnot.id))
      for (const existingIdent of [...cuboidsMap.keys()]) {
        if (!activeIdentifierSet.has(existingIdent)) {
          const disposablePayloadRemoval = cuboidsMap.get(existingIdent)
          if (disposablePayloadRemoval !== undefined) {
            cuboidsLayer.remove(disposablePayloadRemoval.group)
            disposeCuboidPayload(disposablePayloadRemoval)
            cuboidsMap.delete(existingIdent)
          }
        }
      }

      pickMeshes.length = 0

      for (const widgetCuboidAnnot of widgetStateCuboids) {
        let visualizationPayloadStored = cuboidsMap.get(widgetCuboidAnnot.id)
        if (visualizationPayloadStored === undefined) {
          visualizationPayloadStored = createCuboidGroupPayload(widgetCuboidAnnot.id)
          cuboidsLayer.add(visualizationPayloadStored.group)
          cuboidsMap.set(widgetCuboidAnnot.id, visualizationPayloadStored)
        }
        applyCuboidToGroup(visualizationPayloadStored, widgetCuboidAnnot)
        visualizationPayloadStored.group.updateMatrixWorld(true)

        const strokedOutlineEdgeMaterialVisualization =
          visualizationPayloadStored.edgeLines.material
        if (strokedOutlineEdgeMaterialVisualization instanceof THREE.LineBasicMaterial) {
          if (widgetCuboidAnnot.id === selectedCuboidIdentification) {
            strokedOutlineEdgeMaterialVisualization.color.setHex(EDGE_COLOR_SELECTED)
          } else {
            // Рёбра невыделенного кубоида — цвет класса; неизвестный класс — нейтральный.
            const classDefinition = findClassById(
              useAnnotationClassesStore.getState().classes,
              widgetCuboidAnnot.classId
            )
            if (classDefinition !== undefined) {
              strokedOutlineEdgeMaterialVisualization.color.set(classDefinition.color)
            } else {
              strokedOutlineEdgeMaterialVisualization.color.setHex(EDGE_COLOR_REST)
            }
          }
          strokedOutlineEdgeMaterialVisualization.needsUpdate = true
        }
        pickMeshes.push(visualizationPayloadStored.hitSurface)
      }

      if (selectedCuboidIdentification !== null) {
        const selectedPayloadVisualization = cuboidsMap.get(selectedCuboidIdentification)
        if (
          selectedPayloadVisualization !== undefined &&
          transformControls.object !== selectedPayloadVisualization.group
        ) {
          transformControls.attach(selectedPayloadVisualization.group)
        }
      } else {
        detachTransformControls(transformControls)
      }
    }

    reconcileVisualization()

    const unsubscribeAnnotations = useCuboidAnnotationStore.subscribe(() => {
      reconcileVisualization()
    })
    // Смена цвета/label класса — тоже повод перекрасить рёбра.
    const unsubscribeClasses = useAnnotationClassesStore.subscribe(() => {
      reconcileVisualization()
    })

    // Пресеты камеры (issue #56): команда из features, применяем к локальным
    // camera/controls, сохраняя дистанцию до цели.
    const unsubscribeCameraPresets = useCameraPresetsStore.subscribe((state) => {
      const pending = state.pendingPreset
      if (pending === null) {
        return
      }
      const target = controls.target
      const distance = Math.max(camera.position.distanceTo(target), 1e-6)
      const [px, py, pz] = computePresetCameraPosition(
        pending.preset,
        [target.x, target.y, target.z],
        distance
      )
      camera.position.set(px, py, pz)
      camera.lookAt(target)
      controls.update()
      useCameraPresetsStore.getState().consumeCameraPreset(pending.seq)
    })

    const unsubscribeMeasureDistance = useMeasureDistanceStore.subscribe(() => {
      syncMeasureVisualization()
    })

    let animationFrameLoopIdVal = 0
    const projectedMeasureMidpoint = new THREE.Vector3()
    const renderAnimationLoopIteration = (): void => {
      animationFrameLoopIdVal = requestAnimationFrame(renderAnimationLoopIteration)
      controls.update()
      lodController?.update(height)
      renderer.render(threeScene, camera)
      lodController?.notifyOverviewRendered()
      if (lodController === null) {
        publishPointCloudViewerMetrics({
          renderedPointCount: geometry.getAttribute('position').count,
          visibleChunkCount: 1,
          gpuChunkBytes: positions.byteLength + colors.byteLength,
        })
      }

      // HTML-подпись измерения у середины линии (проекция каждый кадр).
      if (measureLabelNode !== null) {
        const measureState = useMeasureDistanceStore.getState()
        const { isActive, pointA, pointB } = measureState
        if (isActive && pointA !== null && pointB !== null) {
          projectedMeasureMidpoint
            .set(
              (pointA[0] + pointB[0]) / 2,
              (pointA[1] + pointB[1]) / 2,
              (pointA[2] + pointB[2]) / 2
            )
            .project(camera)
          const screenX = ((projectedMeasureMidpoint.x + 1) / 2) * width
          const screenY = ((1 - projectedMeasureMidpoint.y) / 2) * height
          const distance = Math.hypot(
            pointB[0] - pointA[0],
            pointB[1] - pointA[1],
            pointB[2] - pointA[2]
          )
          measureLabelNode.style.display = ''
          measureLabelNode.style.left = `${String(screenX)}px`
          measureLabelNode.style.top = `${String(screenY)}px`
          measureLabelNode.textContent = formatDistance(distance)
        } else {
          measureLabelNode.style.display = 'none'
        }
      }
    }
    renderAnimationLoopIteration()

    const resizeObserverWatching = new ResizeObserver(() => {
      ;({ width, height } = getSize())
      camera.aspect = width / height
      camera.updateProjectionMatrix()
      renderer.setSize(width, height)
    })
    resizeObserverWatching.observe(mountNode)

    let pointerDownPxX = 0
    let pointerDownPxY = 0

    renderer.domElement.addEventListener(
      'pointerdown',
      (eventDownCapturedPointer: PointerEvent): void => {
        if (eventDownCapturedPointer.button !== 0) {
          return
        }
        pointerDownPxX = eventDownCapturedPointer.clientX
        pointerDownPxY = eventDownCapturedPointer.clientY
      },
      { passive: true }
    )

    renderer.domElement.addEventListener(
      'pointerup',
      (pointerUpCaptured: PointerEvent): void => {
        const deltaMoveXcoord = pointerUpCaptured.clientX - pointerDownPxX
        const deltaMoveYcoord = pointerUpCaptured.clientY - pointerDownPxY
        const planarDragDistanceSquared =
          deltaMoveXcoord * deltaMoveXcoord + deltaMoveYcoord * deltaMoveYcoord
        if (planarDragDistanceSquared > TAP_MOVE_THRESHOLD_PX * TAP_MOVE_THRESHOLD_PX) {
          return
        }
        if (transformDraggingFlag || pointerUpCaptured.button !== 0) {
          return
        }

        const domRectBBox = renderer.domElement.getBoundingClientRect()
        pointerNdc.x = ((pointerUpCaptured.clientX - domRectBBox.left) / domRectBBox.width) * 2 - 1
        pointerNdc.y = (-(pointerUpCaptured.clientY - domRectBBox.top) / domRectBBox.height) * 2 + 1
        raycaster.setFromCamera(pointerNdc, camera)

        // Режим измерения (issue #57): клик ставит точку по облаку,
        // выделение боксов пропускаем. При активном LOD pickPoints — скрытый
        // объект с полными позициями, иначе совпадает с рендер-объектом.
        if (useMeasureDistanceStore.getState().isActive) {
          const measureHit = raycaster.intersectObject(pickPoints, false)[0]
          if (measureHit !== undefined) {
            useMeasureDistanceStore
              .getState()
              .setMeasurePoint([measureHit.point.x, measureHit.point.y, measureHit.point.z])
          }
          return
        }

        const orderedRaycastIntersectionHitsDesc = raycaster.intersectObjects(pickMeshes, true)
        const firstHitCuboidIntersect = orderedRaycastIntersectionHitsDesc.find(
          (intersectionOutcome) => intersectionOutcome.object.userData['cuboidId'] !== undefined
        )

        const maybeHitCuboidIdentification = firstHitCuboidIntersect?.object.userData[
          'cuboidId'
        ] as string | undefined
        useCuboidAnnotationStore.getState().selectCuboid(maybeHitCuboidIdentification ?? null)
      },
      true
    )

    return (): void => {
      publishPointCloudViewerMetrics(null)
      cancelAnimationFrame(animationFrameLoopIdVal)
      resizeObserverWatching.disconnect()
      unsubscribeAnnotations()
      unsubscribeClasses()
      unsubscribeCameraPresets()
      unsubscribeMeasureDistance()
      clearMeasureLayer()
      threeScene.remove(measureLayer)
      detachTransformControls(transformControls)
      threeScene.remove(transformOverlayAsObject3d)
      transformControls.dispose()
      controls.dispose()
      lodController?.dispose()
      if (lodController === null) {
        threeScene.remove(points)
        geometry.dispose()
        material.dispose()
        circlePointTexture.dispose()
      }
      if (pickPoints !== points) {
        threeScene.remove(pickPoints)
      }
      pickGeometry?.dispose()
      pickMaterial?.dispose()
      for (const [, payloadIterateDisposal] of cuboidsMap.entries()) {
        cuboidsLayer.remove(payloadIterateDisposal.group)
        disposeCuboidPayload(payloadIterateDisposal)
      }
      cuboidsMap.clear()
      threeScene.remove(cuboidsLayer)
      renderer.dispose()
      if (mountNode.contains(renderer.domElement)) {
        mountNode.removeChild(renderer.domElement)
      }
    }
  }, [sceneData])

  return (
    <div className="relative h-full min-h-[320px] w-full bg-[#0f1115]">
      <div ref={mountRef} className="absolute inset-0" />
      <div
        ref={measureLabelRef}
        data-testid="measure-distance-label"
        className="pointer-events-none absolute rounded border border-edge bg-surface px-1.5 py-0.5 text-xs font-medium text-accent"
        style={{ display: 'none', transform: 'translate(-50%, -130%)' }}
      />
    </div>
  )
}
