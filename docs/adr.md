# Architecture Decision Record (ADR)

## ADR-001: Technology Stack & Architecture

**Status:** Accepted  
**Date:** 2026-03-17  
**Author:** Radik's Assistant

### Context

We are building a data annotation platform similar to CVAT/Label Studio for processing point clouds and other data types.

### Decision

**Backend:** Rust for high-performance data processing  
**Frontend:** React 19 with Vite  
**Visualization:** Three.js / Three.bm (point cloud rendering)  
**Architecture:** Feature-Sliced Design (FSD)  
**Design Principles:** SOLID, KISS, DRY

### Consequences

- ✅ High performance for point cloud processing
- ✅ Modular, maintainable codebase
- ✅ Fast frontend development with React
- ⚠️ Need to implement WebAssembly for browser-based point cloud processing

---

## ADR-002: Point Cloud Processing Strategy

**Status:** Proposed  
**Date:** 2026-03-17

### Context

Platform must handle point clouds and other data types efficiently.

### Decision

Use Rust + WASM for backend processing, Three.js for browser visualization.

### Research Needed

- [ ] Find Rust point cloud libraries (PCL bindings, Open3D bindings)
- [ ] Compare Three.js vs Three.bm for point clouds
- [ ] Research existing WASM-based point cloud processors

---

## ADR-003: Annotation Platform Competitors Analysis

**Status:** Pending  
**Date:** 2026-03-17

### Context

Need to understand market landscape and feature gaps.

### Decision

Research: CVAT, Label Studio, SuperAnnotate, Roboflow, Scale AI, Hugging Face Datasets

### Tasks

- [ ] Document feature comparison
- [ ] Identify gaps our platform can fill
- [ ] Define MVP feature set

---

## ADR-004: FSD Structure Definition

**Status:** Proposed  
**Date:** 2026-03-17

### Context

Applying Feature-Sliced Design to monorepo structure.

### Decision

```
projects/
  shared/       # Shared types, utilities
  app/          # Main application
  web/          # Frontend
  api/          # Backend API (Rust)
```

### Tasks

- [ ] Create package.json with monorepo setup
- [ ] Define shared interfaces
- [ ] Setup repository structure

---

## ADR-005: браузерный 3D viewer облака точек (Three.js)

**Status:** Accepted  
**Date:** 2026-05-10

### Context

Нужно стабильно отображать загруженное облако точек в UI с удобной навигацией и приемлемой производительностью на больших выборках.

### Decision

- Рендер через **Three.js**: `WebGLRenderer`, `PerspectiveCamera`, сцена с базовым освещением (ambient + hemisphere + directional).
- Облако — **`THREE.Points`** + `BufferGeometry` с атрибутами `position` и `color` (vertex colors: градиент по Z).
- Навигация — **`OrbitControls`** (rotate / pan / zoom), демпфирование включено.
- Подгон камеры к **bounding sphere** геометрии после загрузки.
- Адаптивный размер рендера — **`ResizeObserver`** на контейнер.
- Ориентир производительности ~**1M точек ≥30 FPS**: зависит от GPU; настройки рендера (отключённый multisampling, ограничение `devicePixelRatio`, размер точки) оптимизируют общий случай.

### Последствия

- Одна отрисовка через draw call без инстансирования — предсказуемо до лимита fill-rate/size аттеньюации.
- Дальнейшие улучшения (LOD, потоковая подвыборка, Potree/Octree) выносятся за рамки текущего MVP viewer.

---

## ADR-006: Cuboid-аннотации в браузере (TransformControls)

**Status:** Accepted  
**Date:** 2026-05-10

### Context

