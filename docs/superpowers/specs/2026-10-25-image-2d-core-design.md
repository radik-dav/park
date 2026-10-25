# M11: 2D-ядро — сцены-изображения, базовые формы, схема v2, COCO/YOLO

Дата: 2026-10-25. Статус: черновик на одобрении.
Источник: `docs/research/2026-10-25-universal-annotator-annotation-types.md` (план одобрен).

## Контекст

Сейчас продукт одномодальный: сцена = облако точек, геометрия = только cuboid,
`scene.sourcePointCloud` — единственный источник, `formatVersion = 1.0.0`,
валидация документов на backend по `pca-annotation.v1.schema.json`
(`application/validation.rs`), сцена идентифицируется по
`sourcePointCloud.relativePath`. Классы, ревизии, review workflow, автосейв,
библиотека сцен — модально-нейтральные и переиспользуются без изменений.

Цель M11: изображения как полноценные сцены + базовые 2D-формы
(bbox, polygon, polyline, points, tag) + мультимодальная схема v2 +
экспорт COCO/YOLO. Не-цели: маски, skeleton, rotated bbox (M12), видео (M13),
tiled deep-zoom, AI-assist, импорт изображений с HuggingFace (шов есть).

## Решение 1: схема v2 — аддитивное обобщение, а не новый формат

**Вариант A (рекомендую):** `pca-annotation.v2.schema.json` как надмножество v1.
**Вариант B:** v1 оставить навсегда, 2D-формы писать в отдельный документ —
два exchange-формата, расползание экспортов. Отклонено.

Контракт v2:

- Корень: `formatVersion = "2.0.0"`, прежние `export`, `classDefinitions`,
  `objects`, плюс опциональный `tags: string[]` (метки на всю сцену).
- `scene.source` обобщается через `oneOf`: `sourcePointCloud` (как в v1)
  | `sourceImage` (`relativePath` | `uri` | `storageKey`, опционально
  `width`, `height` в пикселях — фиксируются при импорте, нужны COCO/YOLO).
- `objects[].geometry` → `oneOf`: `cuboid` (v1 без изменений) |
  `rect` (`{ x, y, width, height }` в пикселях изображения) |
  `polygon` (`points: [{x,y}…]`, ≥ 3) | `polyline` (≥ 2) |
  `point` (`{ x, y }`). Координаты — float, система координат: левый верх
  изображения, ось Y вниз (конвенция COCO).
- Совместимость: **чтение v1 навсегда**; при загрузке v1-документ мигрируется
  в памяти в v2-модель (тривиально: ветка `sourcePointCloud` и `cuboid`
  совпадают). **Запись всегда v2.** Хранимые в SQLite документы не
  переписываются массово — обновляются лениво при следующем сохранении.
- Правило проекта меняется: «экспорт/импорт — по схеме v1» → «по схеме
  v2 (запись), v1 (чтение)». AGENTS.md/README обновляются в том же PR.
