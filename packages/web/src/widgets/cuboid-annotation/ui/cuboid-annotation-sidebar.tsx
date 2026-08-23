import type { PointCloudScene } from '@/entities/point-cloud'
import { computePointCloudBBoxCenter, type CuboidAnnotation } from '@/entities/cuboid-annotation'
import { useCallback, useMemo, type ChangeEvent, type ReactElement } from 'react'

import {
  degreesToRadians,
  radiansToDegrees,
  type TransformControlMode,
  useCuboidAnnotationStore,
} from '../model/use-cuboid-annotation-store'
import { AnnotationSaveStatus } from '@/features/autosave-annotations'

import { CuboidAnnotationListPanel } from './cuboid-annotation-list-panel'

interface CuboidAnnotationSidebarProps {
  pointCloudScene: PointCloudScene | null
}

const MODE_LABELS: Record<TransformControlMode, string> = {
  translate: 'Перемещение',
  rotate: 'Вращение',
  scale: 'Масштаб',
}

function clampNumber(raw: string, fallback: number): number {
  if (raw === '' || Number.isNaN(Number(raw))) {
    return fallback
  }
  return Number(raw)
}

export function CuboidAnnotationSidebar({
  pointCloudScene,
}: CuboidAnnotationSidebarProps): ReactElement {
  const cuboids = useCuboidAnnotationStore((state) => state.cuboids)
  const cuboidsCountLabel = cuboids.length
  const selectedId = useCuboidAnnotationStore((state) => state.selectedId)
  const transformMode = useCuboidAnnotationStore((state) => state.transformMode)
  const addCuboid = useCuboidAnnotationStore((state) => state.addCuboid)
  const setTransformMode = useCuboidAnnotationStore((state) => state.setTransformMode)
  const updateCuboidClass = useCuboidAnnotationStore((state) => state.updateCuboidClass)
  const updateCuboidTransform = useCuboidAnnotationStore((state) => state.updateCuboidTransform)

  const selectedCuboid = useMemo(
    () => cuboids.find((item) => item.id === selectedId),
    [cuboids, selectedId]
  )

  const defaultCenter = useMemo(() => {
    if (pointCloudScene === null) {
      return [0, 0, 0] as const
    }
    return computePointCloudBBoxCenter(pointCloudScene)
  }, [pointCloudScene])

  const handleAddCuboid = useCallback(() => {
    addCuboid({
      className: 'Объект',
      position: [defaultCenter[0], defaultCenter[1], defaultCenter[2]],
      rotation: [0, 0, 0],
      scale: [2, 1, 1.5],
    })
  }, [addCuboid, defaultCenter])

  function handleNumericChange(
    field: keyof Pick<CuboidAnnotation, 'position' | 'rotation' | 'scale'>,
    axisIndex: 0 | 1 | 2,
    raw: string
  ): void {
    if (selectedCuboid === undefined) return
    const triple = selectedCuboid[field]
    const fallback = triple[axisIndex]
    const nextValue = clampNumber(raw, fallback)
    const nextTripleMutable: [number, number, number] = [triple[0], triple[1], triple[2]]
    nextTripleMutable[axisIndex] = nextValue
    updateCuboidTransform(selectedCuboid.id, {
      [field]: nextTripleMutable,
    })
  }

  function handleClassInput(event: ChangeEvent<HTMLInputElement>): void {
    if (selectedCuboid === undefined) return
    updateCuboidClass(selectedCuboid.id, event.target.value)
  }

  return (
    <aside className="w-full shrink-0 space-y-4 rounded border border-slate-300 bg-white p-4 dark:border-slate-700 dark:bg-slate-900 lg:w-96">
      <div className="space-y-2">
        <h2 className="text-lg font-semibold" id="cuboid-annotation-toolbar-heading">
          Cuboid аннотации ({cuboidsCountLabel})
        </h2>
        <AnnotationSaveStatus />
        <button
          type="button"
          disabled={pointCloudScene === null}
          onClick={handleAddCuboid}
          className="w-full rounded border border-emerald-600 bg-emerald-600 px-3 py-2 text-sm font-medium text-white hover:bg-emerald-700 disabled:border-slate-300 disabled:bg-slate-300 disabled:text-slate-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-500 dark:hover:bg-slate-800"
        >
          Добавить бокс
        </button>
        {pointCloudScene === null ? (
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Загрузите облако точек, чтобы размечать боксы.
          </p>
        ) : null}
      </div>

      <fieldset className="space-y-1">
        <legend className="text-sm font-medium text-slate-700 dark:text-slate-300">
          Режим TransformControls
        </legend>
        <select
          className="w-full rounded border border-slate-300 bg-white px-2 py-1 text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
          value={transformMode}
          onChange={(event): void => {
            setTransformMode(event.target.value as TransformControlMode)
          }}
          aria-label="Режим манипулятора"
        >
          {(Object.keys(MODE_LABELS) as TransformControlMode[]).map((modeKey) => (
            <option key={modeKey} value={modeKey}>
              {MODE_LABELS[modeKey]}
            </option>
          ))}
        </select>
      </fieldset>

      <CuboidAnnotationListPanel />

      {selectedCuboid !== undefined ? (
        <div className="space-y-3 border-t pt-3 text-sm">
          <h3 className="font-medium">Свойства выделенного</h3>
          <label className="flex flex-col gap-1">
            Класс
            <input
              type="text"
              value={selectedCuboid.className}
              onChange={handleClassInput}
              className="rounded border border-slate-300 bg-white px-2 py-1 font-normal dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              aria-label="Класс аннотации"
            />
          </label>

          <NumericTripleField
            label="Позиция (XYZ)"
            values={selectedCuboid.position}
            onChange={(axisIndex, raw) => {
              handleNumericChange('position', axisIndex, raw)
            }}
          />
          <NumericTripleField
            label="Размер / масштаб (SX SY SZ)"
            values={selectedCuboid.scale}
            onChange={(axisIndex, raw) => {
              handleNumericChange('scale', axisIndex, raw)
            }}
          />
          <EulerDegreesField cuboidAnnotation={selectedCuboid} />
        </div>
      ) : null}
    </aside>
  )
}

