# #45: История ревизий аннотаций (backend)

**Issue:** [#45 — Keep annotation revision history](https://github.com/radik-dav/point-cloud-app/issues/45)
**Дата:** 2026-10-14
**Статус:** Approved (brainstorming 2026-10-14)

## Контекст

Каждое автосохранение затирает предыдущую версию документа (`annotation_documents`
хранит только последнюю; счётчик `revision` — задел из #42 — инкрементируется,
но старые содержимые теряются). Нужны: таблица ревизий (каждый save = запись),
чтение истории через API, настраиваемый лимит глубины. UI — опционален в issue
и в эту итерацию **не входит** (решение brainstorming: API-first, UI истории —
отдельная issue).

## Решения (из brainstorming)

1. **Только backend.** Откат не требует эндпоинта: клиент читает ревизию N и
   отправляет её обычным POST — создаётся новая ревизия (restore-as-new-revision,
   как в CVAT).
2. **Лимит глубины — env `ANNOTATION_REVISION_LIMIT`** (u32, дефолт 50, `0` =
   безлимит). Очистка при каждом save в той же транзакции. Невалидное значение —
   fail-fast при старте. Дефолт 50: документ ~10–50 КБ, 50 ревизий ≈ 0,5–2,5 МБ
   на сцену — ничто для SQLite; покрывает рабочую сессию правок с запасом.
3. **Полная копия документа на save**, не diff: документы мелкие (только
   кубоиды, облако точек в документ не входит); diff экономил бы ~90% от «почти
   ничего» ценой алгоритма патчинга, реконструкции цепочек и нового класса отказов
   (повреждённое звено → нечитаемые поздние ревизии). Пересмотр — если документы
   вырастут на порядки.
4. **Бэкфилл-миграция**: существующие документы получают по одной ревизии
   (текущий номер, текущий документ) — иначе у сцены с revision=5 история
   пуста, а GET текущей ревизии вернёт 404 (с виду баг).

## Архитектура

### Миграция `0003_annotation_revisions.sql`

```sql
CREATE TABLE annotation_revisions (
    scene_id     INTEGER NOT NULL REFERENCES scenes (id),
    revision     INTEGER NOT NULL,
    document     TEXT NOT NULL,
    object_count INTEGER NOT NULL,
    created_at   TEXT NOT NULL,
    PRIMARY KEY (scene_id, revision)
);

-- Бэкфилл: одна ревизия на каждый существующий документ.
INSERT INTO annotation_revisions (scene_id, revision, document, object_count, created_at)
SELECT scene_id, revision, document, object_count, updated_at
FROM annotation_documents;
```

### Хранилище (`infrastructure/sqlite.rs`)

`save()` в существующей транзакции: upsert сцены → чтение нового номера ревизии
→ **INSERT в `annotation_revisions`** → upsert документа → **очистка**: при
`limit > 0` — `DELETE ... WHERE scene_id = ? AND revision <= latest - limit`.
Номера монотонны, «дырки» в начале истории после очистки — норма (номер —
identity, не позиция). `delete_scene` каскадно удаляет ревизии в своей
транзакции. `import-storage` получает ревизии автоматически (идёт через `save()`).

Трейт `AnnotationRepository` += :

```rust
async fn list_revisions(&self, scene_key: &str) -> Result<Vec<RevisionSummary>, RepositoryError>;
async fn load_revision(&self, scene_key: &str, revision: i64) -> Result<Value, RepositoryError>;
```

`RevisionSummary` (domain, serde camelCase): `{ revision: i64, object_count: i64,
updated_at: String }` → JSON `{ revision, objectCount, updatedAt }`.

Новый `RepositoryError::RevisionNotFound` → 404 «Ревизия не найдена».

### Лимит

`main.rs` читает `ANNOTATION_REVISION_LIMIT` (дефолт 50), парсит u32, ошибка —
завершение с сообщением. `build_app(database_url, revision_limit)` пробрасывает
лимит в `SqliteAnnotationRepository` (поле).

### API

- `GET /api/annotations/{scene_id}/revisions` → `200 RevisionSummary[]`,
  сортировка revision DESC. Сцены нет → 404 «Аннотации для сцены не найдены».
- `GET /api/annotations/{scene_id}/revisions/{n}` → `200` полный документ
  ревизии. Сцены нет → 404 то же сообщение; ревизии нет (включая вычищенные
  лимитом) → 404 «Ревизия не найдена».

### Ошибки и края

- Каждый save создаёт ревизию, включая идентичную по содержимому — согласовано
  с существующей семантикой счётчика (`post_twice_increments_revision` не
  меняется) и acceptance criterion «каждое автосохранение = ревизия».
- Валидация (#44) идёт до save, значит в историю попадают только схемно-валидные
  документы.
- Конкурентность: single-user MVP; транзакция save защищает от гонки
  «инкремент/insert/очистка».

## Тестирование

**Unit (`sqlite.rs`):**
- save создаёт ревизию; N saves → N ревизий с точными документами и номерами.
- Очистка: limit=2, 3 saves → остаются ревизии 2 и 3.
- limit=0 → очистки нет.
- `load_revision` отдаёт исходный документ ревизии; несуществующая → RevisionNotFound.
- `delete_scene` удаляет ревизии.
- Бэкфилл: БД на схеме 0001+0002 → миграция 0003 → ревизия текущего документа
  на месте.

**Integration (`tests/revisions_api.rs`):**
- 3 POST → список из 3 метаданных (DESC, корректные revision/objectCount).
- GET ревизии 1 → исходный документ первой версии.
- Неизвестная сцена → 404 «Аннотации для сцены не найдены» (оба эндпоинта).
- Неизвестная ревизия → 404 «Ревизия не найдена».
- `build_app` с limit=2 → после 3 POST в списке 2 ревизии (3 и 2).

**Docs:**
- `packages/api/AGENTS.md` — эндпоинты, env `ANNOTATION_REVISION_LIMIT`.
- Корневой `AGENTS.md` — M6: #45 сделана, убрать из «Не реализовано», env-секция.
- ADR-011 — форма таблицы, монотонность номеров, restore-as-new-revision,
  лимит через env (решение нетривиальное — фиксируется).

## Не-цели

- UI истории и отката (отдельная issue).
- Diff-ревизии, снапшоты+патчи.
- Лимит per-scene, ручное удаление отдельных ревизий, эндпоинт отката.
- Изменения frontend.

## Риски

- **Рост БД**: безлимит (`0`) + активный автосейв — БД растёт линейно; принято
  осознанно, дефолт 50 защищает.
- **Миграция 0003 на больших существующих БД**: бэкфилл — один INSERT...SELECT,
  линейный; на dev-объёмах мгновенно.
- **Слэши в scene_id** (ограничение маршрута `{scene_id}` из #44): новые
  эндпоинты наследуют то же поведение — scene_key со слэшами недоступен по API;
  не ухудшает статус-кво.
