/**
 * Форматирование расстояния в метрах (issue #57): 2 знака после запятой,
 * при ≥100 м — целые (крупные сцены не нуждаются в сантиметрах).
 */
export function formatDistance(meters: number): string {
  const digits = Math.abs(meters) >= 100 ? 0 : 2
  return `${meters.toFixed(digits)} м`
}
