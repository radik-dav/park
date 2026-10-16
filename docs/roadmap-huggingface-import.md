# Hugging Face Import — ROADMAP

**Статус: реализовано.** Backend (#50) — search/tree/download, кеш облаков,
`GET /api/scenes/{id}/cloud` (ADR-012); SSE-прогресс (#51) — `POST /api/huggingface/import`
с событиями формата ниже + дополнения `file_completed.sceneId`, `error.filename`,
отмена — разрыв соединения (ADR-013); UI (#52) — `features/import-from-huggingface/`,
диалог поиск → дерево → прогресс, открытие HF-сцены через `/cloud` (ADR-014).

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
