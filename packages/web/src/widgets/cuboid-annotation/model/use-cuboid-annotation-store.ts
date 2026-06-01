import type { CuboidAnnotation, EulerRadiansTuple, Vec3Tuple } from '@/entities/cuboid-annotation'
import { create } from 'zustand'

export type TransformControlMode = 'translate' | 'rotate' | 'scale'

interface CuboidAnnotationWidgetState {
  cuboids: CuboidAnnotation[]
  selectedId: string | null
  transformMode: TransformControlMode
  addCuboid: (
    cuboid: Omit<CuboidAnnotation, 'id'> & Partial<Pick<CuboidAnnotation, 'id'>>
  ) => string
  removeCuboid: (id: string) => void
  selectCuboid: (id: string | null) => void
  setTransformMode: (mode: TransformControlMode) => void
  updateCuboidClass: (id: string, className: string) => void
  updateCuboidTransform: (
    id: string,
    partial: Partial<Pick<CuboidAnnotation, 'position' | 'rotation' | 'scale'>>
  ) => void
  clearAll: () => void
  replaceCuboids: (cuboids: readonly CuboidAnnotation[]) => void
}

function newId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return `cuboid-${Math.random().toString(36).slice(2, 11)}`
}

export const useCuboidAnnotationStore = create<CuboidAnnotationWidgetState>((set) => ({
  cuboids: [],
  selectedId: null,
  transformMode: 'translate',

  addCuboid: (input) => {
    const id = input.id ?? newId()
    const cuboid: CuboidAnnotation = {
      id,
      className: input.className,
      position: [input.position[0], input.position[1], input.position[2]],
      rotation: [input.rotation[0], input.rotation[1], input.rotation[2]],
      scale: [input.scale[0], input.scale[1], input.scale[2]],
    }
    set((state) => ({
      cuboids: [...state.cuboids, cuboid],
      selectedId: id,
    }))
    return id
  },

  removeCuboid: (id) => {
    set((state) => ({
      cuboids: state.cuboids.filter((c) => c.id !== id),
      selectedId: state.selectedId === id ? null : state.selectedId,
    }))
  },

  selectCuboid: (id) => {
    set({ selectedId: id })
  },

  setTransformMode: (mode) => {
    set({ transformMode: mode })
  },

  updateCuboidClass: (id, className) => {
    set((state) => ({
      cuboids: state.cuboids.map((c) => (c.id === id ? { ...c, className } : c)),
    }))
  },

  updateCuboidTransform: (id, partial) => {
    set((state) => ({
      cuboids: state.cuboids.map((c) => {
        if (c.id !== id) {
          return c
        }
        return {
          ...c,
          position: partial.position ?? c.position,
          rotation: partial.rotation ?? c.rotation,
          scale: partial.scale ?? c.scale,
        }
      }),
    }))
  },

  clearAll: () => {
    set({ cuboids: [], selectedId: null })
  },

  replaceCuboids: (cuboids) => {
    set({
      cuboids: cuboids.map((cuboid) => ({
        id: cuboid.id,
        className: cuboid.className,
        position: [cuboid.position[0], cuboid.position[1], cuboid.position[2]],
        rotation: [cuboid.rotation[0], cuboid.rotation[1], cuboid.rotation[2]],
        scale: [cuboid.scale[0], cuboid.scale[1], cuboid.scale[2]],
      })),
      selectedId: null,
    })
  },
}))

export function radiansToDegrees(rad: Vec3Tuple | EulerRadiansTuple): [number, number, number] {
  return [(rad[0] * 180) / Math.PI, (rad[1] * 180) / Math.PI, (rad[2] * 180) / Math.PI]
}

export function degreesToRadians(deg: readonly [number, number, number]): EulerRadiansTuple {
  return [(deg[0] * Math.PI) / 180, (deg[1] * Math.PI) / 180, (deg[2] * Math.PI) / 180]
}
