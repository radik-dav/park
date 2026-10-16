# Hugging Face Import — ROADMAP

**Статус: частично реализовано.** Backend (#50) — search/tree/download, кеш облаков,
`GET /api/scenes/{id}/cloud`: готово (ADR-012). SSE-прогресс (#51): готов (ADR-013) —
`POST /api/huggingface/import` стримит события формата ниже с дополнениями
`file_completed.sceneId` и `error.filename`; отмена — разрыв SSE-соединения.
UI (#52) — открыт; директория `packages/web/src/features/import-from-huggingface/`
не существует. Реализация оставшихся шагов — по своим issue + ADR (см. `docs/adr.md`).

Зафиксированное видение (на момент проектирования):

## Operations

1. Search datasets by tag (point-cloud, lidar, 3d)
2. Browse dataset file tree
3. Download files (включая LFS)
4. Import с SSE-прогрессом

## Проектируемые API Endpoints

```
GET  /api/huggingface/search?q={query}&limit=20
GET  /api/huggingface/datasets/{owner}/{name}/files?path={path}
POST /api/huggingface/import      # SSE stream ImportProgress
```

## SSE Progress Format

```json
{ "type": "file_started",   "filename": "scene.pcd", "size": 1048576 }
{ "type": "file_progress",  "filename": "scene.pcd", "bytes": 524288 }
{ "type": "file_completed", "filename": "scene.pcd" }
{ "type": "import_done",    "total": 3 }
{ "type": "error",          "message": "..." }
```

## Security (актуально при любой реализации)

- `HF_TOKEN` — только на бэкенде, никогда не попадает во frontend
- Валидация расширений файлов перед импортом
- Лимит файлов на импорт (настраиваемый, ориентир — 50)
