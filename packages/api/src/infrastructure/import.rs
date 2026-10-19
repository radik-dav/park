use std::path::{Path, PathBuf};

use serde_json::Value;

use crate::application::repository::{AnnotationRepository, RepositoryError};

/// Итог импорта файлового хранилища в SQLite.
#[derive(Debug, Default)]
pub struct ImportReport {
    pub imported: usize,
    /// (файл, причина пропуска).
    pub skipped: Vec<(PathBuf, String)>,
}

/// Импортирует `{dir}/annotations/*.json` в репозиторий.
/// Ключ сцены и метаданные берутся из самого документа (имя файла не декодируется).
/// Повторный запуск не создаёт дублей (upsert), но инкрементирует revision.
pub async fn import_storage_dir(
    repo: &dyn AnnotationRepository,
    dir: &Path,
) -> Result<ImportReport, RepositoryError> {
    let annotations_dir = dir.join("annotations");
    let mut entries = tokio::fs::read_dir(&annotations_dir).await?;

    let mut report = ImportReport::default();
    while let Some(entry) = entries.next_entry().await? {
        let path = entry.path();
        if path.extension().and_then(|ext| ext.to_str()) != Some("json") {
            continue;
        }

        match import_file(repo, &path).await {
            Ok(()) => report.imported += 1,
            Err(reason) => report.skipped.push((path, reason)),
        }
    }

    Ok(report)
}

async fn import_file(repo: &dyn AnnotationRepository, path: &Path) -> Result<(), String> {
    let bytes = tokio::fs::read(path)
        .await
        .map_err(|error| format!("не удалось прочитать файл: {error}"))?;
    let document: Value =
        serde_json::from_slice(&bytes).map_err(|error| format!("невалидный JSON: {error}"))?;

    repo.save(&document, None)
        .await
        .map(|_| ())
        .map_err(|error| error.to_string())
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used, clippy::expect_used)]

    use super::*;
    use crate::infrastructure::sqlite::SqliteAnnotationRepository;
    use serde_json::json;

    fn sample_document(relative_path: &str) -> Value {
        json!({
            "formatVersion": "1.0.0",
            "scene": {
                "id": relative_path,
                "name": relative_path,
                "sourcePointCloud": { "relativePath": relative_path, "format": "pcd" },
                "metadata": { "lengthUnit": "m", "upAxis": "z" }
            },
            "objects": []
        })
    }

    #[tokio::test]
    async fn imports_valid_files_and_reports_skipped() {
        let storage = tempfile::tempdir().expect("storage tempdir");
        let annotations = storage.path().join("annotations");
        tokio::fs::create_dir_all(&annotations)
            .await
            .expect("mkdir");

        let document = sample_document("scene-a.pcd");
        tokio::fs::write(annotations.join("scene-a.pcd.json"), document.to_string())
            .await
            .expect("write valid");
        tokio::fs::write(annotations.join("broken.json"), "{ не json")
            .await
            .expect("write broken");
        tokio::fs::write(annotations.join("ignored.txt"), "не json-файл")
            .await
            .expect("write non-json");

        let db = tempfile::tempdir().expect("db tempdir");
        let url = format!("sqlite:{}", db.path().join("imported.db").display());
        let repo = SqliteAnnotationRepository::connect(&url, crate::DEFAULT_REVISION_LIMIT)
            .await
            .expect("connect");

        let report = import_storage_dir(&repo, storage.path())
            .await
            .expect("import");

        assert_eq!(report.imported, 1, "один валидный файл импортирован");
        assert_eq!(report.skipped.len(), 1, "один битый файл пропущен");
        assert!(
            report.skipped[0].0.ends_with("broken.json"),
            "пропущен именно broken.json: {:?}",
            report.skipped
        );

        let loaded = repo.load("scene-a.pcd").await.expect("load");
        assert_eq!(loaded, document);
    }
}