function NumericTripleField(props: {
  label: string
  values: readonly [number, number, number]
  onChange: (axisIndex: 0 | 1 | 2, rawValue: string) => void
}): ReactElement {
  const axes = [
    { index: 0 as const, suffix: 'X' },
    { index: 1 as const, suffix: 'Y' },
    { index: 2 as const, suffix: 'Z' },
  ]
  return (
    <fieldset className="space-y-1">
      <legend className="sr-only">{props.label}</legend>
      <p className="text-xs uppercase tracking-wide text-slate-500 dark:text-slate-400">
        {props.label}
      </p>
      <div className="grid grid-cols-3 gap-2">
        {axes.map(({ index, suffix }) => (
          <label key={`${props.label}-${suffix}`} className="flex flex-col gap-0.5 text-xs">
            {suffix}
            <input
              type="number"
              step={0.001}
              className="rounded border border-slate-300 bg-white px-1 py-0.5 font-mono dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              value={props.values[index]}
              onChange={(event) => {
                props.onChange(index, event.target.value)
              }}
            />
          </label>
        ))}
      </div>
    </fieldset>
  )
}

function EulerDegreesField(props: { cuboidAnnotation: CuboidAnnotation }): ReactElement {
  const rotationDeg = useMemo(
    () => radiansToDegrees(props.cuboidAnnotation.rotation),
    [props.cuboidAnnotation.rotation]
  )
  const updateCuboidTransform = useCuboidAnnotationStore((state) => state.updateCuboidTransform)

  return (
    <fieldset className="space-y-1">
      <legend className="text-xs uppercase tracking-wide text-slate-500 dark:text-slate-400">
        Угол (Euler, °)
      </legend>
      <div className="grid grid-cols-3 gap-2">
        {(
          [
            ['RX', 0],
            ['RY', 1],
            ['RZ', 2],
          ] as const
        ).map(([suffix, axisOrdinal]) => (
          <label key={suffix} className="flex flex-col gap-0.5 text-xs">
            {suffix}
            <input
              type="number"
              step={0.1}
              className="rounded border border-slate-300 bg-white px-1 py-0.5 font-mono dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              value={rotationDeg[axisOrdinal]}
              onChange={(event): void => {
                const nextDegSpinners = [...rotationDeg] as [number, number, number]
                nextDegSpinners[axisOrdinal] = clampNumber(
                  event.target.value,
                  rotationDeg[axisOrdinal]
                )
                updateCuboidTransform(props.cuboidAnnotation.id, {
                  rotation: degreesToRadians(nextDegSpinners),
                })
              }}
            />
          </label>
        ))}
      </div>
    </fieldset>
  )
}
