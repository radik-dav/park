use serde_json::Value;

use crate::domain::review::SceneStatus;

/// Модальность сцены в реестре и JSON API (`point_cloud` / `image`).
#[derive(Clone, Copy, Debug, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "snake_case")]
pub enum SceneKind {
    PointCloud,
    Image,
}

/// Метаданные сцены, извлечённые из JSON-документа аннотаций (схема v1/v2).
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct SceneMeta {
    /// Ключ сцены: `scene.sourcePointCloud.relativePath` или `scene.sourceImage.relativePath`.
    pub scene_key: String,
    /// Имя файла — последний сегмент пути (`scenes/demo.pcd` → `demo.pcd`).
    pub file_name: String,
    /// Явный `format` источника, иначе расширение файла (lower-case).
    pub format: String,
    pub kind: SceneKind,
}

/// Строка реестра сцен для `GET /api/scenes`.
/// `source` — шов под server-side источники (сейчас всегда `local-file`).
#[derive(Clone, Debug, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SceneSummary {
    pub id: i64,
    pub scene_key: String,
    pub file_name: String,
    pub format: String,
    pub kind: SceneKind,
    pub source: String,
    pub object_count: i64,
    pub updated_at: String,
    /// Статус разметки (issue #59).
    pub status: SceneStatus,
}

/// Источник облака сцены; сейчас единственный — локальный файл пользователя.
pub const SCENE_SOURCE_LOCAL_FILE: &str = "local-file";

/// Источник облака: скачанный с HuggingFace файл (кеш на backend).
pub const SCENE_SOURCE_HUGGINGFACE: &str = "huggingface";

/// Метаданные ревизии для `GET /api/annotations/{scene_id}/revisions`.
#[derive(Clone, Debug, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RevisionSummary {
    pub revision: i64,
    pub object_count: i64,
    pub updated_at: String,
}

/// Извлекает метаданные сцены из документа; `None`, если нет/пустой `relativePath`.
pub fn extract_scene_meta(document: &Value) -> Option<SceneMeta> {
    let scene = document.get("scene")?;
    let (source, kind) = if let Some(source) = scene.get("sourcePointCloud") {
        (source, SceneKind::PointCloud)
    } else {
        (scene.get("sourceImage")?, SceneKind::Image)
    };
    let scene_key = source.get("relativePath")?.as_str()?.trim();
    if scene_key.is_empty() {
        return None;
    }

    let file_name = scene_key
        .rsplit(['/', '\\'])
        .next()
        .unwrap_or(scene_key)
        .to_string();

    let format = source
        .get("format")
        .and_then(Value::as_str)
        .map(str::to_lowercase)
        .or_else(|| {
            file_name
                .rsplit_once('.')
                .map(|(_, extension)| extension.to_lowercase())
        })
        .unwrap_or_else(|| "unknown".to_string());

    Some(SceneMeta {
        scene_key: scene_key.to_string(),
        file_name,
        format,
        kind,
    })
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used, clippy::expect_used)]

    use super::*;
    use serde_json::json;

    #[test]
    fn extracts_meta_from_point_cloud_document() {
        let document = json!({
            "scene": {
                "sourcePointCloud": { "relativePath": "scenes/demo.PCD", "format": "pcd" }
            }
        });

        let meta = extract_scene_meta(&document).expect("meta");

        assert_eq!(meta.scene_key, "scenes/demo.PCD");
        assert_eq!(meta.file_name, "demo.PCD");
        assert_eq!(meta.format, "pcd");
        assert_eq!(meta.kind, SceneKind::PointCloud);
    }

    #[test]
    fn extracts_meta_from_image_document() {
        let document = json!({
            "scene": {
                "sourceImage": { "relativePath": "images/street.JPG", "width": 1920, "height": 1080 }
            }
        });

        let meta = extract_scene_meta(&document).expect("meta");

        assert_eq!(meta.scene_key, "images/street.JPG");
        assert_eq!(meta.file_name, "street.JPG");
        assert_eq!(meta.format, "jpg");
        assert_eq!(meta.kind, SceneKind::Image);
    }

    #[test]
    fn falls_back_to_extension_for_format() {
        let document = json!({
            "scene": { "sourcePointCloud": { "relativePath": "data/scan.laz" } }
        });

        let meta = extract_scene_meta(&document).expect("meta");

        assert_eq!(meta.format, "laz");
    }

    #[test]
    fn handles_windows_separators() {
        let document = json!({
            "scene": { "sourcePointCloud": { "relativePath": "C:\\data\\scan.ply" } }
        });

        let meta = extract_scene_meta(&document).expect("meta");

        assert_eq!(meta.file_name, "scan.ply");
    }

    #[test]
    fn returns_none_without_relative_path() {
        let document = json!({ "scene": { "sourcePointCloud": { "format": "pcd" } } });
        assert!(extract_scene_meta(&document).is_none());

        let empty = json!({ "scene": { "sourceImage": { "relativePath": "  " } } });
        assert!(extract_scene_meta(&empty).is_none());
    }
}
