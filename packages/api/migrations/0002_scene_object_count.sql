-- Число объектов аннотаций — чтобы список сцен не парсил JSON (issue #43).
ALTER TABLE annotation_documents ADD COLUMN object_count INTEGER NOT NULL DEFAULT 0;
