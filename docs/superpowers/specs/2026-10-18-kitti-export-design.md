# Дизайн: экспорт KITTI label files (issue #54)

**Status:** Approved (2026-10-18)
**Scope:** frontend — pure-маппер cuboids → KITTI-строки, кнопка экспорта, ADR-016 по осям.

## Контекст

Схема v1 + справочник классов (#53) дают стабильные slug-id. Нужна конверсия в
KITTI label format (`.txt`, одна строка на объект):

```
type truncated occluded alpha bbox_x1 bbox_y1 bbox_x2 bbox_y2 h w l x y z rotation_y
```

Инструмент lidar-only: изображений и калибровки камеры нет, поэтому 2D-поля
(bbox, alpha, truncated, occluded) не вычисляются и заполняются заглушками —
стандартная практика lidar-аннотаторов (SUSTechPOINTS и др.); 3D-поля полноценны.
Зафиксированные решения (обсуждены и одобрены, варианты A/A):

- **Координаты (A):** KITTI-velodyne конвенция. Сцена — z-up lidar-фрейм
  (`scene.metadata.upAxis = z` в схеме v1): `location = (x, y, z − h/2)` (KITTI
  хранит центр нижней грани), `h=sz, w=sy, l=sx`, `rotation_y = −yaw_z`,
  нормализованный в [-π, π]. Camera-фрейм без калибровки невозможен — не делаем.
- **Классы (A):** маппинг slug → KITTI-тип по таблице (car→Car, pedestrian→Pedestrian,
  cyclist→Cyclist, truck→Truck, van→Van, misc→Misc); неизвестный id → label класса
  из справочника как есть (формат допускает произвольные type-строки); класс вне
  справочника → сырой classId.

## Формат строки

```
Car 0.00 0 0.00 0 0 0 0 1.50 2.00 4.00 1.50 0.00 0.75 1.57
```

| Поле | Значение |
|---|---|
| type | KITTI-тип из маппинга / label |
| truncated | `0.00` (нет данных) |
| occluded | `0` (нет данных) |
| alpha | `= rotation_y` (без камеры не вычисляется; задокументировано) |
| bbox | `0 0 0 0` (нет изображения) |
| h w l | `sz sy sx` (высота, ширина, длина), 2 знака после точки |
| x y z | `px py pz − sz/2` (центр нижней грани), 2 знака |
| rotation_y | `−yaw_z`, нормализация в [-π, π], 2 знака |

`yaw_z` — z-компонента Euler-XYZ радиан кубоида. rx/ry ≠ 0 игнорируются
(KITTI-боксы вертикальные) — ограничение фиксируется в ADR-016.

## Реализация (frontend)

```
features/export-kitti/
  lib/map-to-kitti.ts            # pure: cuboids + classes → string (весь .txt)
  lib/map-to-kitti.test.ts       # юниты: маппинг, z-bottom, знак yaw, нормализация [-π,π]
  ui/export-kitti-button.tsx     # кнопка «Экспорт KITTI» → download .txt
  index.ts
```

- Имя файла: `{sceneName}_kitti.txt` (образец — `build-scene-export-file-name.ts`
  из export-annotation; переиспользуем санитизацию имени).
- Кнопка рядом с «Экспорт JSON» в AppHeader; disabled без cuboids/сцены — как у
  существующей кнопки экспорта.
- Чистый маппер без THREE/DOM — тестируется юнитами; скачивание — тот же паттерн,
  что у export-annotation-button (Blob + a[download]).

**Маппинг классов** — таблица в `lib/kitti-class-map.ts`:

```ts
const KITTI_TYPE_BY_CLASS_ID: Record<string, string> = {
  car: 'Car', pedestrian: 'Pedestrian', cyclist: 'Cyclist',
  truck: 'Truck', van: 'Van', misc: 'Misc',
}
```
Неизвестный id → `classes.find(id)?.label ?? classId` (без транслитерации —
строка type произвольная).

## Правила

- FSD вниз; без `any`; тексты UI на русском; форматирование чисел — `toFixed(2)`.
- Маппер не знает про справочник классов глобально — classes передаются параметром
  (тестируемость, единообразие с mapToAnnotationV1).

## Швы под будущее

1. `kitti-class-map.ts` — точка расширения для пользовательского маппинга классов
   (M9+): таблица вынесена отдельно.
2. nuScenes (#55) — отдельный маппер; общий код форматирования чисел/скачивания
   минимален, дублирование приемлемо до третьего формата.
3. bbox/alpha остаются заглушками до появления изображений/калибровки (за пределами
   roadmap); структура строки уже содержит все поля — парсеры не сломаются.

## Тестирование

- Unit `map-to-kitti`: маппинг классов (известный/label/сырой id), z-bottom-сдвиг,
  `rotation_y = −yaw`, нормализация углов (yaw=3π → −π…π), toFixed(2), пустой
  список → пустая строка, несколько объектов → N строк, rx/ry игнорируются.
- Component: кнопка формирует download с именем `*_kitti.txt` и содержимым маппера.
- Регрессия: agent:check + e2e критический путь зелёные.

## Не входит (YAGNI)

- Импорт KITTI, per-frame нумерация файлов (000000.txt), 2D bbox, реальные
  truncated/occluded/alpha, camera-калибровка, пользовательский маппинг классов
  в UI, валидация «KITTI-совместимости» классов.
