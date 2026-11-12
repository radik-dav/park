import { beforeEach, describe, expect, it, vi } from 'vitest'

describe('getWasmModule memory diagnostics', () => {
  beforeEach(() => {
    vi.resetModules()
  })

  it('сохраняет память из InitOutput и возвращает её фактический размер', async () => {
    const memory = new WebAssembly.Memory({ initial: 1 })
    vi.doMock('@pca/wasm', () => ({
      default: vi.fn(() => Promise.resolve({ memory })),
      parse_point_cloud: vi.fn(),
    }))

    const { getWasmModule } = await import('./wasm-module')
    const wasmModule = await getWasmModule()

    expect(wasmModule.wasmMemoryBytes()).toBe(65_536)
  })

  it('возвращает null, если InitOutput не содержит memory', async () => {
    vi.doMock('@pca/wasm', () => ({
      default: vi.fn(() => Promise.resolve(undefined)),
      parse_point_cloud: vi.fn(),
    }))

    const { getWasmModule } = await import('./wasm-module')
    const wasmModule = await getWasmModule()

    expect(wasmModule.wasmMemoryBytes()).toBeNull()
  })
})
