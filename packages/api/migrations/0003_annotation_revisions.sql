-- История ревизий аннотаций: полная копия документа на каждое сохранение (issue #45).
CREATE TABLE annotation_revisions (
    scene_id     INTEGER NOT NULL REFERENCES scenes (id),
    revision     INTEGER NOT NULL,
    document     TEXT NOT NULL,
    object_count INTEGER NOT NULL,
    created_at   TEXT NOT NULL,
    PRIMARY KEY (scene_id, revision)
);
