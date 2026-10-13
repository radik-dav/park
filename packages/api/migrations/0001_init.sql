-- Сцены: по одной на sourcePointCloud.relativePath (issue #42).
CREATE TABLE scenes (
    id         INTEGER PRIMARY KEY,
    scene_key  TEXT NOT NULL UNIQUE,
    file_name  TEXT NOT NULL,
    format     TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

-- Документ аннотаций: JSON схемы v1 как TEXT, счётчик ревизий (задел под #45).
CREATE TABLE annotation_documents (
    scene_id   INTEGER PRIMARY KEY REFERENCES scenes (id),
    document   TEXT NOT NULL,
    revision   INTEGER NOT NULL DEFAULT 1,
    updated_at TEXT NOT NULL
);
