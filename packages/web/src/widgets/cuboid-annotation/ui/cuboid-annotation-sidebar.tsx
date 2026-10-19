import type { CuboidAnnotation } from '@/entities/cuboid-annotation'
import { useMemo, useState, type ReactElement } from 'react'

import {
  degreesToRadians,
  radiansToDegrees,
  useCuboidAnnotationStore,
} from '../model/use-cuboid-annotation-store'
import { ClassesManagerDialog, ClassSelect } from '@/features/annotation-classes'
import { KeyboardShortcutsHint } from '@/features/keyboard-shortcuts'
import { Button } from '@/shared/ui/button'
import { Panel } from '@/shared/ui/panel'
import { Copy } from 'lucide-react'

import { CuboidAnnotationListPanel } from './cuboid-annotation-list-panel'

function clampNumber(raw: string, fallback: number): number {
  if (raw === '' || Number.isNaN(Number(raw))) {
    return fallback
  }
  return Number(raw)
}

export function CuboidAnnotationSidebar(): ReactElement {
  const cuboids = useCuboidAnnotationStore((state) => state.cuboids)
  const cuboidsCountLabel = cuboids.length
  const selectedId = useCuboidAnnotationStore((state) => state.selectedId)
  const updateCuboidClass = useCuboidAnnotationStore((state) => state.updateCuboidClass)
  const updateCuboidTransform = useCuboidAnnotationStore((state) => state.updateCuboidTransform)
  const [isClassesManagerOpen, setIsClassesManagerOpen] = useState(false)

  const selectedCuboid = useMemo(
    () => cuboids.find((item) => item.id === selectedId),
    [cuboids, selectedId]
  )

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

  return (
    <Panel aria-labelledby="cuboid-annotation-toolbar-heading" className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <h2 id="cuboid-annotation-toolbar-heading" className="text-sm font-semibold">
          Cuboid аннотации ({cuboidsCountLabel})
        </h2>
        <button
          type="button"
          onClick={() => {
            setIsClassesManagerOpen(true)
          }}
          className="shrink-0 rounded px-1.5 py-0.5 text-xs text-accent hover:bg-raised"
        >
          Классы…
        </button>
      </div>

      <CuboidAnnotationListPanel />

      {selectedCuboid !== undefined ? (
        <div className="space-y-3 border-t border-edge pt-3 text-sm">
          <h3 className="text-xs font-medium uppercase tracking-wide text-muted">
            Свойства выделенного
          </h3>
          <div className="flex flex-col gap-1 text-xs text-muted">
            Класс
            <ClassSelect
              value={selectedCuboid.classId}
              onChange={(classId) => {
                updateCuboidClass(selectedCuboid.id, classId)
              }}
            />
          </div>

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

          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              useCuboidAnnotationStore.getState().duplicateCuboid(selectedCuboid.id)
            }}
          >
            <Copy size={14} aria-hidden="true" />
            Дублировать (Ctrl+D)
          </Button>
        </div>
      ) : null}

      <KeyboardShortcutsHint />

      {isClassesManagerOpen ? (
        <ClassesManagerDialog
          onClose={() => {
            setIsClassesManagerOpen(false)
          }}
        />
      ) : null}
    </Panel>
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
      <p className="text-xs uppercase tracking-wide text-muted">{props.label}</p>
      <div className="grid grid-cols-3 gap-2">
        {axes.map(({ index, suffix }) => (
          <label key={`${props.label}-${suffix}`} className="flex flex-col gap-0.5 text-xs">
            {suffix}
            <input
              type="number"
              step={0.001}
              className="rounded border border-edge bg-base px-1 py-0.5 font-mono text-fg focus-visible:outline-2 focus-visible:outline-accent"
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
      <legend className="text-xs uppercase tracking-wide text-muted">Угол (Euler, °)</legend>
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
              className="rounded border border-edge bg-base px-1 py-0.5 font-mono text-fg focus-visible:outline-2 focus-visible:outline-accent"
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
