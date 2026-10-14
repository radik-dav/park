# #44: Серверная валидация документов аннотаций по JSON Schema v1

**Issue:** [#44 — Validate annotation documents against JSON Schema v1 on backend](https://github.com/radik-dav/point-cloud-app/issues/44)
**Дата:** 2026-10-14
**Статус:** Approved (brainstorming 2026-10-14)

## Контекст

`POST /api/annotations` принимает любой валидный JSON: проверяется только синтаксис
(400) и наличие `scene.sourcePointCloud.relativePath` (400, `MissingSceneId`).
Документ, не соответствующий схеме v1 (`docs/schemas/pca-annotation.v1.schema.json`,
draft-07), молча сохраняется и потом взрывается на чтении — в frontend-restore или
при экспорте. Нужна серверная валидация по схеме с понятным ответом 422.

Продуктовый задел: HuggingFace-импорт (M8) будет вторым путём записи документов —
валидация должна быть переиспользуемым модулем, а не кодом внутри HTTP-обработчика.

## Решения (из brainstorming)

1. **Валидация — в API-слое**, вызывается из `save_annotations` до `repo.save`.
   Хранилище (`AnnotationRepository`, SQLite) не меняется. Обоснование: схема v1 —
   контракт обмена (API), а не хранилища; рассматривались варианты «внутри
   репозитория» (рост связности, протаскивание 422 через `RepositoryError`) и
   «кастомный axum-extractor» (ломает сигнатуры и тесты ради одной ручки).
2. **Переиспользуемый модуль** `application/validation.rs` с функцией
   `validate_annotation_document(&Value) -> Result<(), Vec<String>>` — HuggingFace-импорт
   подключит её одной строкой без переделки.
3. **Формат 422** — русский каркас + детали крейта на английском: полный перевод
   всех видов ошибок JSON Schema — хрупкий маппинг, который придётся поддерживать
   при каждом обновлении крейта/схемы; потребитель ошибки — разработчик/интегратор.
4. **Охват — только `POST /api/annotations`.** `import-storage` не валидируется
   (разовый инструмент, legacy-файлы созданы нашим экспортом); GET не меняется;
   frontend не меняется (его автосейв-документы собираются `mapToAnnotationV1`
   и обязаны проходить схему — это проверяется тестом).

## Архитектура

```
packages/api/src/
  application/
    validation.rs      # НОВОЕ: validate_annotation_document + компиляция схемы (OnceLock)
  api/
    handlers/annotations.rs  # + вызов валидации в save_annotations
    errors.rs                # + ApiError::UnprocessableEntity (422)
```

- Схема встраивается в бинарь:
  `include_str!("../../../docs/schemas/pca-annotation.v1.schema.json")` —
  единый источник правды, никаких runtime-файлов и рассинхрона копий.
- Валидатор компилируется один раз: `static VALIDATOR: OnceLock<Validator>`;
  draft-07 определяется из `$schema` самим крейтом (`jsonschema::validator_for`).
- Зависимость: `jsonschema = "0.42"`, `default-features = false` — все `$ref`
  в схеме локальные (`#/$defs/...`), HTTP/file-резолверы и TLS-стек
  (aws-lc-rs/ring) не нужны.

### Поток `save_annotations`

1. Извлечение JSON (как сейчас): синтаксическая ошибка → 400, неверный
   Content-Type → 415.
2. **НОВОЕ:** `validate_annotation_document(&document)` → `Err(errors)` →
   422 с перечнем ошибок.
3. `repo.save(&document)` — без изменений.

Порядок принципиален: 400 «некорректный JSON» ≠ 422 «JSON валиден, но не по
схеме». `MissingSceneId` (400) остаётся достижимым после валидации: схема
допускает ветки `uri`/`storageKey` в `sourcePointCloud` — такие документы
пройдут схему и упадут на извлечении scene_id, как раньше.

## Формат ошибки 422

Тело — стандартное `{ "error": "<сообщение>" }`. Сообщение:

```
Документ не соответствует схеме аннотаций v1 (3 ошибки):
• /objects/0/shape — "cuboid" is a required property
• /scene/id — String is shorter than 1 characters
• /formatVersion — "1.0.0" was expected
```

- Русский заголовок со счётчиком; склонение: `1 ошибка / 2 ошибки / 5 ошибок`.
- Каждая строка: `<instance_path> — <сообщение крейта>`; путь корня — `/`.
- Лимит: первые 10 ошибок, хвост — строка `• … и ещё K ошибок` (K ≥ 1).
- Порядок ошибок — порядок обхода крейта (детерминирован для данного документа;
  тесты проверяют наличие подстрок, а не порядок).

## Тестирование

**Unit (`application/validation.rs`, модуль `#[cfg(test)]`):**

- `examples/annotation-v1.json` (через `include_str!`) → `Ok`.
- Нет `formatVersion` → Err, сообщение содержит `/formatVersion`... (фактически:
  ошибка required на корне, путь `/`) — проверка по подстроке `formatVersion`.
- Лишнее свойство на корне → Err с `additionalProperties`-сообщением.
- `shape` без `cuboid` → Err, путь содержит `/objects/0/shape`.
- Неверный `rotation.type` → Err (enum).
- Пустой `scene.id` → Err (minLength).
- Документ с >10 ошибками → сообщение содержит `… и ещё`.

**Integration (`tests/annotations_api.rs`):**

- POST документа без `objects` → 422, русский заголовок, перечень ошибок в теле.
- POST `examples/annotation-v1.json` → 200, round-trip через GET совпадает.
- POST документа с веткой `uri` (без `relativePath`) → проходит схему → 400
  `MissingSceneId` (защита регресса порядка проверок).

**Frontend-совместимость (ручная проверка при реализации):** документ,
собранный `mapToAnnotationV1` (реальный автосейв), валидируется схемой —
прогон через юнит-тест на снапшоте реального payload'а автосейва
(взять из integration-теста frontend `map-to-annotation-v1.test.ts`).

## Документация

- `packages/api/AGENTS.md` — в описании `POST /api/annotations` добавить 422.
- Отдельный ADR не требуется: решение — прямое следствие постановки issue и
  ADR-009 (валидация на границе API, хранилище за трейтом). Фиксируется здесь.

## Не-цели

- Валидация `import-storage` и GET-ответов.
- Изменения frontend (включая обработку 422 — существующий toast
  «Не удалось сохранить аннотации» достаточен).
- Перевод сообщений крейта `jsonschema` на русский.
- Валидация `format`/`date-time` форматов (в схеме их нет; включать
  format-assertions не требуется).

## Риски

- **Рассинхрон frontend/backend по схеме** — ловится тестом совместимости
  (см. выше) и smoke перед PR.
- **Новая зависимость** `jsonschema` в docker-сборке: с `default-features = false`
  дерево умеренное; проверить `cargo build --locked` и CI build-джобу.
- **Производительность**: компиляция схемы — один раз; валидация документа —
  микросекунды для документов MVP-размера; пренебрежимо.
