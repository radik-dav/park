# Дизайн: экспорт nuScenes (issue #55)

**Status:** Approved (2026-10-18)
**Scope:** frontend — pure-маппер cuboids → nuScenes-таблицы, zip (fflate), кнопка, ADR-017.

## Контекст

Следом за KITTI (#54) — конверсия в nuScenes: JSON-токены + кватернионы вместо
Euler. Настоящий датасет nuScenes — папка с JSON-таблицами, которую загружает
nuscenes-devkit (`NuScenes(version, dataroot)`) и конвертеры mmdetection3d/OpenPCDet.

Зафиксированные решения (обсуждены и одобрены, вариант A):

- **Упаковка (A):** zip с полным набором таблиц devkit-папки — грузится сразу
  через `NuScenes(...)`; зависимость `fflate` (~8 КБ, стандарт для zip в браузере).
  Одна сцена = один sample; вспомогательные таблицы (ego_pose, calibrated_sensor,
  log…) — синтетические, но валидные.
- **Атрибуты:** `attribute_tokens: []` (данных о движении/парковке нет) — шов,
  фиксируется в ADR-017.

## Конверсия (фиксируется форматом, не выбор)

| nuScenes | Наше значение |
|---|---|
| translation | центр бокса как есть (z-up global, совпадает с нашим миром) |
| size | `[width, length, height]` = `[sy, sx, sz]` |
| rotation | кватернион `[w, x, y, z]` из yaw: `[cos(yaw/2), 0, 0, sin(yaw/2)]` (оба фрейма правые z-up — без инверсии знака, в отличие от KITTI) |
| rx/ry | игнорируются (вертикальные боксы, как в KITTI) |
| num_lidar_pts / num_radar_pts | `0` (подсчёт точек в боксе — YAGNI) |
| timestamp | `0` (детерминированные экспорты) |
| visibility_token | `"1"` (полная таблица из 4 стандартных записей кладётся в zip) |
| prev/next | `""` (один sample) |

**Токены:** детерминированные 32-hex — sync-хеш (cyrb128) от стабильных строк
(`pca-nuscenes:sample:<sceneKey>`, `pca-nuscenes:instance:<cuboidId>`, …).
Безопасность не нужна — только уникальность и воспроизводимость (diff-friendly
экспорты, без WebCrypto-async в чистом маппере).

**Категории** (`nuscenes-category-map.ts`):

| slug | nuScenes category |
|---|---|
| car, van | `vehicle.car` (включает van/SUV по таксономии nuScenes) |
| truck | `vehicle.truck` |
| pedestrian | `human.pedestrian.adult` |
| cyclist | `vehicle.bicycle` (detection-конвенция: велосипед с райдером) |
| misc | `movable_object.debris` |
| прочие | сырой label/id — кастомная категория (devkit допускает) |

## Состав zip

Папка `v1.0-pca/` + 13 таблиц (имена — как ждёт devkit):

- `scene.json`, `sample.json`, `sample_data.json` (filename = sceneKey,
  fileformat = формат сцены), `sample_annotation.json` — содержательные;
- `category.json` (только использованные), `instance.json` (1:1 с cuboids);
- `ego_pose.json` (identity), `calibrated_sensor.json` (identity, channel
  `LIDAR_TOP`, modality `lidar`), `sensor.json`, `log.json` — синтетика;
- `attribute.json` = `[]`, `map.json` = `[]`, `visibility.json` — 4 стандартные
  записи (токены "1"–"4").

## Реализация (frontend)

```
features/export-nuscenes/
  lib/nuscenes-tokens.ts           # cyrb128 → 32-hex token(stableKey)
  lib/nuscenes-category-map.ts     # slug → nuScenes category + resolve
  lib/map-to-nuscenes.ts           # pure: cuboids+classes+sceneKey+format → Record<tableName, unknown[]>
  lib/map-to-nuscenes.test.ts
  model/build-nuscenes-zip.ts      # таблицы → Uint8Array (fflate zipSync)
  ui/export-nuscenes-button.tsx    # «Экспорт nuScenes» → {scene}_nuscenes.zip
  index.ts
```

- `packages/web/package.json` += `fflate`.
- Кнопка рядом с «Экспорт KITTI» (тот же паттерн disabled/download).
- Маппер sync и чистый — тесты без DOM.

## Правила

- FSD вниз; без `any` (таблицы — `Record<string, unknown>` на уровне JSON-сборки,
  типизированные интерфейсы для содержательных таблиц); тексты UI на русском.

## Швы под будущее

1. attribute_tokens: пусто; при появлении атрибутов (M10+) — маппинг в
   `nuscenes-category-map.ts` рядом.
2. Multi-sample (несколько сцен в один датасет) — маппер принимает sceneKey,
   расширяется до N samples без смены формата таблиц.
3. num_lidar_pts — подсчёт точек в боксе из scene.points, когда понадобится.

## Тестирование

- Unit: детерминизм и уникальность токенов; кватернион (yaw=π/2 → [√2/2, 0, 0, √2/2];
  норма = 1; отрицательный yaw); порядок size [w,l,h]; маппинг категорий
  (таблица/кастом); все 13 таблиц присутствуют; пустой список → валидные таблицы
  с пустыми sample_annotation/instance.
- Component: кнопка → download `*_nuscenes.zip`, в zip есть таблицы
  (проверка через мок zipSync или чтение Uint8Array).
- Регрессия: agent:check + e2e зелёные.

## Не входит (YAGNI)

- Multi-scene датасеты, реальные ego_pose/калибровка, атрибуты движения,
  num_lidar_pts, sweeps (несколько облаков на sample), экспорт изображений,
  пользовательский маппинг категорий в UI.
