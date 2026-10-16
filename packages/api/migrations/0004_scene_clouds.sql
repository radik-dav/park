-- Источник облака и путь к кешированному файлу (issue #50).
ALTER TABLE scenes ADD COLUMN source TEXT NOT NULL DEFAULT 'local-file';
ALTER TABLE scenes ADD COLUMN cloud_path TEXT;
ALTER TABLE scenes ADD COLUMN hf_revision TEXT;
