import { afterEach, describe, expect, it, vi } from 'vitest'

import { loadAnnotations, saveAnnotations } from './annotation-api'

interface FetchCallInit {
  readonly method?: string
  readonly headers: Headers
  readonly body?: string
}

function lastCallInit(fetchMock: ReturnType<typeof vi.fn>): FetchCallInit {
  const call = fetchMock.mock.calls[0]
  if (call === undefined) {
    throw new Error('fetch не вызывался')
  }
  return call[1] as FetchCallInit
}

describe('saveAnnotations', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
  })

  it('отправляет POST /api/annotations с JSON-документом', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    )
    vi.stubGlobal('fetch', fetchMock)

    const result = await saveAnnotations({ formatVersion: '1.0.0' })

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/annotations',
      expect.objectContaining({ method: 'POST', body: JSON.stringify({ formatVersion: '1.0.0' }) })
    )
    expect(lastCallInit(fetchMock).headers.get('Content-Type')).toBe('application/json')
    expect(result).toEqual({ ok: true })
  })

  it('использует configured base URL для POST запроса', async () => {
    vi.stubEnv('VITE_ANNOTATION_API_BASE_URL', 'http://localhost:8080/')

    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    )
    vi.stubGlobal('fetch', fetchMock)

    await saveAnnotations({ formatVersion: '1.0.0' })

    expect(fetchMock).toHaveBeenCalledWith(
      'http://localhost:8080/api/annotations',
      expect.objectContaining({ method: 'POST' })
    )
  })
})

describe('loadAnnotations', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
  })

  it('запрашивает GET /api/annotations/:sceneId', async () => {
    const sceneId = 'folder/demo scene.pcd'
    const payload = {
      scene: { sourcePointCloud: { relativePath: sceneId } },
      objects: [],
    }
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify(payload), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    )
    vi.stubGlobal('fetch', fetchMock)

    await loadAnnotations(sceneId)

    expect(fetchMock).toHaveBeenCalledWith(
      `/api/annotations/${encodeURIComponent(sceneId)}`,
      expect.objectContaining({})
    )
  })

  it('использует configured base URL для GET запроса', async () => {
    vi.stubEnv('VITE_ANNOTATION_API_BASE_URL', 'http://localhost:8080/')
    const sceneId = 'scene with spaces.pcd'
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ objects: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    )
    vi.stubGlobal('fetch', fetchMock)

    await loadAnnotations(sceneId)

    expect(fetchMock).toHaveBeenCalledWith(
      `http://localhost:8080/api/annotations/${encodeURIComponent(sceneId)}`,
      expect.objectContaining({})
    )
  })

  it('возвращает null при 404', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 404 })))

    await expect(loadAnnotations('missing.pcd')).resolves.toBeNull()
  })
})
