-- Справочник классов аннотаций с цветами (issue #53).
-- id — стабильный slug, на него ссылаются документы аннотаций (object.class = {id}).
CREATE TABLE class_definitions (
    id TEXT PRIMARY KEY,
    label TEXT NOT NULL UNIQUE,
    color TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Дефолтный набор «из коробки» (KITTI-подобный). INSERT OR IGNORE: идемпотентно,
-- удалённые пользователем классы миграция не восстанавливает (применяется один раз).
INSERT OR IGNORE INTO class_definitions (id, label, color) VALUES
    ('car', 'Автомобиль', '#3b82f6'),
    ('pedestrian', 'Пешеход', '#ef4444'),
    ('cyclist', 'Велосипедист', '#f59e0b'),
    ('truck', 'Грузовик', '#8b5cf6'),
    ('van', 'Фургон', '#10b981'),
    ('misc', 'Прочее', '#6b7280');
