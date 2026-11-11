#!/usr/bin/env node
/**
 * Детерминированный генератор больших сцен для perf-benchmark (issue #108).
 *
 * Голый Node ESM, без зависимостей. LCG с фиксированным seed → два прогона
 * дают байт-в-байт одинаковые файлы (проверяется по sha256) на любой машине.
 *
 * Геометрия — правдоподобная синтетика: ground plane + «здания» (стены и
 * крыши) + «деревья» (ствол и крона-сфера) + редкие выбросы-шум. Сцены с
 * одинаковым числом точек в .pcd и .ply совпадают по геометрии (один seed
 * на размер), что позволяет сравнивать форматы между собой.
 *
 * Вывод: tmp/perf-scenes/ (gitignored). Флаг --if-missing пропускает
 * уже сгенерированные файлы (используется npm-скриптом perf:run).
 */
import { Buffer } from 'node:buffer'
// Явный импорт console: flat-конфиг eslint не задаёт node-глобалы для .mjs,
// без него `no-undef` падает на console.log (main @ 16e22f8 красный на этом файле).
import console from 'node:console'
import { closeSync, existsSync, mkdirSync, openSync, statSync, writeSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'

const scriptDir = dirname(fileURLToPath(import.meta.url))
const OUTPUT_DIR = resolve(scriptDir, '../../../tmp/perf-scenes')

/** Фиксированный seed — НЕ менять, иначе baseline-сцены перестанут совпадать. */
const LCG_SEED = 0x5eed0108

/**
 * LCG (Numerical Recipes) на 32-битной арифметике Math.imul —
 * детерминирован по спецификации ECMAScript на любой платформе.
 * @param {number} seed
 * @returns {() => number} генератор равномерных [0, 1)
 */
function createRng(seed) {
  let state = seed >>> 0
  return function next() {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    return state / 0x100000000
  }
}

const GROUND_EXTENT = 70
const NOISE_EXTENT = 80
const BUILDING_COUNT = 12
const TREE_COUNT = 30

/**
 * План сцены: положения зданий и деревьев из того же потока rng,
 * поэтому детерминирован относительно seed.
 * @param {() => number} rng
 */
function createSceneLayout(rng) {
  const buildings = []
  for (let i = 0; i < BUILDING_COUNT; i += 1) {
    buildings.push({
      cx: (rng() * 2 - 1) * 55,
      cy: (rng() * 2 - 1) * 55,
      w: 6 + rng() * 14,
      d: 6 + rng() * 14,
      h: 5 + rng() * 20,
    })
  }
  const trees = []
  for (let i = 0; i < TREE_COUNT; i += 1) {
    trees.push({
      cx: (rng() * 2 - 1) * 65,
      cy: (rng() * 2 - 1) * 65,
      trunkH: 2.5 + rng() * 2,
      crownR: 1.2 + rng() * 1.6,
    })
  }
  return { buildings, trees }
}

/**
 * Записывает одну точку сцены в out. Распределение:
 * 55% ground plane, 30% здания, 11% деревья, 4% шум-выбросы.
 * @param {() => number} rng
 * @param {{ buildings: Array<{cx:number,cy:number,w:number,d:number,h:number}>, trees: Array<{cx:number,cy:number,trunkH:number,crownR:number}> }} layout
 * @param {{ x: number, y: number, z: number }} out
 */
function generatePoint(rng, layout, out) {
  const pick = rng()
  if (pick < 0.55) {
    out.x = (rng() * 2 - 1) * GROUND_EXTENT
    out.y = (rng() * 2 - 1) * GROUND_EXTENT
    out.z = rng() * 0.25
    return
  }
  if (pick < 0.85) {
    const building = layout.buildings[Math.floor(rng() * layout.buildings.length)]
    const face = Math.floor(rng() * 5) // 4 стены + крыша
    if (face < 2) {
      out.x = building.cx + (face === 0 ? -0.5 : 0.5) * building.w
      out.y = building.cy + (rng() - 0.5) * building.d
      out.z = rng() * building.h
    } else if (face < 4) {
      out.x = building.cx + (rng() - 0.5) * building.w
      out.y = building.cy + (face === 2 ? -0.5 : 0.5) * building.d
      out.z = rng() * building.h
    } else {
      out.x = building.cx + (rng() - 0.5) * building.w
      out.y = building.cy + (rng() - 0.5) * building.d
      out.z = building.h
    }
    return
  }
  if (pick < 0.96) {
    const tree = layout.trees[Math.floor(rng() * layout.trees.length)]
    if (rng() < 0.2) {
      const angle = rng() * Math.PI * 2
      out.x = tree.cx + Math.cos(angle) * 0.15
      out.y = tree.cy + Math.sin(angle) * 0.15
      out.z = rng() * tree.trunkH
    } else {
      const theta = rng() * Math.PI * 2
      const axis = rng() * 2 - 1
      const ring = Math.sqrt(1 - axis * axis)
      out.x = tree.cx + ring * Math.cos(theta) * tree.crownR
      out.y = tree.cy + ring * Math.sin(theta) * tree.crownR
      out.z = tree.trunkH + tree.crownR + axis * tree.crownR
    }
    return
  }
  out.x = (rng() * 2 - 1) * NOISE_EXTENT
  out.y = (rng() * 2 - 1) * NOISE_EXTENT
  out.z = rng() * 30
}

/**
 * .pcd ASCII (FIELDS x y z, TYPE F F F) — формат как у examples/demo-scene.pcd.
 * @param {string} filePath
 * @param {number} pointCount
 */
function writePcdAscii(filePath, pointCount) {
  const rng = createRng((LCG_SEED ^ pointCount) >>> 0)
  const layout = createSceneLayout(rng)
  const fd = openSync(filePath, 'w')
  try {
    writeSync(
      fd,
      `# .PCD v0.7 - Point Cloud Data file format\nVERSION 0.7\nFIELDS x y z\nSIZE 4 4 4\nTYPE F F F\nCOUNT 1 1 1\nWIDTH ${pointCount}\nHEIGHT 1\nVIEWPOINT 0 0 0 1 0 0 0\nPOINTS ${pointCount}\nDATA ascii\n`
    )
    const point = { x: 0, y: 0, z: 0 }
    const CHUNK_LINES = 500_000
    let lines = []
    for (let i = 0; i < pointCount; i += 1) {
      generatePoint(rng, layout, point)
      lines.push(`${point.x.toFixed(3)} ${point.y.toFixed(3)} ${point.z.toFixed(3)}\n`)
      if (lines.length >= CHUNK_LINES) {
        writeSync(fd, lines.join(''))
        lines = []
      }
    }
    if (lines.length > 0) {
      writeSync(fd, lines.join(''))
    }
  } finally {
    closeSync(fd)
  }
}

/**
 * .ply binary_little_endian, 3 × float32 на вершину (12 байт/точка).
 * @param {string} filePath
 * @param {number} pointCount
 */
function writePlyBinaryLe(filePath, pointCount) {
  const rng = createRng((LCG_SEED ^ pointCount) >>> 0)
  const layout = createSceneLayout(rng)
  const fd = openSync(filePath, 'w')
  try {
    writeSync(
      fd,
      `ply\nformat binary_little_endian 1.0\nelement vertex ${pointCount}\nproperty float x\nproperty float y\nproperty float z\nend_header\n`
    )
    const point = { x: 0, y: 0, z: 0 }
    const CHUNK_POINTS = 1_000_000
    const buffer = Buffer.allocUnsafe(CHUNK_POINTS * 12)
    let offset = 0
    for (let i = 0; i < pointCount; i += 1) {
      generatePoint(rng, layout, point)
      buffer.writeFloatLE(point.x, offset)
      buffer.writeFloatLE(point.y, offset + 4)
      buffer.writeFloatLE(point.z, offset + 8)
      offset += 12
      if (offset === buffer.length) {
        writeSync(fd, buffer)
        offset = 0
      }
    }
    if (offset > 0) {
      writeSync(fd, buffer.subarray(0, offset))
    }
  } finally {
    closeSync(fd)
  }
}

/**
 * Детерминированный stress-case: 4M точек в единичном кластере и 1M точек
 * разреженной решётки 100 × 100 × 100 с шагом 1000.
 * @param {string} filePath
 */
function writePlyCluster(filePath) {
  const pointCount = 5_000_000
  const rng = createRng((LCG_SEED ^ 0xc1057e) >>> 0)
  const fd = openSync(filePath, 'w')
  try {
    writeSync(
      fd,
      `ply\nformat binary_little_endian 1.0\nelement vertex ${pointCount}\nproperty float x\nproperty float y\nproperty float z\nend_header\n`
    )
    const CHUNK_POINTS = 1_000_000
    const buffer = Buffer.allocUnsafe(CHUNK_POINTS * 12)
    let offset = 0
    const appendPoint = (x, y, z) => {
      buffer.writeFloatLE(x, offset)
      buffer.writeFloatLE(y, offset + 4)
      buffer.writeFloatLE(z, offset + 8)
      offset += 12
      if (offset === buffer.length) {
        writeSync(fd, buffer)
        offset = 0
      }
    }
    for (let i = 0; i < 4_000_000; i += 1) {
      appendPoint(rng() - 0.5, rng() - 0.5, rng() - 0.5)
    }
    for (let ix = 0; ix < 100; ix += 1) {
      for (let iy = 0; iy < 100; iy += 1) {
        for (let iz = 0; iz < 100; iz += 1) {
          appendPoint(ix * 1000, iy * 1000, iz * 1000)
        }
      }
    }
    if (offset > 0) {
      writeSync(fd, buffer.subarray(0, offset))
    }
  } finally {
    closeSync(fd)
  }
}

const SCENES = [
  { file: 'scene-1m.pcd', format: 'pcd', points: 1_000_000 },
  { file: 'scene-5m.pcd', format: 'pcd', points: 5_000_000 },
  { file: 'scene-10m.pcd', format: 'pcd', points: 10_000_000 },
  { file: 'scene-5m.ply', format: 'ply', points: 5_000_000 },
  { file: 'scene-10m.ply', format: 'ply', points: 10_000_000 },
  { file: 'scene-20m.ply', format: 'ply', points: 20_000_000 },
  { file: 'scene-cluster-5m.ply', format: 'cluster', points: 5_000_000 },
]

const ifMissing = process.argv.includes('--if-missing')

mkdirSync(OUTPUT_DIR, { recursive: true })

for (const scene of SCENES) {
  const target = resolve(OUTPUT_DIR, scene.file)
  if (ifMissing && existsSync(target)) {
    console.log(`skip ${scene.file} (уже существует)`)
    continue
  }
  const startedAt = Date.now()
  if (scene.format === 'pcd') {
    writePcdAscii(target, scene.points)
  } else if (scene.format === 'cluster') {
    writePlyCluster(target)
  } else {
    writePlyBinaryLe(target, scene.points)
  }
  const sizeMb = (statSync(target).size / 1024 / 1024).toFixed(1)
  const elapsedSec = ((Date.now() - startedAt) / 1000).toFixed(1)
  console.log(`ok ${scene.file}: ${scene.points} точек, ${sizeMb} МБ, ${elapsedSec} с`)
}

console.log(`Готово -> ${OUTPUT_DIR}`)
