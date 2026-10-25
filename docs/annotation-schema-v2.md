# Схема аннотаций v2 (JSON)

v2 — аддитивное обобщение [схемы v1](./annotation-schema-v1.md): единый exchange-формат для point cloud и image сцен. **Запись и экспорт выполняются в v2; чтение v1 сохраняется.** При загрузке v1-документ мигрируется в памяти в v2 без массового переписывания хранимых документов.

| Артефакт | Путь |
|----------|------|
| JSON Schema | [`docs/schemas/pca-annotation.v2.schema.json`](./schemas/pca-annotation.v2.schema.json) |
| Пример image-сцены | [`examples/annotation-v2.json`](../examples/annotation-v2.json) |
| Предыдущая версия | [`docs/annotation-schema-v1.md`](./annotation-schema-v1.md) |

## Валидация

```bash
npx ajv-cli validate -s docs/schemas/pca-annotation.v2.schema.json -d examples/annotation-v2.json
```

Backend выбирает схему по корневому `formatVersion`: `1.x` → v1, `2.x` → v2. Неподдерживаемая или отсутствующая версия отклоняется с HTTP 422. Сами схемы фиксируют канонические значения `1.0.0` и `2.0.0`.

## Отличия от v1

### Корневой объект

- `formatVersion` — строка `2.0.0`.
- Добавлен опциональный `tags: string[]` — метки всей сцены.
- Поля `$schema`, `export`, `scene`, `classDefinitions` и `objects` сохранены.

### Источник сцены

`scene` содержит ровно одно из полей:

| Поле | Назначение |
|------|------------|
| `sourcePointCloud` | Ссылка на облако точек; структура v1 без изменений. |
| `sourceImage` | Ссылка на изображение. |

Обе ссылки поддерживают ровно одну адресацию: `relativePath`, `uri` или `storageKey`. Для `sourceImage` дополнительно доступны опциональные `width` и `height` — целые положительные размеры в пикселях. Ключ сцены в backend по-прежнему извлекается из `relativePath`.

### Геометрия объектов

Как и в v1, геометрия находится в `objects[].shape`. Поле `type` выбирает ровно один вариант:

| `type` | Обязательное поле | Структура |
|--------|-------------------|-----------|
| `cuboid` | `cuboid` | `center`, `size`, `rotation` — без изменений относительно v1. |
| `rect` | `rect` | `x`, `y`, `width`, `height`. |
| `polygon` | `polygon` | `points`, минимум 3 точки `{x, y}`. |
| `polyline` | `polyline` | `points`, минимум 2 точки `{x, y}`. |
| `point` | `point` | `x`, `y`. |

Все координаты и размеры 2D-геометрии — числа в пикселях изображения. Начало координат — левый верхний угол, ось X направлена вправо, ось Y — вниз (конвенция COCO).

Классы, атрибуты объектов, временные метки и метаданные экспорта наследуют правила v1.