Нужно размечать экземпляры 3D-кубоидов поверх point cloud в UI (issue #5).

### Decision

- Хранение аннотаций в Zustand-срезе `widgets/cuboid-annotation` (id, className, позиция, euler-rotation в радианах, масштаб).
- Визуализация: один `THREE.Group` на бокс, невидимый `Mesh` (raycast) + `LineSegments` по `EdgesGeometry` для контура; цвет рёбер зависит от выделения.
- Манипуляция: `TransformControls` из `three/examples/jsm`, режим translate/rotate/scale синхронизируется со store; во время перетаскивания `OrbitControls` отключаются.
- Выбор: короткий ЛКМ без заметного перемещения указателя + raycast по hit-мешам боксов (клик по пустоте снимает выделение).
- Сайдбар: список, поля численных свойств, класс текста; координаты и масштаб в мировых единицах, углы в UI в градусах с конвертацией в радианы для Three.js.
- При смене или сбросе point cloud сессия cuboid’ов очищается.

### Последствия

- Производительность не рассчитана на тысячи одновременных боксов без инстансинга; для MVP допустимо десятки—сотни.
- Экспорт в exchange JSON v1: `features/export-annotation` (`mapToAnnotationV1`, кнопка в viewer); формат — `docs/annotation-schema-v1.md`.
- При смене point cloud сессия cuboid’ов сбрасывается через `features/import-point-cloud/lib/apply-scene-import.ts` (вызывается из корневого `App`).

---

## ADR-007: Панель списка cuboid-аннотаций (issue #6)

**Status:** Accepted  
**Date:** 2026-05-11

### Context

Нужен явный UX для управления всеми боксами: список, выбор из списка, удаление строки, актуальный счётчик аннотаций.

### Decision

- Виджет `CuboidAnnotationListPanel` (`widgets/cuboid-annotation/ui/`): заголовок **«Список аннотаций (n)»**, строки с сокращённым id (`title` с полным), класс, кнопка **«Удалить`** (без случайной смены выбора через `stopPropagation`).
- Выбор строки через `selectCuboid(id)`; реакция списка и сцены уже синхронизированы общим Zustand-слайсом и подпиской в viewer (ADR-006).
- Корневой заголовок сайдбара **«Cuboid аннотации (n)»** дублирует счётчик для общей панели инструментов.

### Последствия

- Дублирование числа аннотаций в двух заголовках допустимо для разных блоков интерфейса; при желании счётчик в корне можно убрать, оставив только списочный заголовок.

---

## Next Steps

1. Complete ADR-003 (competitors research)
2. Finalize repository structure
3. Create project templates
4. Setup development environment

---

## ADR-008: App-shell UI (dark-first), дизайн-токены, lucide-react

**Status:** Accepted  
**Date:** 2026-10-07

### Context

UI MVP собран на разрозненных slate-*/dark:-классах без системы: viewer зажат в узкую полосу,
нет иконок и статус-бара, есть баг контраста disabled-кнопки в тёмной теме. Цель — интерфейс
уровня современных AI-инструментов (Cursor/Linear): viewer как центр рабочего пространства (issue #66).

### Decision

- App-shell: header (toolbar) 48px, viewer на всю область, правая панель 360px (схлопываемая),
  статус-бар 28px; импорт — dropzone-overlay внутри viewer.
- Семантические дизайн-токены в `@theme` (Tailwind v4) поверх CSS-переменных: base/surface/raised/
  edge/fg/muted/accent/accent-hover/accent-fg/danger; тёмная тема первична, переопределяется в `.dark`.
  Прямые slate-*/dark:-классы в компонентах запрещены.
- Иконки — зависимость `lucide-react` (tree-shakeable, стандарт де-факто у AI-инструментов).
- Примитивы в `shared/ui`: Button, IconButton, SegmentedControl, Toolbar, Panel, StatusBar,
  EmptyState, Kbd. Новый widget `app-shell` (AppHeader, AppStatusBar).
- Сторы, схема аннотаций, API и WASM-парсинг не меняются — только презентационный слой.

### Последствия

- Спека: `docs/superpowers/specs/2026-10-07-ui-redesign-app-shell-design.md`.
- e2e критического пути сохраняет якоря (`#point-cloud-file-input`, «Добавить бокс» и пр.).
- Новые UI-зависимости (Radix/shadcn) по-прежнему запрещены без отдельного ADR.

---

## ADR-009: Хранилище аннотаций — SQLite (sqlx) вместо JSON-файлов

**Status:** Accepted  
**Date:** 2026-10-09

### Context

Файловое хранилище `{STORAGE_PATH}/annotations/*.json` не масштабируется: реестр сцен
(issue #43), история ревизий (#45), конкурентность. Нужна транзакционная запись и запросы
по метаданным. MVP — single-user, self-hosted; multi-user — не раньше M10.

### Decision

SQLite через sqlx 0.8 (runtime-запросы, миграции `sqlx::migrate!()`, WAL, foreign_keys).
Схема: `scenes` (scene_key UNIQUE = relativePath, метаданные) + `annotation_documents`
(document TEXT — JSON схемы v1, счётчик revision). Хранилище за трейтом
`AnnotationRepository` (domain/application/infrastructure, без CQRS).
`DATABASE_URL` заменяет `STORAGE_PATH` (по умолчанию `sqlite:./storage/pca.db`).
Существующие JSON-файлы мигрируются бинарником `import-storage`.
REST-контракт `POST/GET /api/annotations` не меняется.

### Consequences

- ✅ Транзакционный upsert сцены + документа; счётчик revision — задел под #45.
- ✅ Zero-ops: БД — файл, docker compose без дополнительных сервисов.
- ✅ Трейт-абстракция: переход на PostgreSQL в M10 локализован в infrastructure.
- ⚠️ Single-writer SQLite — достаточно для MVP, ограничение для multi-user (M10).
- ⚠️ Старые JSON-файлы не подхватываются автоматически — нужен запуск `import-storage`.

---

## ADR-010: Реестр сцен — API, экран библиотеки, шов под server-side источники

**Status:** Accepted  
**Date:** 2026-10-13

### Context

Сцена существует только в браузере (identity — имя файла). Нужны реестр на backend и UI
библиотеки (issue #43). Backend не хранит облака точек — только аннотации; продуктовая цель
— платформа уровня CVAT/Label Studio (разные типы данных, multi-user в M10).

### Decision

- `GET /api/scenes` (id, sceneKey, fileName, format, source, objectCount, updatedAt;
  сортировка updated_at DESC) и `DELETE /api/scenes/{id}` (числовой id; каскад удаления
  документа в транзакции — SQLite не даёт добавить CASCADE к существующему FK).
- Миграция 0002: `object_count` в `annotation_documents`, пишется при save.
- UI: экран библиотеки (не модалка и не панель — вырастет: фильтры, статусы ревью в M10);
  переключение `library | editor` через zustand, без роутера.
- Открытие сцены — повторный выбор файла с диска; строгое сопоставление `file.name ===
sceneKey`, несовпадение блокируется с сообщением. Аннотации подхватывает существующий
  restore-механизм.
- Шов под будущее: `source: 'local-file'` в `SceneSummary`; фича `open-scene` инкапсулирует
  получение байтов облака — server-side источники (M8+) не изменят библиотеку и API списка.

### Consequences

- ✅ Библиотека — точка роста под M8–M10 без переделки каркаса.
- ✅ REST-контракт аннотаций и e2e критический путь не изменились.
- ⚠️ Открытие сцены требует наличия файла на диске — до server-side хранения облаков.
- ⚠️ Переименование файла на диске разрывает связь — отдельная будущая задача.

---

## ADR-011: История ревизий аннотаций — полные копии, монотонные номера, лимит через env

**Status:** Accepted  
**Date:** 2026-10-14

### Context

Каждое автосохранение затирало предыдущую версию документа (issue #45). Нужны история
с чтением через API и настраиваемая глубина; UI истории — отдельная будущая задача.

### Decision

- Таблица `annotation_revisions`: полная копия документа на save, PK `(scene_id, revision)`.
  Не diff: документы мелкие (~10–50 КБ, только кубоиды); реконструкция цепочек патчей
  не окупается и добавляет класс отказов.
- Ревизия пишется и чистится в транзакции `save()`; номера монотонны, после очистки
  в начале истории «дырки» (номер — identity, не позиция).
- Лимит: env `ANNOTATION_REVISION_LIMIT` (u32, дефолт 50, 0 = безлимит), fail-fast при
  невалидном значении.
- Отката-эндпоинта нет: restore-as-new-revision через обычный POST (как в CVAT) —
  откат сам становится ревизией.
- Бэкфилл legacy-документов (БД до 0003) — идемпотентный шаг в `connect()`,
  а не SQL-миграция: покрывается unit-тестом.
- API: `GET /api/annotations/{scene_id}/revisions` (метаданные, revision DESC),
  `GET .../revisions/{n}` (полный документ; 404 «Ревизия не найдена»).

### Consequences

- ✅ История готова для UI (M9) без доработки backend; откат — без нового write-API.
- ✅ Трейт `AnnotationRepository` расширен — PostgreSQL-переход (M10) локализован.
- ⚠️ Безлимит (`0`) линейно растит БД — осознанная опция, дефолт 50 защищает.

---

## ADR-012: HuggingFace-импорт — кеш на FS, пиннинг ревизии, идемпотентный download

**Status:** Accepted  
**Date:** 2026-10-16

### Context

Сцена существовала только как локальный файл (ADR-010). M8 добавляет импорт с
HuggingFace (issue #50): backend-клиент, кеш, отдача облака фронту.

### Decision

- Облака — файлы в `{STORAGE_PATH}/clouds/{owner}/{dataset}/{path}` (зеркалит HF),
  метаданные — в SQLite (`scenes.source`, `cloud_path`, `hf_revision`, миграция 0004).
  Не BLOB: файлы до 512 МБ, стриминг через `ServeFile` (Range из коробки — шов под COPC).
- Скачивание пиннится на commit SHA датасета; повторный импорт идемпотентен —
  файл не перекачивается, аннотации не «уплывут» при обновлении датасета на HF.
- `HF_TOKEN` только в backend (env, опционален); тело ответов HF в ошибки не копируется.
- Валидация до скачивания: расширение (pcd/ply/las/laz → 422), размер из tree/lfs
  метаданных (≤512 МБ → 413); defense-in-depth — повторная проверка после скачивания.
- Швы: трейт `HuggingFaceClient`, `CloudStore`, `scenes.source` — открытое множество,
  раскладка clouds/ — корень для LOD-тайлов (M7).

### Consequences

- ✅ Импорт работает end-to-end без UI: download → реестр → `GET /api/scenes/{id}/cloud`.
- ✅ SSE (#51) и UI (#52) не несут инфраструктурной работы.
- ⚠️ Кеш без eviction — рост диска; осознанно отложено (YAGNI до M10).
- ⚠️ Обновление сцены при смене датасета — отдельная фича (hf_revision — задел).

---

## ADR-013: SSE-импорт — потоковое скачивание, отмена по разрыву соединения

**Status:** Accepted  
**Date:** 2026-10-16

### Context

`POST /api/huggingface/download` (ADR-012) синхронный: файл до 512 МБ качался
целиком в память, прогресса и отмены нет. Issue #51 требует SSE-стрим по спеке
`docs/roadmap-huggingface-import.md` с отменой.

### Decision

- `POST /api/huggingface/import` `{ owner, dataset, paths[] }` → `text/event-stream`
  (`axum::response::sse` + `tokio::sync::mpsc`). События — serde tagged enum
  `ImportEvent`: `file_started` / `file_progress` / `file_completed` / `import_done` /
  `error`. Дополнения к спеке roadmap: `file_completed.sceneId` (UI открывает сцену
  без лишнего запроса), `error.filename` (понятно, какой файл упал). `filename` —
  полный путь в датасете (`data/scene.pcd`), чтобы UI различал одноимённые файлы.
- Потоковое скачивание: `HuggingFaceClient::download_file_streaming` (reqwest
  `bytes_stream`); `CloudStore::write_streaming` пишет чанки в `{file}.part` с
  атомарным rename в финальный путь; при ошибке/отмене `.part` удаляется. Старый
  `download_file` (целиком в память) удалён из трейта — `download` и `import`
  делят одно ядро `import_one` (два фасада: JSON / SSE).
- Отмена = разрыв SSE-соединения: send в закрытый канал → `ImportError::Cancelled`
  → останов без `import_done`, файл и запись в реестре не остаются. Job-реестр и
  `DELETE`-эндпоинт не вводятся (нужны только при multi-user, M10).
- Ошибка одного файла → событие `error`, импорт остальных продолжается;
  `import_done.total` — число успешных. Ревизия датасета пиннится один раз на запрос.
- Прогресс шлётся `try_send`: при переполненном буфере промежуточное значение
  пропускается (следующий чанк пришлёт свежее) — стрим не блокирует скачивание.
- Лимит 512 МБ проверяется дважды: по tree-метаданным до скачивания и по факту
  байт в `on_chunk` (превышение → abort + `TooLarge`).

### Consequences

- ✅ UI (#52) получает готовый стрим прогресса с отменой «из коробки» (закрытие
  EventSource/fetch).
- ✅ Пиковая память не зависит от размера файла; `.part`-файлы не скапливаются.
- ⚠️ Окно между `rename` и записью в реестре при отмене — файл без сцены;
  повторный импорт перезапишет (идемпотентность). Приемлемо.
- ⚠️ Переподключение к стриму (`Last-Event-ID`) не поддержано — шов описан,
  реализация отложена до multi-user.

---

## ADR-014: UI HuggingFace-импорта — fetch-SSE, открытие сцены через /cloud, shared/api

**Status:** Accepted  
**Date:** 2026-10-16

### Context

Backend M8 готов (#50, #51): search/tree/download/import(SSE)/cloud. Нужен UI (issue #52).
В проекте не было wizard-диалогов, SSE на клиенте и способа открыть server-side сцену
(«открыть» означало повторный выбор локального файла).

### Decision

- Фича `features/import-from-huggingface/`: кнопка в шапке библиотеки сцен, диалог-wizard
  (поиск → дерево → прогресс) по образцу ConfirmDialog; состояние — zustand-стор.
- SSE читается через `fetch` + `ReadableStream` (`parseSseStream`): EventSource не
  поддерживает POST. Отмена = `AbortController.abort()` — backend чистит `.part` (ADR-013).
  На шаге прогресса клик по подложке диалог не закрывает.
- Открытие HF-сцены (`source='huggingface'`): `GET /api/scenes/{id}/cloud` → File →
  WASM-парсинг → тот же `applySuccessfulSceneImport`. Идентичность аннотаций — `sceneKey`
  (`huggingface/{owner}/{dataset}/{path}`), чтобы аннотации попадали в строку реестра,
  созданную импортом (для локальных сцен идентичность — fileName, как раньше).
- Базовый URL API вынесен в `shared/api/base-url.ts`; фичи scene-library,
  autosave-annotations, delete-scene, import-from-huggingface используют его
  (четвёртая копия хелпера — порог для выноса).

### Consequences

- ✅ Полный круг: поиск датасета → импорт с прогрессом → сцена в реестре → открытие
  во вьювере без локального файла.
- ✅ `parseSseStream` переиспользуем для будущих SSE-эндпоинтов (M7).
- ⚠️ Отображение имени HF-сцены в статус-баре — полный sceneKey (длинный);
  человекочитаемое отображение — отдельная polish-задача (M9).
- ⚠️ Дублирование сцен возможно, если один и тот же файл импортирован и с диска, и с HF
  (разные scene_key) — осознанно, разрешение дублей не входит в M8.

---

## ADR-015: Справочник классов в backend, стабильные slug-id, classId в аннотации

**Status:** Accepted  
**Date:** 2026-10-17

### Context

Класс аннотации был свободным текстом (`className`): опечатки плодили «классы»,
цветов не было, экспорту KITTI/nuScenes (#54/#55) не на что опереться. Схема v1 уже
предусматривала `classDefinitions` и `object.class = {id} | {label}` (спека
`docs/superpowers/specs/2026-10-17-class-definitions-design.md`).

### Decision

- Глобальный справочник в backend: таблица `class_definitions` (id-slug PK,
  label UNIQUE, color #RRGGBB) + CRUD `GET/POST /api/classes`,
  `PUT/DELETE /api/classes/{id}` (миграция `0005`, seed из 6 KITTI-подобных классов).
  Не localStorage (теряется), не только в документе (классы разъезжаются между сценами).
- Аннотация хранит `classId` (ссылка); slug неизменяем после создания, правятся
  label/color. Удаление класса не трогает документы — в них остаётся снимок.
- Экспорт v1: `object.class = {id}` + в документ встраиваются только использованные
  `classDefinitions` (документ самодостаточен). Загрузка: `{id}` — как есть;
  `{label}` (старые документы) и неизвестные документные `classDefinitions` —
  авто-регистрация в справочнике (slugify + детерминированная палитра по hash id).
- UI: `features/annotation-classes/` — ClassSelect с цветными маркерами и
  «+ Новый класс», менеджер справочника (диалог), цвет рёбер кубоида = цвет класса
  (выделение — акцент поверх, как раньше).

### Consequences

- ✅ Стабильные slug-id — основа маппинга KITTI/nuScenes (#54/#55) и проверки
  соответствия классов при экспорте.
- ✅ Миграция старых документов без потерь: label авто-регистрируется, cuboid
  получает classId.
- ✅ При multi-user (M10) справочник расширяется owner/project scope миграцией —
  таблица глобальная, шов оставлен.
- ⚠️ Гонка авто-регистрации при параллельных restore возможна (два одинаковых label
  → два POST) — backend отвечает 409, стор откатывает; для single-user MVP приемлемо.
- ⚠️ Без backend (офлайн) classId остаётся сырым label — аннотации не теряются,
  но цвета/label показываются в fallback-режиме до переподключения.

---

## ADR-016: Экспорт KITTI — velodyne-конвенция, z-bottom, rotation_y = −yaw

**Status:** Accepted  
**Date:** 2026-10-18

### Context

Нужен экспорт в KITTI label format (issue #54): строка
`type truncated occluded alpha bbox(4) h w l x y z rotation_y`. Инструмент
lidar-only: изображений и калибровки камеры (Velo2Cam) нет — camera-фрейм KITTI
недостижим, 2D-поля (bbox, alpha, truncated, occluded) не вычисляются.

### Decision

- **Координаты — KITTI-velodyne конвенция** (z-up lidar-фрейм, как в схеме v1
  `scene.metadata.upAxis = z`): `location = (x, y, z − h/2)` — KITTI хранит центр
  нижней грани; `h w l = sz sy sx`; `rotation_y = −yaw_z` (у KITTI ось y вниз,
  поворот по часовой сверху), нормализация в (-π, π]. Camera-фрейм без калибровки
  не экспортируем.
- **Классы:** slug → KITTI type по таблице (`kitti-class-map.ts`: car→Car,
  pedestrian→Pedestrian, cyclist→Cyclist, truck→Truck, van→Van, misc→Misc);
  неизвестный id → label из справочника → сырой id (формат допускает произвольные
  type-строки).
- **2D-поля — заглушки:** truncated=0.00, occluded=0, bbox=`0 0 0 0`,
  alpha=rotation_y (без камеры не вычисляется). Так экспортируют lidar-only
  аннотаторы (SUSTechPOINTS и др.); парсеры OpenPCDet/mmdetection3d читают.
- rx/ry кубоида игнорируются: KITTI-боксы вертикальные (yaw-only).

### Consequences

- ✅ Совместимость с OpenPCDet/mmdetection3d для 3D-детекции: размеры, позиция
  (нижняя грань), yaw — полноценны.
- ✅ Чистый маппер `features/export-kitti/lib/map-to-kitti.ts` без THREE/DOM —
  полностью покрыт юнитами.
- ⚠️ Файлы НЕ пригодны для 2D/мультимодального обучения (bbox нулевые) — это
  осознанное ограничение lidar-only инструмента, снимается только с появлением
  изображений и калибровки.
- ⚠️ Наклонные боксы (rx/ry ≠ 0) экспортируются как вертикальные с потерей наклона.

## ADR-017: Экспорт nuScenes — zip devkit-таблиц, детерминированные токены

**Status:** Accepted  
**Date:** 2026-10-18

### Context

Нужен экспорт в формат nuScenes (issue #55). Devkit ожидает реляционный набор
из 13 JSON-таблиц (`category`, `instance`, `sample_annotation`, `scene`,
`sample`, `sample_data`, `ego_pose`, `calibrated_sensor`, `sensor`, `log`,
`attribute`, `visibility`, `map`) в папке версии (`v1.0-mini/` и т.п.).
Инструмент single-scene, lidar-only: один загруженный файл = одна сцена с
одним sample; изображений, калибровки и GPS нет.

### Decision

- **Артефакт — zip** (fflate `zipSync`, браузерный, без сервера) с папкой
  `v1.0-pca/`: пользователь распаковывает и указывает devkit `dataroot` на корень.
  13 таблиц, даже пустые (`attribute.json`, `map.json`) — devkit читает все.
- **Токены — детерминированные:** sync-хеш cyrb128 от строки
  `pca-nuscenes:<тип>:<ключ>` → 32 hex-символа. Повторный экспорт той же сцены
  даёт идентичные токены — diff-дружелюбно, без UUID-генератора.
- **Координаты:** translation = центр бокса как есть (z-up, схема v1); size
  `[sy, sx, sz]` = `[w, l, h]` nuScenes; кватернион `[cos(yaw/2), 0, 0, sin(yaw/2)]`
  из yaw_z **без инверсии знака** (у nuScenes z-up, как у нас); rx/ry игнорируются.
- **attribute_tokens = []:** у нас нет атрибутов (parked/moving и т.п.);
  `visibility_token = '1'` + полная таблица из 4 записей для валидности ссылок.
- **Синтетические ego_pose/calibrated_sensor:** identity-поза, LIDAR_TOP —
  иначе devkit не загрузит сцену. timestamp = 0 (один кадр).
- **Категории:** slug → полное имя nuScenes (`nuscenes-category-map.ts`:
  car/van→vehicle.car, truck→vehicle.truck, pedestrian→human.pedestrian.adult,
  cyclist→vehicle.bicycle, misc→movable_object.debris); неизвестный id → label
  справочника → сырой id, категория создаётся на лету с токеном от имени.

### Consequences

- ✅ Zip открывается nuscenes-devkit (`NuScenes(dataroot=..., version='v1.0-pca')`)
  и mmdetection3d-конвертером: все обязательные ссылки между таблицами валидны.
- ✅ Повторный экспорт детерминирован — удобно сравнивать выгрузки в git/diff.
- ⚠️ Одна сцена = один sample: для последовательностей (tracking) формат
  пригоден частично — prev/next пустые.
- ⚠️ Атрибуты и уровень видимости не переносятся (у нас их нет в модели).

## ADR-018: Пресеты камеры и дублирование боксов — стор-команды, Blender-клавиши

**Status:** Accepted  
**Date:** 2026-10-19

### Context

Issue #56: нужны пресеты камеры (сверху/спереди/сбоку — кнопки и клавиши) и
дублирование выбранного бокса (`Ctrl+D` + кнопка). Камера и OrbitControls —
локальные переменные `useEffect` в `widgets/point-cloud-viewer`, снаружи
недоступны; команды приходят из `features` (шорткаты, кнопки шапки).

### Decision

- **Канал команд камере — zustand-стор** `features/camera-presets/model`:
  `pendingPreset: { preset, seq }`, viewer подписывается и применяет.
  `seq` — монотонный счётчик, чтобы повторное нажатие того же пресета
  срабатывало. Отклонён `CustomEvent` на window: нетипизированно, не в стиле
  проекта. FSD легально: `widgets → features`.
- **Пресет сохраняет дистанцию до цели:** меняется только направление
  (top=`+Z` с эпсилон-сдвигом по −Y против вырождения up-вектора, front=`−Y`,
  side=`+X`); `controls.target` не трогаем, переход мгновенный (без tween).
- **Клавиши — Blender-конвенция:** `1` спереди, `3` сбоку, `7` сверху
  (буквы `G/R/S/T` заняты или рядом с занятыми). Плюс три `IconButton` в шапке.
- **Дублирование — `duplicateCuboid(id)` в сторе боксов:** копия с новым id,
  смещение вдоль локальной оси X на `scale.x` (fallback 1 м), classId/rotation/
  scale без изменений, копия выделяется, история undo/redo — общий механизм
  `addCuboid`. Хоткей `Ctrl/Cmd+D` с `preventDefault` + кнопка «Дублировать»
  в панели «Свойства выделенного».

### Consequences

- ✅ Команды камере типизированы и покрыты юнитами без WebGL.
- ✅ Дублирование бесплатно участвует в undo/redo.
- ⚠️ `Ctrl+D` перекрывает «добавить в закладки» — стандарт для веб-редакторов.
- ⚠️ Мгновенный переход камеры; сглаживание (tween) — отдельная задача при
  желании.

## ADR-019: Измерение расстояний — снап к точкам, режим-переключатель, HTML-overlay

**Status:** Accepted  
**Date:** 2026-10-19

### Context

Issue #57: измерение расстояний — два клика по сцене → линия и значение в
мировых единицах; сброс по `Escape`/кнопке; инструмент не должен мешать
выделению боксов и манипулятору. До этого raycast в viewer работал только по
hit-мешам боксов; облако точек в picking не участвовало.

### Decision

- **Снап к ближайшей точке облака:** `raycaster.params.Points.threshold =
max(радиусСцены / 100, 1e-3)`, позиция ближайшего хита. Отклонена плоскость
  z=0 — измерение «в воздухе» мимо геометрии.
- **Режим-переключатель** `features/measure-distance` (стор: isActive, pointA,
  pointB): кнопка `Ruler` в шапке + клавиша `M`. Первый клик → A, второй → B,
  третий начинает заново. `Escape` в режиме: сначала сброс точек, повторный —
  выход из режима; снятие выделения бокса — только вне режима (хук шорткатов
  отдаёт Escape измерению первым, `escapeMeasureMode(): boolean`).
- **Визуал:** `THREE.Line` + маркеры-сферы (accent, depthTest false у линии) в
  отдельной группе; значение — HTML-overlay у середины, проекция midpoint каждый
  кадр в render-цикле, формат `formatDistance` (2 знака, ≥100 м — целые).
  Отклонён текст-спрайт в 3D (мыльный при зуме, не наследует тему).
- **Изоляция:** в режиме измерения pointer-up ставит точку и НЕ выделяет боксы;
  порог tap/drag и `transformDraggingFlag` переиспользованы; TransformControls
  не отключается. Курсор `crosshair` на canvas в режиме.

### Consequences

- ✅ Измерение строго по геометрии облака; подпись читаема при любом зуме.
- ✅ Конфликтов с выделением/манипулятором нет по построению (явная ветка).
- ⚠️ На разреженных облаках попадание в точку сложнее — threshold тюнингуем.
- ⚠️ Одно измерение за раз; ленточка измерений — отдельная задача.

## ADR-020: Аутентификация — локальные аккаунты, Bearer-сессии, серверное авторство

**Status:** Accepted  
**Date:** 2026-10-19

### Context

Issue #58 (M10): API и UI были открыты всем, кто достучался до порта; авторство
аннотаций не фиксировалось. Нужны аккаунты owner/annotator и закрытие всех
endpoints, но без превращения self-hosted MVP в enterprise-SSO.

### Decision

- **Локальные пользователи + сессии в SQLite:** таблицы `users`
  (`password_hash` argon2id PHC, nullable; `external_subject TEXT UNIQUE NULL`)
  и `sessions` (хранится `sha256` токена, TTL 30 дней, каскадное удаление).
  Nullable-хеш + external_subject — шов под OIDC: внешний пользователь без
  локального пароля, своя сессия выдаётся после callback; роутинг и UI
  расширяются (`/api/auth/oidc/start`, кнопка «Войти через SSO») без смены
  механизма сессий.
- **Endpoints:** `POST /api/auth/login` (единственный открытый) →
  `{token, user}`; `POST /api/auth/logout`; `GET /api/auth/me`;
  `GET/POST /api/users` — только owner. Все остальные маршруты требуют
  `Authorization: Bearer` (extractor `AuthUser`, `RequireOwner` для /api/users).
- **Bootstrap owner:** при пустой таблице users создаётся из
  `PCA_OWNER_USERNAME`/`PCA_OWNER_PASSWORD`; при пустой БД пароль обязателен.
  Секреты не выводятся в лог (обновлено security gate).
- **Авторство серверное:** `save_annotations` перезаписывает
  `export.annotator = auth_user.username` до валидации схемы — клиенту нельзя
  верить. UI тоже подставляет username в экспорт (mapToAnnotationV1), чтобы
  локальный файл совпадал с серверным.
- **Web:** `shared/api/api-client.ts` (`apiFetch`: Bearer из localStorage
  `pca.auth.token`, 401 → logout + экран логина; прямой fetch запрещён линтером
  вне api-client), `features/auth` (стор, LoginView, app-view += 'login'),
  все API-модули переведены на apiFetch.
- **CORS по env:** `PCA_CORS_ORIGINS` (через запятую), дефолт — dev :5173.
- **Отклонено:** JWT (нужна инвалидация → те же сессии, но сложнее), CQRS/
  разделение команд (оверхед для двух ролей), внешний IdP как обязательный
  (self-hosted MVP должен стартовать без интернета).

**Обновлено ADR-030 (#149):** транспорт Bearer/localStorage заменён
HttpOnly-cookie `park_session` (Bearer удалён без переходного периода); серверные
сессии, роли, авторство и OIDC-шов остаются в силе.

### Consequences

- ✅ API и UI закрыты без авторизации; авторство аннотаций — серверное.
- ✅ Миграция к OIDC не ломает сессии и схему БД (шов заложен).
- ⚠️ Токен в localStorage уязвим к XSS-угону — принято (React экранирует,
  dangerouslySetInnerHTML нет); httpOnly-cookie — возможное усиление позже.
- ⚠️ Нет смены пароля и удаления пользователей в UI — отдельная задача.

---

## ADR-021: Review workflow — статус на сцене, автосброс при правке, граф переходов

**Дата:** 2026-10-19
**Статус:** Accepted

### Context

Issue #59 (M10): после появления ролей (#58) нужен рабочий цикл ревью —
annotator размечает, owner принимает или отклоняет. Вопросы: где живёт статус
(сцена vs ревизия), что происходит при правке уже ревьюемой/принятой сцены,
кто какие переходы может делать, нужна ли история.

### Decision

- **Статус — атрибут сцены**, не ревизии: `scenes.status TEXT NOT NULL DEFAULT
'draft' CHECK (IN 'draft','in_review','approved')` (миграция 0007). Ревизии
  остаются техническим журналом изменений документа; статус — бизнес-состояние
  «готова ли разметка».
- **Автосброс:** любое сохранение аннотаций не-draft сцены в той же транзакции
  возвращает статус в `draft` и пишет авто-событие (`auto=1`, actor — автор
  правки). Принятое решение всегда относится к актуальной разметке.
- **Граф переходов (домен `SceneStatus::can_transition`):** любые, кроме
  перехода «в себя» и `approved → in_review` (повторное ревью — через
  переоткрытие в draft). Owner может `draft → approved` напрямую.
- **Права (handler):** annotator — только `draft → in_review`; approve/reject/
  reopen — owner (403). Reject (`in_review → draft`) требует комментария (400).
  Несуществующая сцена — 404 до проверок роли (не раскрываем статусы).
- **История:** `scene_review_events` (from_status NULL для начального,
  actor_id NULL для системных событий CLI-импорта, comment, auto, created_at),
  каскадное удаление со сценой, индекс `(scene_id, id DESC)`.
- **Endpoints:** `POST /api/scenes/{id}/status {to, comment?}` → 201
  `{status, event}`; `GET /api/scenes/{id}/review-events` → `{events}`;
  `SceneSummary += status`; ответ `POST /api/annotations` += `sceneStatus`
  (статус после сохранения — UI узнаёт об автосбросе без лишнего запроса).
- **Web:** `entities/scene` (тип `SceneStatus`, RU-подписи),
  `features/review-workflow` (api, стор, чистая матрица
  `availableReviewActions(status, role)`, StatusBadge, ReviewControls с
  диалогами отклонения и истории); бейдж в библиотеке и шапке редактора;
  автосейв обновляет review-стор из `sceneStatus` ответа.
- **Отклонено:** статус на ревизии (переоткрытие сцены ≠ откат разметки;
  дублирование статуса на каждую ревизию), отдельная роль reviewer (для двух
  ролей достаточно owner), запрет правок в in_review (тормозит работу;
  автосброс честнее), полноценные задачи/очереди ревью (оверхед для MVP).

### Consequences

- ✅ Нельзя «тихо» поправить принятую сцену — статус честно уезжает в черновик
  с записью в истории.
- ✅ Граф и права проверяются на backend (422/403/400), UI лишь отражает
  матрицу — тонкий клиент.
- ⚠️ Переоткрытие `approved → draft` не сохраняет связь с конкретной
  approved-ревизией; diff по ревизиям — отдельная задача roadmap.
- ⚠️ События неудаляемы только каскадом сцены; политика retention не задана.

---

## ADR-022: Бинарный контракт WASM↔JS — плоский Float32Array вместо serde-объектов

**Дата:** 2026-10-22
**Статус:** Accepted

### Context

Issue #109 (M7): главное узкое место больших облаков — граница WASM↔JS, а не
сам парсинг. `parse_point_cloud` возвращал `Vec<PointCloudPoint>` через
`serde_wasm_bindgen::to_value`: каждая точка становилась JS-объектом
`{x, y, z}` (10M точек ≈ 600–800 МБ кучи против ~120 МБ во `Float32Array`),
материализация медленная, давление на GC; viewer затем делал второй проход,
перекладывая объекты в `Float32Array`. Массив объектов к тому же не
transferable — блокирует worker-парсинг (#110). Контракт внутренний (не
публичный API), обратная совместимость не нужна.

### Decision

- **Плоский Float32Array интерлива `x,y,z,x,y,z,…`:** все парсеры (pcd ascii,
  ply ascii/binary LE+BE, las/laz) наполняют `Vec<f32>` напрямую;
  `PointCloudScene` — `{ format: String, positions: Vec<f32> }`;
  `PointCloudPoint` удалён из горячего пути (остаётся для построчного
  ascii-парсинга). Число точек — `positions.len() / 3`, кратность трём
  проверяется тестами крейта.
- **JS-owned буфер на границе:** `parse_point_cloud` собирает `js_sys::Object`
  `{ format, positions }`, где `positions` — `Float32Array`, созданный на
  JS-стороне и заполненный одним memcpy из wasm-памяти
  (`Float32Array::new_with_length` + `copy_from`). Памятью управляет GC, буфер
  transferable — шов под передачу из worker'а в #110 заложен.
- **Web:** `entities/point-cloud` — `PointCloudScene = { format; positions:
Float32Array }` + helper `pointCount`; viewer отдаёт
  `BufferAttribute(scene.positions, 3)` без промежуточного копирования;
  status-bar и `computePointCloudBBoxCenter` работают с плоским массивом.
- **Удалено:** `serde-wasm-bindgen` и serde-derive со сцены.
- **Отклонено:** zero-copy `Float32Array::view` + `mem::forget` (view живёт,
  пока жив wasm-модуль, — каждая сцена утекала бы до перезагрузки страницы;
  один memcpy ~десятки мс несоизмеримо дешевле парсинга); raw ptr+len вместо
  `js_sys::Float32Array` (то же руками, хрупче при росте wasm-memory);
  serde-сериализация `Vec<f32>` (serde-wasm-bindgen всё равно материализует
  промежуточный `Array` обёрток — память и время порядка текущих); WASM
  threads/SIMD (COOP/COEP ломают dev-раздачу — рассмотреть после #110).

### Consequences

- ✅ Массив JS-объектов точек исчез из кодовой базы: путь «парсинг → GPU»
  без промежуточных массивов, пиковая heap на 10M+ сценах кратно ниже
  (замер «после» — по протоколу #108 после мержа).
- ✅ Буфер transferable: #110 (worker-парсинг) передаст его без копий.
- ✅ Контракт зафиксирован типами: `packages/wasm/index.d.ts` и
  `entities/point-cloud/model/types.ts` — TS-ошибки всплывут на typecheck.
- ⚠️ Кратность `positions.length % 3` — инвариант парсера (единственного
  производителя буфера), защита только тестами, в проде доверяем крейту.

---

## ADR-023: Парсинг в Web Worker — этапный прогресс, отмена через terminate, transferable результат

**Дата:** 2026-10-22
**Статус:** Accepted

### Context

Issue #110 (M7): после #109 парсинг 20M точек занимает ~7 с и выполняется
синхронно в main thread — UI полностью фризится на всё это время (0 кадров,
event loop мёртв по построению). ADR-022 уже сделал буфер позиций
transferable, препятствий для выноса в worker нет. Спека:
`docs/superpowers/specs/2026-10-22-worker-parsing-design.md` (вариант A).

### Decision

- **Один выделенный module-worker** (`shared/wasm/point-cloud-parser.worker.ts`)
  через нативный механизм Vite `new Worker(new URL(...), { type: 'module' })`;
  WASM-инстанс живёт только в worker (main thread грузит WASM лишь в
  fallback'е). Worker — singleton с переиспользованием (тёплый WASM),
  пересоздаётся после отмены/ошибки.
- **File уходит в worker structured clone'ом** (без копии байт); чтение —
  `file.stream()` чанками с честным процентом фазы reading. Прогресс этапный:
  `reading` (0–100% по байтам) → `parsing` (индетерминантный); протокол
  (`shared/wasm/worker-protocol.ts`) оставляет шов под byte-level прогресс из
  WASM без смены сообщений.
- **Троттлинг progress-сообщений reading до 1/100 мс.** Чанки `File.stream()`
  мелкие (~64 КБ): на 200+ МБ файле без троттлинга worker отправлял бы тысячи
  postMessage — каждое будит setState-рендер overlay на main thread;
  троттлинг устраняет этот шторм как источник джанка фазы чтения. Просадка
  кадров во время фазы parsing оказалась НЕ связана с сообщениями (замеры —
  «После #110» в `docs/perf-benchmark.md`).
- **Результат zero-copy:** `postMessage({ format, positions }, [positions.buffer])`,
  тип `PointCloudScene` не меняется. Байты файла (200+ МБ на больших сценах)
  больше не проходят через main-thread heap — пиковая heap после импорта ниже
  (замер — `docs/perf-benchmark.md`, «После #110»).
- **Отмена — `worker.terminate()` + пересоздание** на следующий импорт
  (кооперативная отмена в Rust не нужна); новый импорт автоматически отменяет
  незавершённый предыдущий. UI: кнопка «Отмена» → статус idle без
  error-тоста; гонки гасит существующий `importRequestIdRef`-guard +
  `PointCloudImportCancelledError`.
- **Fallback без Worker** (`typeof Worker === 'undefined'`): прежний
  синхронный путь — jsdom-тесты идут по нему.
- **Отклонено:** SharedArrayBuffer/Atomics (нужны COOP/COEP — ломают
  встраивание и dev-проксирование), comlink/RPC-обёртки (лишняя зависимость
  ради трёх сообщений протокола).

### Consequences

- ✅ Main thread свободен на время парсинга: вся тяжёлая работа (чтение байт,
  WASM-парсинг, материализация Float32Array) — в worker; любой разбуженный
  JS на main исполняется на полной скорости (замер busy-loop —
  `docs/perf-benchmark.md`).
- ✅ Честный этапный прогресс с RU-текстами и отмена на обеих фазах.
- ⚠️ В headless-окружении со SwiftShader во время парсинга 20M rAF/таймеры
  main thread просыпаются реже (~2–16 кадров/с вместо 60): планировщик
  кадров/renderer конкурирует с CPU-насыщенным worker'ом — артефакт
  измерительного окружения, а не блокировка event loop (busy-loop 1:1).
- ⚠️ Отмена не мгновенна бесплатна: terminate во время роста wasm-памяти
  надёжен, но уже прочитанные байты выбрасываются — повторный импорт читает
  файл заново.

---

## ADR-024: Обзорный LOD — октри-сэмплинг в WASM, рендер ≤ бюджета, пикинг по полным данным

**Дата:** 2026-10-22
**Статус:** Accepted

### Context

Issue #111 (M7): после #109 узкое место больших облаков — сам рендер: один
`THREE.Points` на всю сцену, каждый кадр орбиты гоняет весь буфер позиций в
GPU. На 10–20M точек FPS упирается в потолок даже на дискретном GPU
(замеры `docs/perf-benchmark.md`). При этом пикинг и измерение обязаны
остаться точными: raycast по прореженному облаку ставил бы точки «мимо»
реальных данных. Полный progressive octree (чанки + frustum culling, вариант
B из спеки `docs/superpowers/specs/2026-10-22-lod-design.md`) — правильная
долгая архитектура, но объём его велик; ценность «FPS на 20M» нужна за дни.

### Decision

Инкремент 1 варианта C спеки: один обзорный LOD на входе, шов под
progressive refinement заложен, контракт сцены меняется один раз.

- **Октри в WASM при парсинге:** после построения полного `positions` строится
  октри (деление, пока в листе > ~512 точек или глубина < 10). Из каждого
  листа берётся равномерная по индексам выборка с квотой, пропорциональной
  объёму листа, суммарно ≤ бюджета
  `POINT_CLOUD_OVERVIEW_POINT_BUDGET = 2_000_000` (константа в
  `@pca/shared`, зеркало в `packages/wasm` — как
  `MAX_POINT_CLOUD_FILE_SIZE_BYTES`). Выборка — чистая функция данных
  (детерминирована, без random); точки-экстремумы (min/max по осям)
  включаются всегда, поэтому bounding box обзора совпадает с полным.
- **Контракт:** `parse_point_cloud` возвращает
  `{ format, positions, overviewPositions }` — оба `Float32Array`, оба
  transferable (совместимо с worker-парсингом #110). Сцены ≤ бюджета:
  `overviewPositions` пустой, октри не строится, лишняя копия не хранится.
- **Рендер:** вьювер рендерит
  `overviewPositions.length > 0 ? overviewPositions : positions`; цвета — та
  же `buildVertexColorsFromPositions` на рендер-буфере. Размер точки
  умножается на `(fullCount / overviewCount)^(1/3)` — компенсация
  прореживания, иначе сцена выглядит «дырявой».
- **Пикинг/измерение — по полным данным:** при активном LOD в сцену
  добавляется скрытый (`visible = false`) `THREE.Points` с полными
  позициями; `intersectObject` работает. Скрытый объект не попадает в
  render-list, поэтому его буфер на GPU НЕ загружается — цена только в
  JS heap: полные позиции (они и так уже в JS) + обзорная копия ≤ бюджета
  (~24 МБ на 2M точек).
- **Шов к инкременту 2:** когда октри будет экспортироваться чанками,
  вьювер добавит refinement при зуме, а CPU nearest-search по октри заменит
  скрытый объект; обзорный буфер останется fallback'ом и быстрым первым
  кадром, интерфейс измерения не меняется.
- **Отклонено:** децимация на стороне JS (правило проекта: парсинг/выборка
  только в WASM); raycast по обзорному буферу (теряется точность
  измерений); экспорт октри чанками сразу (объём и риск одного PR);
  рандомизированная выборка (недетерминизм усложняет тесты и отладку).

### Consequences

- ✅ FPS орбиты на 10–20M сценах растёт кратно: рендерится ≤ 2M точек
  вместо полного облака (замер «после #111» — `docs/perf-benchmark.md`).
- ✅ Точность пикинга и измерения не деградирует — raycast идёт по полным
  данным.
- ✅ Контракт сцены расширен один раз: инкремент 2 добавит поле чанков,
  не ломая существующее.
- ⚠️ Визуальная «рыхлость» обзора на сценах с тонкими структурами —
  смягчается коррекцией размера точки, полностью снимается инкрементом 2.
- ⚠️ Построение октри добавляет время к импорту сцен > бюджета (оценка
  +5–10% к importMs), контролируется замером; бюджет 2M — эмпирика,
  корректируется по замерам.

---

## ADR-025: Exchange-формат аннотаций v2 — единый документ для облаков и изображений

**Дата:** 2026-10-25
**Статус:** Accepted

### Context

Issue #119 (M11): схема v1 описывает только point-cloud-сцены и cuboid-объекты.
Для последующего image-viewer (#120) нужен единый обменный формат, который
добавляет 2D-разметку, но не ломает накопленные документы v1 и текущий
cuboid-редактор. При этом нативный экспорт должен оставаться документом по
схеме, а не превращаться в несовместимый массив внутренних моделей.

### Decision

- **Аддитивная v2 — единый exchange-формат:** корневые `formatVersion`,
  `scene`, `objects`, `classDefinitions` и `export` сохраняются; добавляются
  опциональные `tags`, `scene.sourceImage` и 2D-формы. JSON Schema и пример
  живут в `docs/schemas/pca-annotation.v2.schema.json` и
  `examples/annotation-v2.json`.
- **Источник сцены:** `scene` содержит ровно одно из `sourcePointCloud` или
  `sourceImage`. Обе ссылки поддерживают `relativePath`, `uri` или
  `storageKey`; image-ссылка дополнительно может содержать `width`/`height`.
- **Геометрия остаётся в `objects[].shape`:** существующее поле v1 расширено
  discriminated union `cuboid | rect | polygon | polyline | point`, а не
  заменено параллельным `geometry`. Cuboid-структура не меняется, поэтому v2
  остаётся структурным надмножеством v1.
- **2D-координаты:** пиксели изображения, начало — левый верхний угол, X
  направлен вправо, Y — вниз (конвенция COCO). Polygon требует минимум 3
  точки, polyline — минимум 2.
- **Обратная совместимость:** frontend читает v1 и v2, мигрирует v1 в v2 в
  памяти и восстанавливает cuboids; автосохранение и нативный экспорт всегда
  пишут полный документ `formatVersion: 2.0.0`. Массовой миграции хранимых
  документов нет.
- **Backend:** обе схемы встроены через `include_str!`; валидатор выбирает v1
  для `formatVersion` 1.x и v2 для 2.x, отсутствующую или неподдерживаемую
  версию отклоняет с 422. Сохранённая схема документа не переписывается.
- **Реестр сцен:** `SceneSummary.kind` принимает `point_cloud` или `image` и
  вычисляется из сохранённого JSON при чтении; отдельной колонки и миграции
  SQLite не требуется. Ключ сцены по-прежнему извлекается из `relativePath`.
- **Специализированные экспорты не меняются:** KITTI и nuScenes остаются
  cuboid/point-cloud-конвертерами и не получают 2D-формы.
- **Отклонено/вынесено:** image-viewer, общий `SceneData` и редактирование
  2D-форм относятся к #120; переименование `shape` в `geometry` сломало бы
  структурную совместимость без практической выгоды.

### Consequences

- ✅ Старые v1-документы загружаются и сохраняются в v2 без потери cuboids,
  классов, атрибутов, источника и метаданных.
- ✅ API принимает обе версии и единообразно описывает модальность сцены без
  миграции БД; v2-пример покрывает все 2D-формы.
- ✅ Нативный экспорт и автосохранение используют один версионированный
  контракт; последующий image-viewer получает готовый формат данных.
- ⚠️ UI по-прежнему редактирует только cuboids в point-cloud-сценах; поддержка
  v2 на уровне схемы и API не означает поддержку image-разметки в редакторе.
- ⚠️ `SceneSummary.kind` выводится из JSON, поэтому документы с `uri` или
  `storageKey` без `relativePath` не образуют самостоятельную сцену реестра —
  сохраняется прежнее ограничение хранилища.

---

## ADR-026: Внешний ребрендинг в ПАРК / PARK

**Дата:** 2026-10-26
**Статус:** Accepted

### Context

Issue #135: продукт перестал быть только редактором облаков точек. Выбрано
название **ПАРК / PARK — «Платформа аннотирования и разметки контента»**,
которое не ограничивает дальнейшее развитие модальностей и типов аннотаций.
Переименование не должно ломать exchange-формат, сохранённые документы,
внутренние пакеты или конфигурацию развёртывания.

### Decision

- Внешнее название в UI, HTML metadata и пользовательской документации —
  **ПАРК / PARK**; полная русская расшифровка используется на экране входа и
  в README.
- GitHub-репозиторию и GHCR-образу целевое имя `radik-dav/park`. Workflow
  релиза уже вычисляет образ через `github.repository`, поэтому отдельного
  изменения release pipeline не требуется. Фактическое переименование
  репозитория выполняется после merge кода отдельным действием.
- Корневой npm package и Docker Compose project называются `park`.
- Внутренние `@pca/*`, `pca-api`, `pca-wasm` сохраняются как стабильный
  технический namespace.
- `pca-annotation.v1/v2`, schema `$id`, `export.tool.name` и прочие поля
  exchange-документов не переименовываются. `PCA_*` env также сохраняются
  без алиасов и миграции конфигурации.
- Исторические ADR, спеки, планы и исследования не переписываются задним
  числом; новые ссылки используют `radik-dav/park`.

### Consequences

- ✅ Пользователь видит модально-нейтральный бренд, а существующие данные и
  интеграции сохраняют совместимость.
- ✅ Release-образ после переименования репозитория автоматически публикуется
  в `ghcr.io/radik-dav/park`; старый GHCR-путь остаётся у прежних релизов.
- ⚠️ Локальные каталоги и remote у разработчиков могут сохранять прежнее имя;
  GitHub-redirect позволяет обновить их без срочной миграции.

---

## ADR-027: Гибридная модель 2D/3D-разметки — единый документ, раздельные runtime-store

**Дата:** 2026-10-30
**Статус:** Accepted

### Context

Issue #121 добавляет создание и редактирование rect, polygon, polyline, point и
тегов в image-сценах. Cuboid-редактор уже имеет собственные selection,
TransformControls и историю. Единый runtime-store для обеих модальностей связал бы
несовместимые состояния и сделал undo/redo неоднозначным, а разные exchange-
документы нарушили бы ADR-025 и round-trip с внешними аннотациями.

### Decision

- **Единый exchange-документ v2:** автосохранение и нативный экспорт используют
  один mapper image-снимка в документ; restore восстанавливает только
  поддерживаемые image-формы, а объекты других типов сохраняются при записи.
- **Раздельные runtime-store:** `useCuboidAnnotationStore` и
  `useImageAnnotationStore` не смешивают selection, draft, инструменты и историю.
  Header и горячие клавиши маршрутизируют undo/redo по активной модальности.
- **Общие generic snapshot-примитивы:** `shared/lib/history` реализует лимит и
  атомарный undo/redo без DOM и Zustand; в историю входят завершённые объекты,
  классы и теги, но не draft, selection, pan или zoom. Одно pointer-взаимодействие
  создаёт одну запись истории на `pointerup`; Escape/pointercancel отменяют preview.
- **Canvas и чистая геометрия:** renderer только рисует снимок; hit-testing,
  clamp, move, resize и vertex-edit находятся в чистых функциях в координатах
  исходного изображения. Pan/zoom не сбрасываются при redraw разметки.
- **Generic autosave:** подписка сериализует union активной модальности и не
  запускает сохранение для transient-состояний. Первичная image-сцена и restore
  используют тот же snapshot-контракт, что и последующие правки.
- **Отклонено:** единый runtime-store с общим стеком undo, отдельные форматы для
  2D и 3D, геометрия внутри React-компонентов и SVG/Three.js для image-разметки.

### Consequences

- ✅ 2D и 3D развиваются независимо, но сохраняют совместимый документ v2 и
  единые правила автосохранения, истории и экспорта.
- ✅ Transient-действия не создают историю и лишние POST; переключение сцен не
  переносит selection или undo в другую модальность.
- ✅ Неподдерживаемые объекты исходного документа не удаляются при image round-trip.
- ⚠️ Композиция в `main.tsx` и header обязана явно маршрутизировать действия по
  `scene.kind`; новые модальности должны расширять этот union и свои store, а не
  добавлять поля в cuboid/image-store.

## ADR-028: SQLite остаётся primary-хранилищем; PostgreSQL — целевая СУБД по триггерам роста

**Статус:** Superseded by ADR-031 (2026-12-05). Ниже сохранён исторический текст решения.

### Context

- Продукт self-hosted: один Docker-образ API + файловое хранилище; БД —
  только метаданные (реестр сцен, сессии, классы, review-события, ревизии)
  и JSON-документы аннотаций; облака точек и изображения — файлы в
  `STORAGE_PATH`, а не BLOB в БД.
- SQLite уже настроен по спеке `2026-10-09-sqlite-storage-design.md`: WAL,
  `foreign_keys`, `BEGIN IMMEDIATE` в критичной транзакции save, пул 5
  соединений (см. `packages/api/src/infrastructure/sqlite.rs`).
- Доступ к данным изолирован за трейтами `AnnotationRepository` /
  `AuthRepository`, runtime-запросы sqlx без `query!`-макросов и `.sqlx`-
  кэша — смена драйвера не затрагивает compile-time проверки и слой
  приложения.
- Планируется рост числа пользователей (команды аннотаторов). Реальные
  ограничения SQLite: один писатель (конфликты автосейвов при пиках),
  нет выразительного поиска по JSON-документам, слабая история HA.

### Decision

- **Сейчас: SQLite остаётся primary-хранилищем.** Переход не делается «в лоб»
  до появления боли; вместо этого — hardening: явный `busy_timeout`,
  мониторинг/логирование `SQLITE_BUSY` (issue на hardening).
- **Целевая СУБД при росте — PostgreSQL.** Единственный разумный кандидат:
  полноценный MVCC (конкурентные автосейвы), `jsonb` + GIN (поиск и
  аналитика по документам аннотаций прямо в SQL), зрелая экосистема бэкапов
  и репликации, поддержка в sqlx наравне с SQLite. MySQL не рассматривается
  (ничего сверх PG для этого профиля), LibSQL/Turso — вендорная зависимость
  без выигрыша для single-node self-hosted, embedded KV/аналитические СУБД
  не подходят под OLTP-транзакции.
- **Триггеры миграции (любой из):**
  1. Регулярные `SQLITE_BUSY` при пиковой конкурентности автосейвов
     (ориентир: >20–30 одновременных активных пользователей);
  2. Потребность в поиске/аналитике по разметке (запросы по объектам,
     классам и тегам внутри JSON-документов);
  3. Требование HA / нескольких нод API за одной БД.
- **Порядок миграции (эпик, когда триггер сработал):** параллельная
  реализация `PostgresRepository` за существующими трейтами; перепись 7
  миграций под оба диалекта (`?1`→`$1`, `INTEGER`→`BIGINT`, JSON→`jsonb`);
  integration-тесты на testcontainers; выбор реализации по префиксу
  `DATABASE_URL` (`sqlite:` / `postgres:`); поставка `docker-compose` с PG
  в релизе; разовая миграция данных из SQLite.

### Consequences

- ✅ Self-hosted развёртывание остаётся одной командой и одним контейнером;
  операционная нагрузка на пользователей не растёт раньше времени.
- ✅ Миграция позже дешёвая: трейты, runtime-запросы и jsonschema-валидация в
  апп-слое уже БД-агностичны.
- ✅ Решение о переходе принимается по измеримым триггерам, а не по ощущениям.
- ⚠️ До миграции нет SQL-поиска по документам аннотаций — аналитика возможна
  только выгрузкой (JSON/COCO/YOLO экспорты).
- ⚠️ При появлении новых фич хранилища нужно держать SQL совместимым с
  обоими диалектами (или закладывать перепись в эпик миграции).

---

## ADR-029: Иерархический LOD в общем переупорядоченном буфере позиций

**Дата:** 2026-11-12
**Статус:** Accepted

### Context

Issue #116 продолжает ADR-024: обзорная выборка ограничена 2M точек, но её
детализация не зависит от камеры, а полный скрытый `THREE.Points` используется
для пикинга. Для progressive refinement нужна многоуровневая иерархия без
второй полной копии позиций в JS и без переноса пространственной выборки в JS.
Алгоритм и инварианты утверждены в спеке
`docs/superpowers/specs/2026-11-06-progressive-lod-design.md`.

### Decision

- **Одно октри для overview и LOD.** Сначала строится прежняя overview-выборка
  со всеми гарантиями ADR-024. Затем в том же дереве доразделяются только ранние
  single-octant терминалы. Совпадающие координаты, `MIN_HALF_SIZE`, неизменный
  f32-bbox и `MAX_DEPTH = 10` останавливают деление.
- **Consuming-преобразование.** Каждый внутренний узел забирает до
  `LOD_NODE_SAMPLE_CAP = 4096` равномерно выбранных индексов из логической
  конкатенации remaining-листьев. Невыбранные индексы компактируются в листьях
  и передаются потомкам; повторное пространственное бакетирование и owner-array
  длины N не создаются.
- **Единый переупорядоченный `positions`.** Pre-order flatten записывает
  собственные диапазоны узлов в один новый `Vec<f32>`. `LodNode` содержит
  `center`, `halfSize`, `offset`, `pointCount`, `renderPointCount`,
  `subtreePointCount` и индексы `children`; диапазоны всех узлов не
  пересекаются и покрывают каждую исходную точку ровно один раз.
- **Render-префикс только в WASM.** У oversized-терминала равномерная
  детерминированная выборка до 2M точек ставится в префикс его диапазона.
  Полный диапазон `pointCount` сохраняется для последующего nearest-search;
  отдельный sampled positions buffer и JS-децимация запрещены.
- **Порядок освобождения памяти.** Во время reorder существуют исходный и новый
  Rust Vec; исходный Vec, октри и index-векторы освобождаются до выделения
  JS-owned positions. Полный Rust Vec удаляется сразу после одного memcpy и до
  выделения JS-owned overview. Так суммарно в Rust и JS существует не более
  двух полных копий positions.
- **Аддитивный контракт.** Сцена получает `lodNodes`; для малых сцен массив
  пуст, старые producers могут не передавать поле. Worker structured-clone'ит
  узлы и по-прежнему переносит ровно два ArrayBuffer: positions и overview.
  `serde-wasm-bindgen`, zero-copy view в WASM memory и `mem::forget` не
  используются.
- **Диагностика.** Worker передаёт nullable WASM linear-memory и worker-heap
  метрики отдельно от `PointCloudScene`; dev-only snapshot используется для
  сопоставимых before/after замеров по протоколу #108.
- **Этапность поставки.** Первый PR реализует только иерархию, контракт и
  диагностику; viewer продолжает рендерить overview и использовать прежний
  full-pick. Camera-dependent renderer с render-бюджетом 2M и GPU LRU 4M, а
  затем CPU nearest-search по полным диапазонам узлов поставляются следующими
  PR и не считаются реализованными этим решением задним числом.

### Consequences

- ✅ Progressive renderer получает многоуровневые стабильные диапазоны одного
  JS buffer без дополнительной полной копии облака; legacy-сцены сохраняют
  прежний путь.
- ✅ Потеря или дублирование точек проверяется coordinate-multiset и
  инвариантами offsets/counts/children/bbox; overview не меняется.
- ✅ Render-префиксы и переупорядочивание детерминированы, а пикинг сможет
  использовать полные диапазоны независимо от отображаемого LOD.
- ⚠️ Consuming-компактификация имеет верхнюю оценку `O(N × MAX_DEPTH)` по
  времени, а reorder временно требует вторую полную Rust-копию; влияние на
  импорт и WASM high-water mark фиксируется в benchmark.
- ⚠️ Oversized-терминал на геометрическом вырождении или `MAX_DEPTH` ограничивает
  максимальную render-детализацию патологически плотного участка, но не теряет
  точки из полного диапазона.

---

## ADR-030: Сессии в HttpOnly-cookie; Bearer удалён

**Status:** Accepted
**Date:** 2026-11-25

### Context

ADR-020 хранил Bearer-токен в localStorage (`pca.auth.token`) — он доступен
любому JS на странице, и XSS может украсть сессию. Issue #149: перевести web на
HttpOnly-cookie, не разлогинив действующих пользователей и не ломая API-клиентов
с Bearer.

### Decision

- Web получает `park_session` с HttpOnly, SameSite=Strict, Path=/ и Secure по
  умолчанию; login возвращает только user.
- Обновлено 2026-11-29 (решение пользователя): переходного периода нет —
  Bearer-транспорт и legacy-миграция `pca.auth.token` удалены сразу; API-клиенты
  логинятся через `POST /api/auth/login` и работают с cookie. Web при старте
  одноразово удаляет старый ключ из localStorage. Миграция `0008` отзывает все
  pre-upgrade серверные сессии: старый токен нельзя перенести в `park_session`,
  требуется новый вход.
- Cookie mutations проверяют Origin по строгому PCA_CORS_ORIGINS после проверки
  сессии. Logout исключён, чтобы администратор не мог заблокировать выход.
  Anonymous-запрос с недоверенным Origin получает 200 без очищающего Set-Cookie:
  cross-site navigation не должен разлогинивать пользователя, чья Strict-cookie
  в такой запрос не попала.
- PCA_AUTH_COOKIE_SECURE=false — явный HTTP-mode с warn. Все /api/auth/*
  возвращают Cache-Control: no-store; новых cookie crate-зависимостей нет.
- Cookie общая для разных портов одного hostname; параллельные инстансы должны
  использовать разные hostname или браузерные профили.
- HttpOnly предотвращает кражу токена, но не мешает XSS действовать от имени
  пользователя. OIDC позже выдаёт ту же серверную сессию через общий компонент.

### Consequences

- ✅ Токен сессии недоступен JS: XSS больше не может его украсть.
- ⚠️ Web и API обновляются и откатываются только вместе; перед обновлением
  production-origin UI обязан быть в PCA_CORS_ORIGINS.
- ⚠️ Старые Bearer-клиенты и существующие cookie-сессии перестают работать сразу:
  миграция `0008` отзывает их при обновлении, поэтому всем пользователям и
  API-клиентам требуется повторный логин. При откате сессии не восстанавливаются.

---

## ADR-031: PostgreSQL — system of record командного профиля; SQLite — ограниченный transition profile

**Дата:** 2026-12-05
**Статус:** Accepted; supersedes ADR-028

### Context

ПАРК развивается в командную систему производства разметки. Требуются
конкурентная работа аннотаторов и нескольких API-нод, распределение заданий,
серверный поиск по текущей разметке, процессная аналитика и проверяемое
восстановление. Это продуктовая необходимость, поэтому ожидание регулярных
`SQLITE_BUSY` больше не является входным условием перехода.

Существующие `AnnotationRepository` и `AuthRepository`, runtime SQLx и
валидация JSON v1/v2 на API boundary позволяют добавить второй backend без
изменения HTTP-контракта. Документы аннотаций остаются каноническими JSON;
бинарные облака и изображения не помещаются в PostgreSQL. Полная целевая
архитектура и этапность утверждены в
`docs/superpowers/specs/2026-12-04-postgresql-command-production-design.md`.

### Decision

- **PostgreSQL — system of record командного и будущего multi-node профиля.**
  SQLite сохраняется как ограниченный transition profile для существующих и
  локальных установок. Срок его feature parity и окончательное прекращение
  поддержки — отдельное продуктовое решение; этот ADR не переключает default
  и не объявляет существующие SQLite-данные перенесёнными.
- **Отдельная реализация без усреднения диалектов.**
  `PostgresAnnotationRepository` реализует существующие repository traits
  отдельно от SQLite, без SQLx `AnyPool`. `build_app` выбирает backend по
  `DATABASE_URL`: `sqlite:`, `postgres://` или `postgresql://`.
- **Схемой управляет deployment, а не API replica.** `postgres-migrate`
  применяет только `packages/api/migrations-postgres/`; fresh-install
  `postgres-seed-defaults` атомарно ставит durable marker и добавляет встроенные
  классы. `PostgresAnnotationRepository::connect` лишь проверяет наличие схемы.
  Compose запускает оба шага в one-shot `postgres-init` до старта API.
- **Типы PostgreSQL явные:** документы и ревизии — `jsonb`, timestamps —
  `timestamptz`, flags — `boolean`, public IDs — `BIGINT` identity. `kind` и
  `format_version` хранятся в `scenes`, поэтому реестр не материализует JSON.
  Semantic JSON equality важнее formatting и порядка ключей.
- **Файловый профиль на этапе A не меняется.** HF-облака по-прежнему кешируются
  на локальной ФС; общий `StorageBackend`, asset metadata, S3 и server upload
  local-file сцен относятся к D1/D2.
- **Этап A ограничен PostgreSQL core:** схема, auth/sessions, классы, сцены,
  v1/v2 documents, revisions/retention, review и существующий HF workflow;
  одинаковые HTTP contract tests на SQLite и PostgreSQL; PG CI и Compose fresh
  install. Expected revision/ETag, revision-aware review, assignments, search,
  analytics, durable jobs/outbox и SQLite→PostgreSQL migrator сюда не входят.
- **Дальнейшая поставка — B–H:** B — migration/backup/restore/cutover/rollback;
  C — team integrity; D1/D2 — assets/FS/S3/multi-node; E — assignments;
  F — search; G — process analytics; H — durable import. Эти этапы не считаются
  реализованными вместе с core.

### Consequences

- ✅ Текущие API clients и JSON v1/v2 не меняются; один contract suite проверяет
  обе СУБД, включая конкурентные saves и transactional review reset.
- ✅ Несколько API repository connects не применяют миграции конкурентно;
  повторный init не воскрешает удалённые встроенные классы.
- ✅ PostgreSQL даёт MVCC и основу для последующих `jsonb`-проекций, поиска и
  multi-node, но сам по себе не объявляется HA или готовым team mode.
- ⚠️ До этапа C сохраняется last-write-wins без expected revision: PostgreSQL
  сериализует запись и не теряет номера ревизий, но не предотвращает перезапись
  чужой более новой правки устаревшим клиентом.
- ⚠️ До этапа B PostgreSQL-путь предназначен для fresh installs и тестирования;
  перенос существующих production-данных, restore drill и rollback после новых
  записей ещё не предоставлены.
- ⚠️ Два SQL backend увеличивают стоимость изменений хранилища. Любое изменение
  общих repository contracts обязано проверяться на SQLite и PostgreSQL; нельзя
  незаметно добавлять team-only возможности в SQLite-профиль.


## Credential handling security gate

Для создания первого owner требуется непустой PCA_OWNER_PASSWORD. Генерация
пароля с выводом в лог отменена. Существующий пользователь не сбрасывается
при перезапуске без bootstrap-пароля.

E2E runner генерирует случайный пароль для изолированной временной БД и передаёт
его через окружение. Переиспользование работающих серверов запрещено. Runner
маскирует пароль в консольном выводе, удаляет временное хранилище после завершения.
Trace, screenshots, video и HTML-отчёты отключены, их загрузка в Actions удалена.
Запуск тестов: pnpm test:e2e; perf:run также использует защищённый runner.
Release smoke получает случайный временный пароль через окружение Docker.

CI и release проверяют scripts/check-credential-policy.py. Gitleaks сканирует
всю историю с --redact. Эти проверки не очищают старые логи и PR. Отдельные
несекретные строки в unit-тестах криптографии не являются пользовательскими паролями.
