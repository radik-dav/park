// Интеграционный тест импорта: unwrap/expect допустимы.
#![allow(clippy::unwrap_used, clippy::expect_used)]

use pca_api::application::repository::AnnotationRepository;
use pca_api::infrastructure::{import::import_storage_dir, sqlite::SqliteAnnotationRepository};
use serde_json::{Value, json};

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
async fn import_is_repeatable_without_duplicates() {
    let storage = tempfile::tempdir().expect("storage tempdir");
    let annotations = storage.path().join("annotations");
    std::fs::create_dir_all(&annotations).expect("mkdir");
    let document = sample_document("scenes/scene-a.pcd");
    std::fs::write(
        annotations.join("scenes%2Fscene-a.pcd.json"),
        document.to_string(),
    )
    .expect("write fixture");

    let db = tempfile::tempdir().expect("db tempdir");
    let url = format!("sqlite:{}", db.path().join("pca.db").display());
    let repo = SqliteAnnotationRepository::connect(&url, pca_api::DEFAULT_REVISION_LIMIT)
        .await
        .expect("connect");

    let first = import_storage_dir(&repo, storage.path())
        .await
        .expect("import 1");
    let second = import_storage_dir(&repo, storage.path())
        .await
        .expect("import 2");

    assert_eq!(first.imported, 1);
    assert_eq!(second.imported, 1, "повторный импорт — upsert, не ошибка");
    assert!(second.skipped.is_empty());

    let loaded = repo.load("scenes/scene-a.pcd").await.expect("load");
    assert_eq!(
        loaded, document,
        "scene_key взят из документа, не из имени файла"
    );
}