- Backend валидация: выбор схемы по `formatVersion` (`1.x` → v1, `2.x` → v2,
  иное → 422), обе схемы `include_str!` (Docker context уже копирует
  `docs/schemas`, #117).

## Решение 2: модель сцены в web — discriminated union

- `entities/scene`: `SceneKind = 'point_cloud' | 'image'`;
  `SceneData = PointCloudSceneData | ImageSceneData`
  (`{ kind: 'image', image: HTMLImageElement|ImageBitmap, width, height }`).
- `main.tsx` и app-view-store переключают редактор по `scene.kind`:
  `widgets/point-cloud-viewer` | новый `widgets/image-viewer`.
  Общие (сайдбар объектов, классы, шапка, статус-бар, review) — выносятся
  по мере необходимости, без большого «рефакторинга всего».
- Документ аннотаций в сторе — v2-модель (`entities/annotation` с
  `geometry` union); cuboid-специфика остаётся в `entities/cuboid-annotation`.
- Импорт: тот же `features/import-point-cloud` обобщается до
  `features/import-scene` (или добавляется соседний `import-image` с
  переиспользованием overlay/worker-прогресса; решение по диффу, без
  дублирования логики). Валидация расширений: `jpg/jpeg/png/webp` (и `bmp`? —
  нет, минимум). Лимит размера — тот же 512 МБ; чтение размеров через
  `createImageBitmap` (без новых зависимостей).
- Открытие из библиотеки: `GET /api/scenes` возвращает `kind`
  (из `SceneMeta`); local-file — строгое сопоставление имени, как сейчас.
  `/api/scenes/{id}/cloud` остаётся универсальным файловым endpoint'ом
  (ServeFile не зависит от модальности) — шов под HF-изображения.

## Решение 3: рендер и редактирование 2D — plain Canvas, без новых зависимостей

**Вариант A (рекомендую):** `widgets/image-viewer` на Canvas 2D:

- Пан/зум как в viewer (колесо — зум к курсору, drag — пан), `devicePixelRatio`.
- Слои: изображение → формы → активная форма/вершины (один canvas,
  перерисовка по rAF; при >5k форм — spatial index, не в M11).
- Hit-testing: собственные чистые функции `lib/hit-test.ts`
  (point-in-polygon, distance-to-segment, rect/vertex handles) — легко
  unit-тестируются без DOM.
- Инструменты: `select`, `rect` (drag), `polygon`/`polyline`
  (клик-точки, Enter/двойной клик — завершить, Esc — отмена, Backspace —
  удалить последнюю вершину), `point` (клик), `tag` (чипы классов на сцену).
- Редактирование: перемещение формы целиком, вершины/ручки rect, удаление;
  undo/redo — через существующий механизм команд (расширяется на 2D-команды).

**Вариант B:** Three.js ортокамера для 2D — единый движок с 3D, но лишняя
сложность камеры/пикинга и текстур; **Вариант C:** SVG — проще старт, но
производительность на сложных полигонах хуже и противоречит принципу
«производительность — приёмочный критерий». Отклонены.

## Решение 4: экспорт COCO и YOLO

- `features/export-coco`: COCO JSON (`images`, `annotations`, `categories`):
  bbox ← rect (xywh), segmentation ← polygon (и rect как 4-точечный полигон? —
  нет: только polygon; rect → только bbox), points → keypoints не экспортируем
  (COCO keypoints требует скелета — M12), polyline → не входит в COCO
  (предупреждение в UI при наличии). `info`/`licenses` минимальные.
- `features/export-yolo`: zip с `labels/<scene>.txt` на изображение
  (`class_id x_center y_center w h`, нормализация 0..1 по width/height) +
  `classes.txt` из справочника классов; polygon/polyline/point не
  экспортируются (предупреждение), tag — нет.
- Нативный экспорт v2 JSON — всегда полный (все формы и tags).
- KITTI/nuScenes остаются только для point_cloud сцен (кнопки экспорта
  фильтруются по `scene.kind`).

## Изменения backend

- `domain/scene.rs`: `SceneMeta` извлекается из `sourcePointCloud` **или**
  `sourceImage`; `kind: SceneKind` в `SceneSummary`; ключ сцены по-прежнему
  `source.relativePath` (единый неймспейс имён: запрет коллизии имени сцены
  между модальностями — upsert-логика уже единая).
- Валидация v1+v2 по `formatVersion`; интеграционные тесты: v1 сохраняется
  и читается, v2 image-документ проходит, невалидная геометрия → 422,
  неизвестная `formatVersion` → 422.
- Миграций БД не нужно (документ — JSON, `SceneMeta` вычисляется).

## Этапы реализации (отдельные issues, ветки по правилам)

1. **Схема v2 + backend** (schema, examples, validation, SceneMeta/kind,
   AGENTS/README). Независимо от UI — можно параллельно с (2).
2. **Сцены-изображения + viewer** (импорт, открытие, пан/зум, пустой
   редактор, `SceneData` union). Зависит от (1) только типами — параллельно
   по договорённому контракту, слияние после (1).
3. **2D-формы и редактирование** (инструменты, hit-test, undo/redo,
   автосейв v2). Зависит от (2).
4. **COCO/YOLO экспорт + e2e** (критический путь: импорт изображения →
   bbox → экспорт COCO; строка в perf-benchmark не требуется, но замер
   отзывчивости viewer на 1k форм — вручную задокументировать в PR).

## Тестирование

- Schema: валидные/невалидные примеры v1/v2 (`examples/annotation-v2.json`),
  ajv-проверка в CI по аналогии с v1.
- Rust: integration на v1+v2+422, `SceneMeta` для image.
- Web unit: геометрия/hit-test, миграция v1→v2, нормализация YOLO,
  COCO-маппинг, команды undo/redo 2D.
- E2E (порты по правилам): image → bbox → COCO; регресс point-cloud пути.

## Риски

- Расползание v1/v2 в экспортёрах — лечится единым `entities/annotation`
  маппером «документ ↔ внутренняя модель» и тестами миграции.
- Регресс 3D-пути при обобщении `SceneData` — e2e point-cloud обязателен.
- Размер изображений: >100 Мп даст фриз при decode — в M11 ограничение
  мягкое (предупреждение), deep-zoom — отдельная веха.
