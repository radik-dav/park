-- Review workflow (issue #59): статус разметки сцены + история смен статусов.
ALTER TABLE scenes
    ADD COLUMN status TEXT NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'in_review', 'approved'));

-- События смены статуса. actor_id NULL — системные переходы CLI-импорта
-- (import-storage) и события, где пользователь уже удалён, не блокируются.
CREATE TABLE scene_review_events (
    id          INTEGER PRIMARY KEY,
    scene_id    INTEGER NOT NULL REFERENCES scenes (id) ON DELETE CASCADE,
    from_status TEXT,
    to_status   TEXT NOT NULL,
    actor_id    INTEGER REFERENCES users (id),
    comment     TEXT,
    auto        INTEGER NOT NULL DEFAULT 0,
    created_at  TEXT NOT NULL
);

CREATE INDEX idx_scene_review_events_scene ON scene_review_events (scene_id, id DESC);
