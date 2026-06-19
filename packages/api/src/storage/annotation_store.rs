use std::path::PathBuf;

use percent_encoding::{NON_ALPHANUMERIC, utf8_percent_encode};
use serde_json::Value;
use tokio::fs;

#[derive(Clone, Debug)]
pub struct AnnotationStore {
    root: PathBuf,
}

impl AnnotationStore {
    pub fn new(storage_root: PathBuf) -> Self {
        Self {
            root: storage_root.join("annotations"),
        }
    }

    pub async fn save(&self, document: &Value) -> Result<Value, AnnotationStoreError> {
        let scene_id = extract_scene_id(document)?;
        fs::create_dir_all(&self.root)
            .await
            .map_err(AnnotationStoreError::Io)?;

        let path = self.path_for_scene(&scene_id);
        let bytes = serde_json::to_vec_pretty(document).map_err(AnnotationStoreError::Serialize)?;

        fs::write(path, bytes)
            .await
            .map_err(AnnotationStoreError::Io)?;

        Ok(document.clone())
    }

    pub async fn load(&self, scene_id: &str) -> Result<Value, AnnotationStoreError> {
        let path = self.path_for_scene(scene_id);
        let bytes = fs::read(path).await.map_err(AnnotationStoreError::Io)?;

        serde_json::from_slice(&bytes).map_err(AnnotationStoreError::Deserialize)
    }

    fn path_for_scene(&self, scene_id: &str) -> PathBuf {
        let safe = utf8_percent_encode(scene_id, NON_ALPHANUMERIC).to_string();
        self.root.join(format!("{safe}.json"))
    }
}

#[derive(Debug, thiserror::Error)]
pub enum AnnotationStoreError {
    #[error("Отсутствует scene.sourcePointCloud.relativePath")]
    MissingSceneId,
    #[error("Не удалось сериализовать JSON аннотаций: {0}")]
    Serialize(serde_json::Error),
    #[error("Не удалось прочитать JSON аннотаций: {0}")]
    Deserialize(serde_json::Error),
    #[error("Ошибка файловой системы: {0}")]
    Io(std::io::Error),
}

fn extract_scene_id(document: &Value) -> Result<String, AnnotationStoreError> {
    document
        .get("scene")
        .and_then(|scene| scene.get("sourcePointCloud"))
        .and_then(|source| source.get("relativePath"))
        .and_then(Value::as_str)
        .filter(|value| !value.trim().is_empty())
        .map(ToOwned::to_owned)
        .ok_or(AnnotationStoreError::MissingSceneId)
}
