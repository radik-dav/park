import type { CuboidAnnotation } from '@/entities/cuboid-annotation'
import { useMemo, type ChangeEvent, type ReactElement } from 'react'

import {
  degreesToRadians,
  radiansToDegrees,
  useCuboidAnnotationStore,
} from '../model/use-cuboid-annotation-store'
import { KeyboardShortcutsHint } from '@/features/keyboard-shortcuts'
import { Panel } from '@/shared/ui/panel'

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

  function handleClassInput(event: ChangeEvent<HTMLInputElement>): void {
    if (selectedCuboid === undefined) return
    updateCuboidClass(selectedCuboid.id, event.target.value)
  }

  return (
    <Panel aria-labelledby="cuboid-annotation-toolbar-heading" className="space-y-4">
      <h2 id="cuboid-annotation-toolbar-heading" className="text-sm font-semibold">
        Cuboid аннотации ({cuboidsCountLabel})
      </h2>

      <CuboidAnnotationListPanel />

      {selectedCuboid !== undefined ? (
        <div className="space-y-3 border-t border-edge pt-3 text-sm">
          <h3 className="text-xs font-medium uppercase tracking-wide text-muted">
            Свойства выделенного
          </h3>
          <label className="flex flex-col gap-1 text-xs text-muted">
            Класс
            <input
              type="text"
              value={selectedCuboid.className}
              onChange={handleClassInput}
              className="rounded border border-edge bg-base px-2 py-1 font-normal text-fg focus-visible:outline-2 focus-visible:outline-accent"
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

      <KeyboardShortcutsHint />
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
