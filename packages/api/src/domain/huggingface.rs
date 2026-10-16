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
}
