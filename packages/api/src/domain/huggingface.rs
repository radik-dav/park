/// Расширения облаков, которые умеет парсить WASM (синхронизировано с packages/wasm).
pub const ALLOWED_CLOUD_EXTENSIONS: [&str; 4] = ["pcd", "ply", "las", "laz"];

/// Датасет HF для `GET /api/huggingface/search`.
#[derive(Clone, Debug, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HfDatasetSummary {
    pub id: String,
    pub author: Option<String>,
    pub downloads: u64,
    pub tags: Vec<String>,
    pub last_modified: Option<String>,
}

/// Запись дерева файлов для `GET /api/huggingface/datasets/{owner}/{name}/tree`.
#[derive(Clone, Debug, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HfTreeEntry {
    pub path: String,
    #[serde(rename = "type")]
    pub entry_type: String,
    pub size: Option<u64>,
    pub importable: bool,
}

/// Импортируемый файл — допустимое расширение (регистр не важен).
pub fn is_importable_cloud_path(path: &str) -> bool {
    path.rsplit_once('.')
        .map(|(_, extension)| ALLOWED_CLOUD_EXTENSIONS.contains(&extension.to_lowercase().as_str()))
        .unwrap_or(false)
}

/// Событие SSE-стрима `POST /api/huggingface/import` (спека:
/// `docs/roadmap-huggingface-import.md`; `sceneId` и `filename` в `error` —
/// осознанные дополнения, см. ADR-013).
#[derive(Clone, Debug, PartialEq, Eq, serde::Serialize)]
#[serde(
    tag = "type",
    rename_all = "snake_case",
    rename_all_fields = "camelCase"
)]
pub enum ImportEvent {
    FileStarted {
        filename: String,
        size: Option<u64>,
    },
    FileProgress {
        filename: String,
        bytes: u64,
    },
    FileCompleted {
        filename: String,
        scene_id: i64,
    },
    ImportDone {
        total: u32,
    },
    Error {
        filename: Option<String>,
        message: String,
    },
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used, clippy::expect_used)]

    use super::*;

    #[test]
    fn accepts_supported_extensions_case_insensitively() {
        assert!(is_importable_cloud_path("data/scene.pcd"));
        assert!(is_importable_cloud_path("scan.PLY"));
        assert!(is_importable_cloud_path("scan.las"));
        assert!(is_importable_cloud_path("scan.LAZ"));
    }

    #[test]
    fn rejects_other_files() {
        assert!(!is_importable_cloud_path("README.md"));
        assert!(!is_importable_cloud_path("data/no-extension"));
        assert!(!is_importable_cloud_path(".gitattributes"));
    }

    #[test]
    fn import_event_serializes_to_spec_format() {
        let cases = [
            (
                ImportEvent::FileStarted {
                    filename: "scene.pcd".to_string(),
                    size: Some(1048576),
                },
                r#"{"type":"file_started","filename":"scene.pcd","size":1048576}"#,
            ),
            (
                ImportEvent::FileProgress {
                    filename: "scene.pcd".to_string(),
                    bytes: 524288,
                },
                r#"{"type":"file_progress","filename":"scene.pcd","bytes":524288}"#,
            ),
            (
                ImportEvent::FileCompleted {
                    filename: "scene.pcd".to_string(),
                    scene_id: 42,
                },
                r#"{"type":"file_completed","filename":"scene.pcd","sceneId":42}"#,
            ),
            (
                ImportEvent::ImportDone { total: 3 },
                r#"{"type":"import_done","total":3}"#,
            ),
            (
                ImportEvent::Error {
                    filename: Some("bad.txt".to_string()),
                    message: "boom".to_string(),
                },
                r#"{"type":"error","filename":"bad.txt","message":"boom"}"#,
            ),
        ];
        for (event, expected) in cases {
            assert_eq!(serde_json::to_string(&event).expect("json"), expected);
        }
    }
}
