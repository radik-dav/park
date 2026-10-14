import * as THREE from 'three'

/**
 * Круглый спрайт для PointsMaterial: белый радиальный градиент с прозрачным
 * краем. Белый цвет не искажает vertexColors (map перемножается с цветом точки).
 * Дефолтный спрайт three.js — квадрат, что даёт «мозаику» на плотных облаках.
 */
export function createCirclePointTexture(): THREE.CanvasTexture {
  const sizePx = 64
  const canvas = document.createElement('canvas')
  canvas.width = sizePx
  canvas.height = sizePx

  const context = canvas.getContext('2d')
  if (context !== null) {
    const center = sizePx / 2
    const gradient = context.createRadialGradient(center, center, 0, center, center, center)
    gradient.addColorStop(0, 'rgba(255, 255, 255, 1)')
    gradient.addColorStop(0.7, 'rgba(255, 255, 255, 1)')
    gradient.addColorStop(1, 'rgba(255, 255, 255, 0)')
    context.fillStyle = gradient
    context.fillRect(0, 0, sizePx, sizePx)
  }

  return new THREE.CanvasTexture(canvas)
}
