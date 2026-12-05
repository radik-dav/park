# PostgreSQL и командная система производства разметки — проект спецификации

- **Issue:** #156
- **Дата:** 2026-12-04
- **Статус:** approved; независимая оценка: GO, все 10 замечаний закрыты; этап A реализован и проверен 2026-12-05
- **Связанные решения:** ADR-020, ADR-021, ADR-028 (superseded), ADR-030, ADR-031
- **Ограничение:** документ описывает архитектуру и этапность; спецификация и план этапа A утверждены пользователем 2026-12-04.

## 1. Executive Summary

ПАРК должен развиваться из редактора отдельных сцен в командную систему производства разметки. PostgreSQL становится **system of record** для пользователей, сессий, сцен, документов аннотаций, ревизий, review-событий, назначений, поисковых проекций и фоновых заданий. Драйвером перехода являются командные и аналитические сценарии, а не только ошибки SQLite.

Переход нельзя свести к замене драйвера. Для командной работы обязательны контроль версий документа, серверная авторизация, атомарное распределение заданий и устойчивое хранение исходников. Облака точек и изображения остаются вне PostgreSQL за backend-neutral `StorageBackend`: локальная ФС поддерживает single-node, а общий S3-compatible backend — multi-node. Между БД и объектным хранилищем нет распределённой транзакции, поэтому нужны явные состояния объектов, фоновые задания, reconciliation и сборка сирот.

Первый поиск и аналитика строятся на PostgreSQL. OpenSearch, ClickHouse и DuckDB/Parquet рассматриваются как последующие специализированные проекции, а не как обязательные компоненты и не как источники истины. Миграция SQLite→PostgreSQL по умолчанию выполняется одноразово с остановкой записи, прямым копированием таблиц, семантической проверкой JSON и измеримым restore drill. После первых production-записей в PostgreSQL старый SQLite становится stale и не может считаться полноценным rollback без reverse reconciliation.

## 2. Исходное состояние и подтверждённые ограничения

### 2.1. Что уже готово

| Область | Текущее состояние | Место в коде |
|---|---|---|
| Порты хранения | `AnnotationRepository` и `AuthRepository`, runtime SQLx без compile-time зависимости от живой БД | `packages/api/src/application/repository.rs`, `packages/api/src/application/auth.rs` |
| Сохранение | Сцена, текущий документ, ревизия, retention и review reset выполняются транзакционно | `packages/api/src/infrastructure/sqlite.rs` |
| Review | `draft → in_review → approved`, reject с комментарием, история событий | `packages/api/src/domain/review.rs`, `packages/api/src/api/handlers/review.rs` |
| Auth | Серверные сессии, HttpOnly-cookie, роли owner/annotator | `packages/api/src/application/auth.rs`, `packages/api/src/api/auth_extractor.rs` |
| Exchange | JSON v2 для записи, v1 для чтения с миграцией в памяти | `docs/annotation-schema-v2.md`, `docs/schemas/` |
| Файлы | HF-облака кешируются на ФС через временный `.part` и rename; `ServeFile` используется для отдачи, но handler создаёт пустой `Request` и не пробрасывает входящий `Range` | `packages/api/src/infrastructure/cloud_store.rs`, `packages/api/src/api/handlers/scenes.rs` |

### 2.2. Что нельзя считать уже реализованным

- В `packages/api/migrations/` находится **8 миграций**, включая `0008_revoke_pre_cookie_sessions.sql`; старый план #156 с семью миграциями устарел.
- `build_app` жёстко создаёт SQLite repository. PostgreSQL feature и отдельная фабрика конфигурации отсутствуют.
- Сохранение не принимает expected revision/ETag. Два клиента могут последовательно перезаписать документ без ошибки конфликта.
- Ответ save не содержит серверную revision; локальный счётчик autosave во frontend не является версией сервера.
- Review event не связан с конкретной revision. Ревизия не имеет отдельного `author_id`.
- `GET /api/scenes` не имеет пагинации и серверных фильтров; `kind` извлекается из полного JSON при чтении списка.
- Назначений, очереди «мои задачи», assignment history, атомарного claim и scene-level authorization нет.
- Все authenticated users фактически видят глобальный реестр; ограничение доступа только по назначению ещё не существует.
- Локально выбранные облака и изображения **не загружаются на сервер**. На ФС кешируются HF-облака; остальные local-file сцены требуют повторного выбора файла в браузере.
- HF import выполняется через request-local `tokio::spawn` и in-memory SSE progress. При падении ноды работа не восстанавливается.
- Миграции применяются при подключении repository. Для нескольких API replicas такой startup side effect нельзя оставлять без отдельной политики.
- `import-storage` импортирует старые JSON через бизнес-операцию save и не копирует SQLite state целиком. Для SQLite→PostgreSQL нужен отдельный мигратор.

### 2.3. Новый драйвер ADR-028

ADR-028 следует исторически сохранить и пометить как superseded новым ADR. PostgreSQL больше не ждёт эксплуатационной боли: обязательной целью становятся командное производство, поиск, аналитика и multi-node. Это не отменяет требования измеримости: численные latency, throughput, RPO/RTO и пороги внешних систем принимаются только после предоставления объёмов и замеров.

## 3. Цели и границы

### 3.1. Цели

1. Перенести существующие auth, scenes, classes, annotations, revisions и review workflows на PostgreSQL без потери данных.
2. Обеспечить корректную конкурентную работу нескольких аннотаторов и API-нод.
3. Добавить назначение сцен, историю назначений и очереди работ без введения новых ролей.
4. Обеспечить серверный поиск по текущей разметке и стабильную пагинацию.
5. Добавить процессную и объёмную аналитику с формальным словарём метрик.
6. Ввести единый asset model для облаков и изображений, не помещая бинарные payload в PostgreSQL.
7. Поддержать FS для single-node и shared object storage для multi-node.
8. Обеспечить проверяемые backup/restore, cutover и rollback procedures.
9. Оставить путь к OpenSearch и аналитическим хранилищам без изменения system of record.

### 3.2. Non-goals эпика

