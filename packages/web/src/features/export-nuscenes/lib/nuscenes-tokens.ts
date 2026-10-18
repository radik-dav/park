/**
 * Детерминированные 32-hex токены nuScenes (issue #55).
 * Sync-хеш cyrb128 (без WebCrypto-async): нужна уникальность и воспроизводимость,
 * не безопасность. Одинаковый stableKey → одинаковый токен (diff-friendly экспорты).
 */
export function nuscenesToken(stableKey: string): string {
  return cyrb128(stableKey).join('')
}

/** cyrb128 (public domain): 128-битный хеш строки → 4 × 8 hex-символов. */
function cyrb128(input: string): [string, string, string, string] {
  let h1 = 1779033703
  let h2 = 3144134277
  let h3 = 1013904242
  let h4 = 2773480762
  for (let i = 0; i < input.length; i += 1) {
    const code = input.charCodeAt(i)
    h1 = h2 ^ Math.imul(h1 ^ code, 597399067)
    h2 = h3 ^ Math.imul(h2 ^ code, 2869860233)
    h3 = h4 ^ Math.imul(h3 ^ code, 951274213)
    h4 = h1 ^ Math.imul(h4 ^ code, 2716044179)
  }
  h1 = Math.imul(h3 ^ (h1 >>> 18), 597399067)
  h2 = Math.imul(h4 ^ (h2 >>> 22), 2869860233)
  h3 = Math.imul(h1 ^ (h3 >>> 17), 951274213)
  h4 = Math.imul(h2 ^ (h4 >>> 19), 2716044179)
  h1 ^= h2 ^ h3 ^ h4
  h2 ^= h1
  h3 ^= h1
  h4 ^= h1
  return [
    (h1 >>> 0).toString(16).padStart(8, '0'),
    (h2 >>> 0).toString(16).padStart(8, '0'),
    (h3 >>> 0).toString(16).padStart(8, '0'),
    (h4 >>> 0).toString(16).padStart(8, '0'),
  ]
}
