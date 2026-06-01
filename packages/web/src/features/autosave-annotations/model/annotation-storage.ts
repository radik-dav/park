import type { CuboidAnnotation } from '@/entities/cuboid-annotation'

const STORAGE_KEY_PREFIX = 'pca:annotations:v1:'

interface PersistedSceneAnnotationsV1 {
  readonly version: 1
  readonly cuboids: readonly CuboidAnnotation[]
}

function getDefaultStorage(): Storage {
  if (typeof localStorage === 'undefined') {
    throw new Error('localStorage недоступен в текущем окружении')
  }
  return localStorage
}

export function buildAnnotationStorageKey(sceneFileName: string): string {
  return `${STORAGE_KEY_PREFIX}${sceneFileName}`
}

function isNumberTriple(value: unknown): value is [number, number, number] {
  return (
    Array.isArray(value) &&
    value.length === 3 &&
    typeof value[0] === 'number' &&
    typeof value[1] === 'number' &&
    typeof value[2] === 'number'
  )
}

function isCuboidAnnotation(value: unknown): value is CuboidAnnotation {
  if (typeof value !== 'object' || value === null) {
    return false
  }
  const record = value as Partial<CuboidAnnotation>
  return (
    typeof record.id === 'string' &&
    typeof record.className === 'string' &&
    isNumberTriple(record.position) &&
    isNumberTriple(record.rotation) &&
    isNumberTriple(record.scale)
  )
}

function parsePersistedPayload(raw: string): readonly CuboidAnnotation[] | null {
  let parsed: unknown
  try {
    parsed = JSON.parse(raw) as unknown
  } catch {
    return null
  }

  if (typeof parsed !== 'object' || parsed === null) {
    return null
  }

  const payload = parsed as Partial<PersistedSceneAnnotationsV1>
  if (payload.version !== 1 || !Array.isArray(payload.cuboids)) {
    return null
  }

  const cuboids = payload.cuboids.filter(isCuboidAnnotation)
  return cuboids.length === payload.cuboids.length ? cuboids : null
}

export function saveAnnotationsToStorage(
  sceneFileName: string,
  cuboids: readonly CuboidAnnotation[],
  storage: Storage = getDefaultStorage()
): void {
  const payload: PersistedSceneAnnotationsV1 = {
    version: 1,
    cuboids,
  }
  storage.setItem(buildAnnotationStorageKey(sceneFileName), JSON.stringify(payload))
}

export function loadAnnotationsFromStorage(
  sceneFileName: string,
  storage: Storage = getDefaultStorage()
): readonly CuboidAnnotation[] | null {
  const raw = storage.getItem(buildAnnotationStorageKey(sceneFileName))
  if (raw === null) {
    return null
  }
  return parsePersistedPayload(raw)
}