- Новые роли reviewer/manager/admin; owner совмещает диспетчера и ревьюера.
- Projects/workspaces и multi-tenancy без отдельного продуктового решения.
- OIDC/OAuth, Potree/COPC redesign и изменение exchange schema v2 ради PostgreSQL.
- Полная нормализация геометрии cuboid/polygon/polyline в реляционные таблицы.
- Multi-primary PostgreSQL или обещание exactly-once для внешних побочных эффектов.
- Постоянная двусторонняя синхронизация SQLite↔PostgreSQL.
- OpenSearch/ClickHouse как обязательные сервисы первого релиза.
- Автоматическая оценка geometric correctness без ground truth или независимых разметок.
- Zero-downtime migration без отдельного требования и проекта.

## 4. Целевая архитектура

```text
Browser / API clients
        |
  Load balancer
        |
  +-----+------+         +----------------------+
  | API node 1 |   ...   | Worker node(s)       |
  +-----+------+         +----------+-----------+
        |                           |
        +------------+--------------+
                     |
             PostgreSQL primary
  users / sessions / scenes / documents / revisions
  review / assignments / search projections / outbox / jobs
                     |
          +----------+-----------+
          |                      |
   FS StorageBackend       S3-compatible StorageBackend
   single-node             shared multi-node
```

### 4.1. Основные решения

- PostgreSQL — единственный system of record командного профиля. Несколько API-нод используют один primary; это не multi-primary система.
- API stateless: cookie-сессии, задания, lease и прогресс не привязаны к памяти конкретной ноды.
- JSON v2 остаётся каноническим exchange-документом. В PostgreSQL документы хранятся как `jsonb`; поисковые поля дополнительно проецируются в узкие таблицы.
- Бинарные исходники хранятся вне БД. Постоянные signed URL в БД не сохраняются.
- Миграции схемы выполняет отдельный init/deployment job, а не каждая API replica.
- Длительные и внешние побочные эффекты используют durable outbox/jobs. `NOTIFY`, если понадобится, служит только wake-up; durable history и replay строятся по БД.
- Новые командные возможности поставляются отдельными этапами после PostgreSQL core.

### 4.2. Границы application/infrastructure

Существующие порты сохраняются, но не расширяются бесконечно в один God Trait. Целевые границы:

- `AnnotationRepository` — документы и ревизии;
- `SceneRepository` — реестр и scene metadata;
- `ReviewRepository` — transitions/events;
- `ClassRepository`;
- `AuthRepository`;
- `AssetRepository` и `StorageBackend`;
- позднее `AssignmentRepository`, `SearchRepository`, `AnalyticsRepository`.

Составные save/review операции должны выполняться в общей транзакции через application service/unit-of-work. Набор repositories с независимыми транзакциями не должен разрывать существующие инварианты.

PostgreSQL реализуется отдельно от SQLite, без `AnyPool` и попытки усреднить диалекты. Общий contract-test suite проверяет одинаковые прикладные контракты. Срок поддержки SQLite feature parity выносится в продуктовые решения.

## 5. PostgreSQL data model и командная целостность

### 5.1. Базовая схема

Переносятся `users`, `sessions`, `class_definitions`, `scenes`, `annotation_documents`, `annotation_revisions`, `scene_review_events` и связанные asset references.

| Данные | PostgreSQL-представление |
|---|---|
| Public numeric IDs | `BIGINT`/`BIGSERIAL`; существующие IDs сохраняются |
| Временные значения | `timestamptz` с явной интерпретацией исходного текста |
| Flags | `boolean` |
| Документы v1/v2 | `jsonb`, обязательная валидация на API boundary |
| Статусы и роли | Существующие значения и ограничения домена |
| Сцены | Сохранённые `id`, `scene_key`; persisted `kind` и `format_version` |
| Ревизии | Полный документ, `author_id NULL` для legacy/system, номер и время |
| Review events | Дополнительный nullable `scene_revision`; старые события имеют `NULL` |

