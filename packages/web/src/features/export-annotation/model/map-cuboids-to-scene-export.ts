import type { CuboidAnnotation } from '@/entities/cuboid-annotation'

export interface SceneAnnotationExportItem {
  readonly id: string
  readonly class: string
  readonly position: readonly [number, number, number]
  readonly rotation: readonly [number, number, number]
  readonly size: readonly [number, number, number]
}

export function mapCuboidsToSceneExportArray(
  cuboids: readonly CuboidAnnotation[]
): readonly SceneAnnotationExportItem[] {
  return cuboids.map((cuboid) => ({
    id: cuboid.id,
    class: cuboid.className,
    position: [cuboid.position[0], cuboid.position[1], cuboid.position[2]],
    rotation: [cuboid.rotation[0], cuboid.rotation[1], cuboid.rotation[2]],
    size: [cuboid.scale[0], cuboid.scale[1], cuboid.scale[2]],
  }))
}