После загрузки явных IDs sequences обновляются через `setval` и проверяются тестовой вставкой. `jsonb` не сохраняет formatting, порядок и дубли ключей, поэтому миграция проверяет семантический JSON, а не байтовую строку. См. [PostgreSQL JSON Types](https://www.postgresql.org/docs/current/datatype-json.html).

### 5.2. Optimistic concurrency — обязательное условие team mode

Человек не удерживает DB lock на время редактирования. Загрузка возвращает revision/ETag, save передаёт expected revision через `If-Match` или эквивалентный контракт.

Предлагаемый контракт team mode: expected revision обязателен для каждого сохранения существующего документа. Первый save использует явный creation precondition (`If-None-Match: *` или `expectedRevision = 0`), чтобы два клиента не создали конкурирующие начальные документы. Legacy client без precondition получает `428 Precondition Required`; временный last-write-wins не принимается как безопасный default. Это продуктовое решение остаётся отмеченным в разделе 13 до утверждения.

В короткой транзакции:

1. Проверяется право пользователя на сцену.
2. Блокируется текущая scene/document row.
3. Сверяется expected revision.
4. Вставляется новая полная ревизия с `author_id`.
5. Обновляются current document, search projection и metadata.
6. При необходимости выполняются review reset и event с новой revision.
7. Добавляется outbox event для внешних consumers.
8. После commit возвращаются новая revision и `sceneStatus`.

Устаревшая версия получает документированный `409 Conflict` или `412 Precondition Failed`; новая ревизия при этом не создаётся. Неизвестный результат сетевого запроса не считается автоматически откаченным; retry требует чтения состояния или idempotency key.

MVCC не устраняет lost update само по себе, а `SERIALIZABLE` требует повторов транзакций при serialization failures. См. [PostgreSQL Transaction Isolation](https://www.postgresql.org/docs/current/transaction-iso.html) и [Explicit Locking](https://www.postgresql.org/docs/current/explicit-locking.html).

### 5.3. Review и ревизии

Существующий граф `draft → in_review → approved` сохраняется. Сам по себе записанный `reviewed_revision` не исключает гонку с параллельным сохранением, поэтому `submit`, `approve`, `reject` и `reopen` передают expected current revision через `If-Match` или эквивалентное поле.

Каждый transition выполняется в короткой транзакции: блокируются scene/current document, проверяются допустимый статус и expected revision, затем атомарно меняются статус и добавляется event с `reviewed_revision`. При mismatch возвращается `409 Conflict` или `412 Precondition Failed`; статус не меняется и event не создаётся. Решение approve/reject относится только к явно проверенной ревизии.

Последующее сохранение по-прежнему возвращает сцену в `draft` в той же транзакции, а auto-event ссылается на **новую** revision. Для гонки `approve N` и `save N+1` допустимы только два результата: либо approve N фиксируется до save, после которого итоговый статус `draft` и auto-event указывает N+1, либо save выполняется первым и approve N отклоняется как stale. Утверждение N не может оставить N+1 в `approved`. Этот порядок проверяется отдельным race-тестом.

Полные ревизии имеют retention, поэтому не могут служить неограниченным event log. Для аналитики используются отдельные durable assignment/review events. Число autosave/revisions не интерпретируется как рабочее время или правильность разметки.

### 5.4. Назначение и очередь

Роли остаются owner/annotator:

- owner назначает, переназначает, снимает назначение и ревьюит;
- annotator работает с разрешённой очередью и отправляет назначенные сцены на review;
- self-claim, видимость unassigned/чужих сцен и право удалять сцены требуют отдельного решения.

Минимальные сущности:

```text
scene_assignments
  scene_id UNIQUE          -- предложение: один активный исполнитель
  assignee_id
  assigned_by
  assigned_at
  updated_at

assignment_events
  id
  scene_id
  from_assignee_id
  to_assignee_id
  actor_id
  created_at
```

Review status не дублируется в assignment. Claim выполняется conditional `UPDATE … WHERE … RETURNING` или короткой blocking transaction. При параллельных claim одной сцены успешен не более одного исполнителя. Несколько независимых разметок одной сцены для agreement не входят в базовую модель.

### 5.5. Durable jobs и outbox

Outbox создаётся в той же PostgreSQL transaction, что и доменное изменение. Он применяется к object deletion/GC, внешнему search index, длительному import/export, notifications и будущей analytical replication.

Jobs содержат type/status, стабильный idempotency key, монотонно возрастающий `attempt` (fencing token), `available_at`, lease owner/expiry, последнюю ошибку и timestamps. Каждый новый claim увеличивает `attempt`. Worker обязан продлевать lease heartbeat; heartbeat, progress и completion выполняются conditional update по `job_id + lease_owner + attempt`. Просроченный worker после повторного claim задачи другим worker не может обновить прогресс или завершить её.

Idempotency внешнего side effect привязывается к стабильной job identity, а не к номеру retry. Там, где внешняя система не поддерживает fencing, используются immutable target identity и reconciliation после сбоя; exactly-once не объявляется. Workers используют короткий claim, например `FOR UPDATE SKIP LOCKED`, затем commit до внешней работы. Модель доставки — **at-least-once**; handlers обязаны быть идемпотентными. `SKIP LOCKED` не гарантирует строгий FIFO или exactly-once, а `NOTIFY` не заменяет durable log. См. [PostgreSQL SELECT](https://www.postgresql.org/docs/current/sql-select.html) и [NOTIFY](https://www.postgresql.org/docs/current/sql-notify.html).

## 6. Хранение облаков и изображений

### 6.1. Требования

- Единый asset model для point cloud и image.
- Immutable object identity отдельно от identity сцены; `scene_key` не становится content hash.
- В БД хранятся backend, bucket/key, size, SHA-256, media type, format и state.
- Локальные team-сцены должны получить server upload path; иначе они остаются недоступны другим пользователям и нодам.
- Range и streaming поддерживаются там, где это нужно viewer.
- Bucket непубличный; каждый read/upload проходит серверную авторизацию до выдачи URL или streaming.
- Согласованность БД↔объекты восстанавливается после падения на любом шаге.

### 6.2. Варианты хранения

| Вариант | Подходящий сценарий | Преимущества | Ограничения и решение |
|---|---|---|---|
| Локальная ФС | Single-node, простая self-hosted установка | Минимальная эксплуатация, atomic rename, простой streaming | Не является shared multi-node backend; backup учитывает целостный inventory |
| Общая FS/NFS | Инфраструктура уже предоставляет общий POSIX-like volume | Возможно сохранить часть FS-кода | Семантика rename/locking/consistency и HA зависят от платформы; не выбирать без conformance tests |
| S3-compatible self-hosted | Multi-node и on-prem object storage | Общие immutable objects, масштабирование отдельно от API | Vendor/distribution/licensing и S3 compatibility требуют отдельного ADR |
| Managed S3/GCS/Azure Blob | Допускается облачный сервис | Меньше эксплуатации, managed durability/backup options | Зависимость от провайдера, egress, секреты и сетевые требования |

S3-compatible не означает полную идентичность AWS. Для выбранного backend обязательны conformance tests signed PUT/GET/HEAD, checksum, multipart, Range, CORS и используемых lifecycle/versioning функций. AWS S3 strong consistency не переносится автоматически на любой совместимый сервер. См. [Amazon S3 Data Consistency](https://docs.aws.amazon.com/AmazonS3/latest/userguide/Welcome.html#ConsistencyModel), [Checking Object Integrity](https://docs.aws.amazon.com/AmazonS3/latest/userguide/checking-object-integrity.html) и [MinIO AIStor S3 compatibility](https://docs.min.io/aistor/developers/s3-api-compatibility/). MinIO не назначается дефолтом до отдельной проверки дистрибутива, лицензии и поддержки.

### 6.3. Предлагаемая модель

```text
assets
  id
  generation             -- монотонная/UUID generation конкретного upload
  backend
  bucket
  storage_key            -- уникален для (id, generation)
  sha256
  size_bytes
  media_type
  format
  state: uploading | ready | deleting
  created_at
  deleted_at

  UNIQUE (id, generation)
  UNIQUE (backend, bucket, storage_key)

scene_assets
  scene_id
  asset_id
  asset_generation
  role: original
  source_type
  source_revision
  created_at
```

Asset identity включает неизменяемую generation/upload identity. Каждый re-upload получает новую generation и новый storage key, даже при совпадающем SHA-256. Key может использовать content-derived prefix, например `sha256/ab/cd/<full-hash>/<generation>`, но не переиспользуется между generations. Дедупликация между разными владельцами или будущими workspaces не включается без анализа приватности и авторизации. Reference counting выполняется по серверным связям на точную `(asset_id, generation)`, а не по имени файла или одному digest.

### 6.4. Upload и delete protocols

Upload:

1. В PostgreSQL создать upload/asset ID, generation, уникальный server-side key, состояние `uploading` и ограничение размера.
2. Записать временный объект, инкрементально считая bytes и SHA-256.
3. Опубликовать immutable object; для ФС использовать temp+rename, для S3 — документированный upload/copy/complete protocol без ложного обещания atomic rename.
4. Проверить HEAD/size/digest там, где backend поддерживает.
5. В PostgreSQL transaction перевести точную generation в `ready` и создать связь со сценой.
6. Удалить временный upload. Видимая сцена может ссылаться только на `ready`.

Любое создание новой ссылки выполняется в DB transaction с блокировкой/проверкой asset row: ссылки на `deleting` запрещены. Поэтому delete-vs-link имеет однозначный порядок — либо ссылка создана до отметки `deleting` и учитывается reference check, либо после отметки создание ссылки отклоняется.

Delete:

1. DB transaction удаляет/закрывает связи, при отсутствии оставшихся ссылок помечает точную generation как `deleting` и создаёт outbox job с `asset_id + generation + storage_key`.
2. Worker перед физическим удалением повторно проверяет отсутствие ссылок на эту точную identity; при наличии ссылки объект не удаляется, а состояние проходит reconciliation.
3. Worker идемпотентно удаляет только immutable `storage_key` из job. Отложенная retry-доставка старого job не может удалить re-upload, потому что тот имеет другую generation и key.
4. Missing object при повторе не является фатальной ошибкой; missing referenced object — alert и ошибочное состояние.
5. Abandoned uploads и orphans удаляет GC после grace period с теми же identity и reference checks.

Обязательны concurrency-тесты delete-vs-link и delayed redelivery после re-upload. Lifecycle rules не должны самостоятельно удалять referenced objects. Они допустимы для временных uploads/quarantine и согласованного retention. См. [Amazon S3 Lifecycle](https://docs.aws.amazon.com/AmazonS3/latest/userguide/object-lifecycle-mgmt.html).

### 6.5. Чтение и прямые передачи

Первый вариант — API proxy/streaming: единая авторизация и одинаковый контракт для ФС/S3. Generic content API обязан сохранять HTTP method и пробрасывать применимые headers (`Range`, conditional headers) вместо создания пустого backend request. Контракт проверяется HTTP-тестом на `206 Partial Content`, корректный `Content-Range` и полный ответ без `Range`.

Short-lived presigned GET/PUT добавляются для снятия трафика с API после подтверждения потребности. Подпись выдаётся только после session/authz проверки, на конкретный key и короткий TTL; credentials не попадают во frontend/logs. Прямые multipart uploads и CDN не блокируют PostgreSQL core.

## 7. Серверный поиск и варианты специализированных систем

### 7.1. Первая версия — PostgreSQL

Предлагаемые фильтры: имя/`sceneKey`, kind, format, source, status, assignee/unassigned, class, shape type, scene tag, object count range, created/updated time и current revision. Поиск по умолчанию относится к current revision, а не ко всей истории.

Обязательны keyset pagination, стабильный order с уникальным tie-breaker, allowlist сортировок и запрет arbitrary SQL/JSONPath от клиента. Найденные IDs проходят authorization policy.

Для типовых фильтров создаются transactional projections:

```text
current_annotation_objects
  scene_id
  revision
  object_key
  class_id / class_label
  shape_type
  attributes jsonb

current_scene_tags
  scene_id
  revision
  tag
```

Полная геометрия остаётся в JSON. Projection перестраивается на save в той же транзакции для strong consistency. Если замеры покажут неприемлемую стоимость autosave, допускается outbox projection с явной freshness semantics и `indexed_revision`.

`jsonb + GIN` используется точечно. `jsonb_path_ops` поддерживает более узкий набор операторов, чем default `jsonb_ops`; выбор делается по реальным запросам. Наличие GIN не гарантирует его выбор планировщиком, поэтому нужны `EXPLAIN` на реалистичных объёмах. См. [PostgreSQL JSON Indexing](https://www.postgresql.org/docs/current/datatype-json.html#JSON-INDEXING), [JSON Functions](https://www.postgresql.org/docs/current/functions-json.html), [Text Search Indexes](https://www.postgresql.org/docs/current/textsearch-indexes.html) и [pg_trgm](https://www.postgresql.org/docs/current/pgtrgm.html).

### 7.2. Матрица последующих вариантов

| Система | Когда рассматривать | Роль в ПАРК | Обязательные ограничения |
|---|---|---|---|
| PostgreSQL FTS/GIN/`pg_trgm` | Имена, теги, комментарии, структурные фильтры и умеренный search UX | Основной search/reporting первой версии | Индексы и планы проверяются на реальных запросах |
| OpenSearch | Доказанная потребность в relevance, специальных анализаторах, сложных фасетах, typo tolerance или масштабе после PG optimization | Перестраиваемый derived index через outbox/CDC | Не system of record; refresh даёт eventual visibility; versioning, stale-event rejection, reindex и reconciliation обязательны |
| ClickHouse | Постоянный поток append-mostly событий и тяжёлая OLAP-нагрузка, мешающая OLTP | Аналитические события, агрегаты и исторические срезы | Не переносить туда users/sessions/scenes/current documents как system of record |
| DuckDB + Parquet | Периодические тяжёлые отчёты при допустимой задержке снапшота | Дешёвая offline/on-demand аналитика без отдельного сервера | Не live multiwriter OLTP и не актуальный online search backend |

Источники для последующей оценки: [OpenSearch Index Document](https://docs.opensearch.org/latest/api-reference/document-apis/index-document/), [OpenSearch Refresh](https://docs.opensearch.org/latest/api-reference/index-apis/refresh/), [ClickHouse Architecture](https://clickhouse.com/docs/concepts/core-concepts/academic-overview), [DuckDB Parquet](https://duckdb.org/docs/stable/data/parquet/overview).

Численные пороги перехода не фиксируются заранее. Основанием служат согласованный workload, воспроизводимый benchmark, измеренные PostgreSQL планы и требования freshness/latency. Любая secondary projection имеет scene/aggregate version, полный rebuild из PostgreSQL и reconciliation.

## 8. Multi-node, HA, backup и restore

### 8.1. Multi-node не равен HA

Общий PostgreSQL устраняет привязку состояния к памяти и SQLite-файлу одной API-ноды. Дополнительно требуются load balancing, health/readiness, общий лимит пулов соединений, reconnect/retry policy, shared object backend и корректное завершение работ.

Один PostgreSQL primary остаётся единой точкой отказа. Standby/replica сама по себе не обеспечивает automatic failover; асинхронная репликация допускает потерю последних транзакций и stale reads. Синхронная репликация меняет задержку и доступность записи. См. [PostgreSQL High Availability](https://www.postgresql.org/docs/current/high-availability.html).

HA topology выбирается после задания RPO/RTO. Managed PostgreSQL предпочтителен при недостатке ops-экспертизы. Self-hosted automatic failover требует отдельного ADR для Patroni/аналога, DCS, routing, fencing, мониторинга и регулярных failover drills.

### 8.2. Backup policy

Минимальный контур:

- регулярный PostgreSQL logical dump в custom format;
- отдельный backup/snapshot object storage и inventory;
- manifest, связывающий DB backup и полный восстановительный object set;
- шифрование, ограниченный доступ и off-host copy;
- задокументированные retention и периодические restore drills.

БД и объекты требуют одного recovery protocol. **Default без полной остановки записи:**

1. До запуска DB snapshot приостановить физическое удаление объектов и GC; metadata writes могут продолжаться.
2. Выполнить согласованный PostgreSQL dump.
3. Извлечь из этого dump полный inventory всех referenced asset identities и копировать каждый referenced object в backup. Физическое удаление остаётся приостановленным до завершения копирования и проверки.
4. Для каждого объекта записать в manifest backend/bucket/key, asset ID/generation, size и SHA-256; также зафиксировать identity/digest DB dump, время и recovery point. Пустой список missing/corrupt objects обязателен для успешного backup.
5. Объекты, созданные после DB snapshot, не нужны для восстановления этого snapshot и считаются безопасными extras; они не должны затемнять полноту referenced inventory.
6. После проверки manifest и копий снять запрет физического удаления.

Альтернатива — coordinated write freeze на весь DB+object snapshot, включая uploads, unlink/delete и GC. Она упрощает инвентарь, но увеличивает maintenance window и выбирается только при приемлемом простое. В обоих вариантах manifest содержит полный набор объектов, необходимых восстановленным ссылкам, а не выборку нескольких файлов.

`pg_dump` покрывает одну БД, но не cluster-wide roles/tablespaces; глобальные объекты требуют отдельной процедуры. Если периодический dump не покрывает RPO, добавляются base backup и непрерывный WAL archive/PITR; тогда объектный inventory должен быть согласован с выбранной PITR-точкой по отдельному runbook. См. [PostgreSQL SQL Dump](https://www.postgresql.org/docs/current/backup-dump.html) и [Continuous Archiving/PITR](https://www.postgresql.org/docs/current/continuous-archiving.html).

HA не заменяет backup; PITR не заменяет failover. Мониторинг WAL archiving и объектного backup обязателен.

### 8.3. Restore drill

На чистом isolated окружении:

1. Развернуть PostgreSQL и пустой object storage.
2. Восстановить БД и объекты по manifest.
3. Запустить schema/FK/integrity checks.
4. Проверить login, роли и sessions по выбранной политике.
5. Проверить current documents v1/v2, ревизии и gaps, review history.
6. Проверить assignments/search projections, если соответствующий этап уже выпущен.
7. Для **каждой** восстановленной asset reference проверить existence точного key, size и SHA-256/digest; нулевой missing/corrupt diff обязателен. Отдельно выполнить smoke-download облака и изображения, включая HTTP `206`/`Content-Range` для Range.
8. Перестроить secondary projections и получить нулевой diff.
9. Зафиксировать фактические длительность и точку восстановления, сопоставить с RPO/RTO.

Backup считается пригодным только после успешного restore drill, а не после создания dump-файла.

## 9. Миграция SQLite → PostgreSQL

### 9.1. Default: offline one-shot

По умолчанию выбирается maintenance window и одноразовый перенос. Online migration требует отдельного требования: expand/backfill, durable journal, high-water mark, delta sync, compare и controlled cutover. Наивный dual-write не атомарен между SQLite и PostgreSQL и не используется.

### 9.2. Отдельный project-owned мигратор

Новый бинарник, например `migrate-sqlite-to-postgres`, копирует таблицы напрямую, не вызывая `repo.save`. Это исключает новые revisions/events, повторный retention и непреднамеренный review reset.

Минимальные режимы:

```text
--source sqlite:...
--target postgres://...
--dry-run
--resume
--verify-only
--batch-size ...
--run-id ...
```

Source и target задаются отдельно. Непустой target без совпадающего run ledger отклоняется до записи. Ledger хранит digest неизменного SQLite snapshot, source schema version, target schema version, run ID и последний полностью committed batch. Resume разрешён только для того же run, совпадающих schema versions и digest; он проверяет их **до любой новой записи**. Поддерживаемое source state включает все 8 миграций.

Каждый batch rows и его checkpoint/run-ledger update фиксируются в **одной PostgreSQL transaction**. Недопустимы загруженные строки с непродвинутым checkpoint или checkpoint без соответствующих строк. Повтор частично подтверждённого batch допускается только через проверку полного semantic equality существующих строк; иначе run останавливается.

### 9.3. Протокол переноса

1. **Rehearsal:** полный прогон на копии реальных данных, измерение длительности и restore test.
2. **Preflight:** проверка source schema, SQLite integrity/FK, свободного места, прав target и пустого/разрешённого target.
3. **Write freeze:** остановка API writes, imports и workers, завершение активных работ.
4. **Snapshot:** согласованный SQLite snapshot через Online Backup API, а не простой `cp` живой БД без WAL; исходный snapshot сохраняется неизменным, его digest попадает в run ledger. См. [SQLite Online Backup](https://www.sqlite.org/backup.html).
5. **Schema init только до load:** один init/deployment job создаёт PostgreSQL schema без destructive `DROP`. Fresh-install seed отделён от schema-only migration и в переносе не запускается, чтобы не воскрешать удалённые встроенные классы из SQLite migration `0005_class_definitions.sql`.
6. **Chunked load:** FK-safe порядок, stable IDs, явные преобразования timestamps/boolean/JSON; batch и checkpoint атомарны, как определено выше.
7. **Sequences:** корректный `setval` после загрузки.
8. **Verify:** полный набор проверок ниже; schema init на этом шаге уже не выполняется.
9. **Publish/cutover:** публикация ранее созданной и проверенной схемы и запуск PG API без повторного init или seed.
10. **Smoke tests:** login, scenes, save/load, review, revisions, object download и import/export. Revision-conflict smoke относится к этапу C и не требуется для cutover этапа B.
11. **Unfreeze и наблюдение:** сначала API, затем workers; SQLite остаётся sealed/read-only.

`pgloader` допустим для rehearsal/сравнения, но production copy должен иметь явную схему, casts и проверки. Нельзя принимать автоматические преобразования и destructive defaults без отдельной проверки. См. [pgloader SQLite reference](https://pgloader.readthedocs.io/en/latest/ref/sqlite.html).

### 9.4. Проверка данных

- Counts и контрольные агрегаты по всем таблицам; одних counts недостаточно.
- PK/unique/FK/orphan checks и сохранение stable IDs/scene keys.
- Семантическое равенство canonical JSON и повторная валидация v1/v2 documents/revisions.
- Сохранение номеров ревизий и gaps после pruning; retention повторно не применяется.
- Отдельное правило для legacy current documents, у которых история могла появиться позже.
- Сохранение ownership, ролей, password hashes/external subjects, statuses, review actors/events/timestamps.
- Проверка `object_count` и явная блокировка cutover при неподдержанных расхождениях.
- Проверка asset/cloud references, размеров и SHA-256 там, где доступны.
- Source fingerprint не изменился; sequences принимают новые IDs.
- Пропущенные/quarantined записи перечислены явно; по умолчанию список пуст.

Повторный run/resume не увеличивает revisions, не создаёт events/assets, не меняет timestamps и даёт нулевой semantic diff. `ON CONFLICT` допустим только с проверкой, что существующая строка совпадает с исходной.

### 9.5. Перенос файлов отделён от переноса БД

1. Перенести metadata в PostgreSQL, сохранив существующие FS paths.
2. Построить manifest source path/size/SHA-256.
3. Скопировать объекты в content-addressed storage.
4. Проверить digest/HEAD и полноту inventory.
5. Обновить asset references отдельной миграцией.
6. Удалять старые файлы только после grace period и успешной проверки.

Это уменьшает blast radius и позволяет независимо управлять DB и object-storage откатом.

### 9.6. Rollback matrix

| Ситуация | Стратегия |
|---|---|
| Ошибка до cutover | Не публиковать target; продолжить SQLite |
| Ошибка после cutover, новых записей нет | Остановить PG API и вернуть сохранённый immutable SQLite snapshot |
| Новые записи в PG есть, схема совместима | Freeze writes, проверенный reverse delta в новый SQLite, verify, затем открытие старой версии |
| Добавлены team-only assignments/outbox/assets | Возврат на старый SQLite не является lossless; PostgreSQL restore/PITR или заранее определённый export |
| Reverse migration отсутствует после production writes | Roll-forward либо PostgreSQL restore с явно принятой потерей интервала данных |

До первой записи rollback прост; после неё старый SQLite stale. Нужна заранее выбранная политика: проверенный reverse export на PG core либо rollback только до writes и PostgreSQL recovery после них. Постоянный bidirectional dual-write ради rollback запрещён. Sessions после отката могут отсутствовать; повторный вход включается в runbook.

## 10. Этапность поставки

| Этап | Содержимое | Независимый результат |
|---|---|---|
| A. PostgreSQL core | PG schema/repositories, composition, v1/v2, auth/classes/revisions/review, contract tests, PG CI, Compose | Существующий продукт на single-node PostgreSQL |
| B. Migration и DR | Migration CLI, dry-run/resume/verify, cutover/rollback, backup/restore и restore drill | Проверенный переход существующих установок |
| C. Team integrity | Expected revision/ETag, revision response, author/review revision, server authorization | Нет молчаливой потери правок; однозначный review |
| D1. Assets/FS | StorageBackend, asset metadata, upload/delete/GC, generic content API | Локальные изображения/облака становятся server-backed |
| D2. S3 и multi-node | Shared object backend, две stateless API-ноды, persistent jobs для обязательных workflows | Общая работа без sticky sessions |
| E. Assignment | Owner assignment, history, annotator queue, атомарный claim, UI | Командное распределение работ |
| F. Search | Projections, filters, pagination, rebuild/reconciliation, UI | Серверный поиск по текущей разметке |
| G. Process analytics | Metric dictionary, SQL/API, fixture tests, затем UI | Workload/backlog/review/outcome метрики |
| H. Durable import | Job IDs, retry/lease, persisted progress, reconnect | HF import переживает падение ноды |
| Опционально | OpenSearch/OLAP evaluation | Только по подтверждённой нагрузке |

C предшествует assignments. D1/D2 могут частично идти параллельно с C/E после согласования API. H включается в первый multi-node релиз, если durable HF import обязателен для него. Числовые SLO добавляются после замеров.

### 10.1. Минимальный словарь процессных метрик для этапа G

До SQL/API и UI фиксируется версионированный metric dictionary. Минимальные определения:

| Метрика | Формальное определение |
|---|---|
| Backlog snapshot | Число сцен на момент `as_of`, сгруппированное по текущему `review_status` и активному assignee; unassigned — отдельная группа. Это snapshot текущего состояния, не сумма событий |
| Assigned/submitted/approved volume | Число соответствующих durable events за полуинтервал `[from, to)` по `occurred_at`; равные timestamps упорядочиваются и дедуплицируются по event ID. Event count и число distinct scenes публикуются как разные метрики |
| Review turnaround | Для завершённого review cycle — длительность от matching submit до первого последующего approve/reject того же cycle и reviewed revision. Каждый cycle получает durable `review_cycle_id`; resubmit после reject/reopen создаёт новый cycle. Открытые cycles показываются отдельно на `as_of` и не входят в распределение завершённых длительностей |
| Reject/reopen volume | Число reject и reopen events за `[from, to)` независимо по каждому типу; повторный submit не маскирует предыдущие решения |
| First-pass approval | Доля сцен, чей **первый завершённый** review cycle закончился approve, среди сцен, у которых terminal approve/reject первого завершённого cycle попал в `[from, to)`. Сцены без завершённого cycle и неоднозначные legacy cycles исключаются с опубликованным exclusion count |

Все duration-метрики задают timezone, единицы, агрегат и правила выбросов/percentiles в словаре. Ни turnaround, ни autosave/revision count, ни first-pass approval не называются accuracy, geometric quality или фактическим рабочим временем аннотатора. Fixture tests обязаны покрывать границы интервала, одинаковые timestamps, reject→resubmit, reopen, открытый cycle и legacy exclusions.

## 11. Новая формулировка issue #156

### Название

**PostgreSQL и командная платформа производства разметки**

### Цель

> Сделать PostgreSQL системой записи ПАРКА для командного производства разметки: сохранить существующие auth/review/revision/exchange-контракты, обеспечить проверяемую миграцию SQLite→PostgreSQL и эксплуатационное восстановление, затем поэтапно добавить распределение сцен, серверный поиск по текущей разметке, процессную аналитику и работу нескольких stateless API-нод. Облака и изображения хранить вне PostgreSQL за StorageBackend с FS/S3 реализациями и восстановимой согласованностью metadata ↔ objects.

### Scope эпика

- PostgreSQL repositories/migrations и отдельный schema init job.
- Все текущие данные после SQLite migration 0008.
- JSON v1/v2, users/sessions, owner/annotator, scenes/classes/revisions/review.
- Revision concurrency и revision-aware review.
- Asset metadata, FS/S3 StorageBackend и secure content API.
- Multi-node без sticky sessions.
- Assignment/history/queues и атомарный claim.
- PostgreSQL search, pagination и rebuildable projections.
- Процессная/объёмная аналитика.
- Migration CLI, backup/restore/rollback и restore drills.
- Durable outbox/jobs там, где побочный эффект должен переживать падение ноды.

### Non-goals

Соответствуют разделу 3.2: никаких новых ролей, multi-tenancy, OIDC/Potree, полной нормализации геометрии, multi-primary, постоянного dual-write и обязательных OpenSearch/ClickHouse.

## 12. Acceptance criteria

### PostgreSQL core

- [x] Существующие backend contract tests проходят на PostgreSQL без SQLite-файла.
- [x] Покрыты auth, classes, scenes, v1/v2 annotations, revisions/retention, review и HF content с зафиксированным текущим HTTP-контрактом.
- [x] Свежая установка поднимается документированным deployment path; schema-only init не выполняет fresh-install seed.
- [x] Schema migrations выполняет один init job; параллельный запуск API replicas не меняет схему конкурентно.

### Миграция

- [ ] Fixture включает v1/v2, image/point-cloud, revision gaps/pruning, NULL actor, external user, HF scene, review auto-event и sessions по выбранной политике.
- [ ] IDs, revision numbers, timestamps, statuses, JSON semantics и object references совпадают.
- [ ] Повторный запуск даёт нулевой semantic diff и не меняет revisions/events.
- [ ] Прерванный batch продолжается через `--resume` только при совпадающих snapshot digest и schema versions.
- [ ] Тесты сбоя до commit и после commit, но до ответа CLI, доказывают атомарность batch+checkpoint и безопасный resume.
- [ ] Повтор частично загруженного batch либо подтверждает semantic equality каждой существующей строки, либо останавливается без новых записей.
- [ ] Изменение source fingerprint блокирует publish.
- [ ] Непустой несвязанный target отклоняется до записи.
- [ ] Verify-only обнаруживает намеренно внесённые расхождения в тестах.

### Team integrity

- [ ] Load возвращает server revision/ETag; save существующего документа требует expected revision, первый save — явный creation precondition.
- [ ] Legacy client без precondition получает документированный отказ; save возвращает новую server revision.
- [ ] Stale expected revision получает 409/412 и не создаёт ревизию, search projection, review event или outbox event.
- [ ] Submit/approve/reject/reopen требуют expected current revision; новые review events содержат `reviewed_revision`.
- [ ] Race-тест `approve N` параллельно `save N+1` исключает `approved` для N+1 по решению о N; auto-reset event ссылается на N+1.
- [ ] Server authorization проверяется для scenes, save, review, assignments и content API; сокрытие чужой/недоступной сцены не зависит только от UI.

### Backup/restore/rollback

- [ ] Существуют исполняемые backup/restore procedures для PostgreSQL и object storage с общим manifest и полным referenced-object inventory.
- [ ] Backup-тест доказывает, что физическое удаление не может обогнать копирование объекта, referenced в DB snapshot.
- [ ] Restore drill на чистом окружении проверяет login, documents, revisions, review и content download.
- [ ] Restore проверяет existence, size и digest **каждой** восстановленной asset reference; missing/corrupt diff равен нулю.
- [ ] Runbook раздельно описывает rollback до и после production writes.
- [ ] RPO/RTO/retention заполнены пользователем; результаты restore drill измерены и сопоставлены с ними.

### Multi-node/storage

- [ ] Две API-ноды обслуживают одну cookie-сессию без sticky routing.
- [ ] Сцена, записанная через одну ноду, читается через другую.
- [ ] Object bytes доступны через обе ноды при shared backend.
- [ ] Generic content API пробрасывает method/headers; HTTP Range-тест возвращает `206` и корректный `Content-Range`.
- [ ] Delete-vs-link тест исключает новую ссылку на `deleting`; повторная доставка deletion/job не удаляет объект с оставшимися ссылками.
- [ ] Delayed redelivery старого deletion job после re-upload не удаляет новую generation/key.
- [ ] Сбой DB transaction после upload оставляет устранимый orphan, но не видимую ready-сцену без объекта.
- [ ] После lease expiry и повторного claim просроченный worker не может обновить progress или complete job с прежним `attempt`; retry сохраняет стабильную idempotency identity.
- [ ] Annotator не получает защищённый asset через смену scene ID или URL.

### Assignment/search/analytics

- [ ] При параллельных claim одной unassigned сцены успешен не более одного исполнителя; результат виден в history.
- [ ] Существующие role/review tests проходят; новых ролей нет.
- [ ] Search fixture с известными classes/tags/shapes/statuses возвращает точный ожидаемый набор.
- [ ] Pagination не дублирует и не пропускает строки при документированной модели конкурентных изменений.
- [ ] Search projection полностью перестраивается из current JSON; reconciliation даёт нулевой diff.
- [ ] Analytics fixture даёт заранее вычисленные backlog, event volumes, turnaround, reject/reopen и first-pass approval по определениям словаря.
- [ ] Тесты метрик покрывают `[from,to)`, одинаковые timestamps/event IDs, открытые и повторные review cycles и legacy exclusions.
- [ ] Workflow-метрики не называются accuracy, geometric quality или рабочим временем.

## 13. Продуктовые решения до утверждения соответствующих этапов

| Решение | Предлагаемый default | Что блокирует |
|---|---|---|
| PostgreSQL для всех установок или team profile | Team/multi-node обязателен; срок SQLite feature parity отдельно ограничить | Поддержка двух СУБД |
| Допустимый maintenance window | Offline one-shot | Миграция и cutover |
| RPO/RTO/retention/off-host backup | Числа не заданы | Backup/HA и приёмка DR |
| Сохранение sessions | Требует выбора; допустим общий re-login | Migration policy |
| Reverse SQLite export | Выбрать до PG core release | Rollback после writes |
| Server upload local-file сцен | Обязателен для командных сцен; legacy local-file может остаться отдельным режимом | Assets/multi-node |
| S3 backend и vendor | S3-compatible для multi-node; vendor не выбран | D2 |
| API streaming vs presigned | Сначала API streaming, presigned по потребности | Content API |
| Один или несколько assignees | Один активный; agreement — отдельный эпик | Assignment schema |
| Self-claim и видимость очередей | Не утверждено | Queue/authz UI |
| Права annotator вне назначений | Не утверждено; текущие глобальные права нельзя молча сохранить | Server authorization |
| Обязательность expected revision | Обязателен для каждого save существующего документа в team mode | API contract и clients |
| Первый save документа | Явный `If-None-Match: *` или `expectedRevision = 0` | Creation race |
| Legacy clients без expected revision | `428 Precondition Required`; last-write-wins не предлагать как безопасный default | Совместимость API |
| Conflict UX | Сначала reload/повтор; diff/merge отдельно | Web team mode |
| Обязательные search filters и freshness | Начать с current revision и strong transactional projection | Search API/UI |
| Содержание «качества» | Сначала процессные/объёмные метрики | Analytics |
| Projects/workspaces | Не вводить | Data/authz scope |
| Revision/event retention | Согласовать с аналитикой | Исторические метрики |

## 14. Основные риски

| Риск | Смягчение |
|---|---|
| Долгая поддержка двух СУБД | Ограниченный transition period; team-only features только PostgreSQL |
| Lost update после переезда | Expected revision до assignments |
| Непредсказуемый `jsonb` search | Targeted projections, реальные query plans и rebuild tests |
| DB/object transaction gap | Upload-first, ready metadata, outbox/GC и reconciliation |
| Рассинхронизация DB/object backup | Общий recovery protocol, deletion freeze, полный manifest и per-reference restore verification |
| Local FS в multi-node | Shared backend; локальный FS только single-node |
| Миграция через `repo.save` | Прямой copy, staging и verify |
| Byte comparison JSON | Semantic JSON comparison |
| Revision pruning искажает историю | Durable assignment/review events и согласованный retention |
| Неоднозначный review | Expected revision на каждом transition, `reviewed_revision` и race-тест approve/save |
| In-memory jobs теряются | Durable jobs для production multi-node |
| Просроченный worker портит новую попытку | Monotonic fencing token, heartbeat, conditional updates и immutable side-effect targets |
| Процессные метрики выдаются за качество | Metric dictionary и отдельный ground-truth эпик |
| PostgreSQL ошибочно считается HA | Отдельные backup/PITR/failover решения и drills |
| Presigned URL обходит авторизацию | Authz до подписи, private bucket и короткий TTL |
| Rollback на stale SQLite | Freeze, reverse reconciliation или PostgreSQL recovery |

## 15. Предлагаемые дочерние issues

1. Спецификация и новые ADR: supersede ADR-028, data/storage/migration decisions.
2. PostgreSQL repositories/schema и общий contract-test suite.
3. SQLite→PostgreSQL migrator с dry-run/resume/verify.
4. Deployment, backup/restore, cutover/rollback и restore drill.
5. Revision concurrency и revision-aware review.
6. Asset model и FS StorageBackend.
7. S3-compatible storage и stateless multi-node.
8. Server-side team authorization.
9. Assignment, history и очереди.
10. PostgreSQL search, rebuild/reconciliation и UI.
11. Процессная аналитика и metric dictionary.
12. Durable HF import/outbox.
13. OpenSearch evaluation — только по подтверждённой потребности.
14. Analytical storage evaluation — после определения retention и OLAP-нагрузки.
