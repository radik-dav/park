use std::sync::Arc;

use crate::application::repository::{AnnotationRepository, RepositoryError};
use crate::domain::huggingface::{HfDatasetSummary, HfTreeEntry, is_importable_cloud_path};
use crate::domain::scene::SceneSummary;
use crate::infrastructure::cloud_store::CloudStore;
use crate::infrastructure::huggingface::{HuggingFaceClient, HuggingFaceError};

/// Лимит размера облака — как MAX_POINT_CLOUD_FILE_SIZE_BYTES в @pca/shared.
pub const MAX_CLOUD_FILE_SIZE_BYTES: u64 = 512 * 1024 * 1024;

/// Ошибки импорта с HuggingFace; маппятся в ApiError (api/errors.rs).
#[derive(Debug, thiserror::Error)]
pub enum ImportError {
    #[error("Небезопасный путь файла")]
    UnsafePath,
    #[error("Неподдерживаемый формат файла (поддерживаются: pcd, ply, las, laz)")]
    InvalidExtension,
    #[error("Датасет или файл HuggingFace не найден")]
    NotFound,
    #[error("Файл превышает лимит 512 МБ")]
    TooLarge,
    #[error("HuggingFace недоступен или вернул ошибку")]
    Upstream,
    #[error(transparent)]
    Repository(#[from] RepositoryError),
}

impl From<HuggingFaceError> for ImportError {
    fn from(value: HuggingFaceError) -> Self {
        match value {
            HuggingFaceError::NotFound => Self::NotFound,
            HuggingFaceError::Upstream => Self::Upstream,
        }
    }
}

/// Оркестрация импорта: валидация → пиннинг ревизии → скачивание → кеш → реестр.
pub struct HuggingFaceService {
    client: Arc<dyn HuggingFaceClient>,
    repo: Arc<dyn AnnotationRepository>,
    cloud_store: CloudStore,
}

impl HuggingFaceService {
    pub fn new(
        client: Arc<dyn HuggingFaceClient>,
        repo: Arc<dyn AnnotationRepository>,
        cloud_store: CloudStore,
    ) -> Self {
        Self {
            client,
            repo,
            cloud_store,
        }
    }

    pub async fn search(
        &self,
        query: &str,
        limit: u32,
    ) -> Result<Vec<HfDatasetSummary>, HuggingFaceError> {
        self.client.search_datasets(query, limit).await
    }

    pub async fn tree(
        &self,
        owner: &str,
        dataset: &str,
        path: &str,
    ) -> Result<Vec<HfTreeEntry>, HuggingFaceError> {
        self.client.list_files(owner, dataset, path).await
    }

    /// Скачивает файл и регистрирует сцену. Идемпотентно: уже скачанная сцена
    /// возвращается без обращения к HF.
    pub async fn download(
        &self,
        owner: &str,
        dataset: &str,
        path: &str,
    ) -> Result<SceneSummary, ImportError> {
        let relative =
            CloudStore::huggingface_path(owner, dataset, path).ok_or(ImportError::UnsafePath)?;
        if !is_importable_cloud_path(path) {
            return Err(ImportError::InvalidExtension);
        }

        let scene_key = format!("huggingface/{owner}/{dataset}/{path}");
        if let Some(existing) = self.repo.find_scene_by_key(&scene_key).await?
            && self.cloud_store.exists(&relative).await
        {
            return Ok(existing);
        }

        // Размер — из дерева файлов родительского каталога (lfs.size учтён клиентом).
        let parent = path
            .rsplit_once('/')
            .map(|(parent, _)| parent)
            .unwrap_or("");
        let entries = self.client.list_files(owner, dataset, parent).await?;
        let entry = entries
            .iter()
            .find(|entry| entry.path == path)
            .ok_or(ImportError::NotFound)?;
        if entry
            .size
            .is_some_and(|size| size > MAX_CLOUD_FILE_SIZE_BYTES)
        {
            return Err(ImportError::TooLarge);
        }

        let revision = self.client.current_revision(owner, dataset).await?;
        let bytes = self
            .client
            .download_file(owner, dataset, &revision, path)
            .await?;
        if bytes.len() as u64 > MAX_CLOUD_FILE_SIZE_BYTES {
            return Err(ImportError::TooLarge);
        }

        self.cloud_store.write(&relative, &bytes).await?;

        let file_name = path.rsplit('/').next().unwrap_or(path);
        let format = path
            .rsplit_once('.')
            .map(|(_, extension)| extension.to_lowercase())
            .unwrap_or_else(|| "unknown".to_string());

        let summary = self
            .repo
            .save_scene_cloud(
                &scene_key,
                file_name,
                &format,
                &relative.to_string_lossy(),
                &revision,
            )
            .await?;

        Ok(summary)
    }
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used, clippy::expect_used)]

    use super::*;
    use crate::application::repository::async_trait;
    use crate::infrastructure::sqlite::SqliteAnnotationRepository;
    use bytes::Bytes;
    use std::sync::atomic::{AtomicUsize, Ordering};

    struct MockClient {
        downloads: AtomicUsize,
        tree_size: Option<u64>,
    }

    impl MockClient {
        fn new(tree_size: Option<u64>) -> Self {
            Self {
                downloads: AtomicUsize::new(0),
                tree_size,
            }
        }
    }

    #[async_trait]
    impl HuggingFaceClient for MockClient {
        async fn search_datasets(
            &self,
            _query: &str,
            _limit: u32,
        ) -> Result<Vec<HfDatasetSummary>, HuggingFaceError> {
            Ok(vec![])
        }

        async fn list_files(
            &self,
            _owner: &str,
            _dataset: &str,
            _path: &str,
        ) -> Result<Vec<HfTreeEntry>, HuggingFaceError> {
            Ok(vec![HfTreeEntry {
                path: "data/scene.pcd".to_string(),
                entry_type: "file".to_string(),
                size: self.tree_size,
                importable: true,
            }])
        }

        async fn current_revision(
            &self,
            _owner: &str,
            _dataset: &str,
        ) -> Result<String, HuggingFaceError> {
            Ok("sha1".to_string())
        }

        async fn download_file(
            &self,
            _owner: &str,
            _dataset: &str,
            _revision: &str,
            _path: &str,
        ) -> Result<Bytes, HuggingFaceError> {
            self.downloads.fetch_add(1, Ordering::SeqCst);
            Ok(Bytes::from_static(b"points"))
        }
    }

    async fn test_service(dir: &tempfile::TempDir, client: Arc<MockClient>) -> HuggingFaceService {
        let url = format!("sqlite:{}", dir.path().join("test.db").display());
        let repo = SqliteAnnotationRepository::connect(&url, 50)
            .await
            .expect("connect");
        HuggingFaceService::new(
            client,
            Arc::new(repo),
            CloudStore::new(dir.path().join("clouds")),
        )
    }

    #[tokio::test]
    async fn downloads_registers_scene_and_caches_file() {
        let dir = tempfile::tempdir().expect("tempdir");
        let client = Arc::new(MockClient::new(Some(100)));
        let service = test_service(&dir, client).await;

        let summary = service
            .download("acme", "scans", "data/scene.pcd")
            .await
            .expect("download");

        assert_eq!(summary.source, "huggingface");
        assert_eq!(summary.scene_key, "huggingface/acme/scans/data/scene.pcd");
        assert_eq!(summary.file_name, "scene.pcd");
        assert_eq!(summary.format, "pcd");
        let cached = dir.path().join("clouds/acme/scans/data/scene.pcd");
        assert_eq!(tokio::fs::read(&cached).await.expect("cached"), b"points");
    }

    #[tokio::test]
    async fn repeated_download_is_idempotent() {
        let dir = tempfile::tempdir().expect("tempdir");
        let client = Arc::new(MockClient::new(Some(100)));
        let downloads = Arc::clone(&client);
        let service = test_service(&dir, client).await;

        service
            .download("acme", "scans", "data/scene.pcd")
            .await
            .expect("first");
        let second = service
            .download("acme", "scans", "data/scene.pcd")
            .await
            .expect("second");

        assert_eq!(
            downloads.downloads.load(Ordering::SeqCst),
            1,
            "повторный импорт не качает файл"
        );
        assert_eq!(second.scene_key, "huggingface/acme/scans/data/scene.pcd");
    }

    #[tokio::test]
    async fn rejects_invalid_extension_and_unsafe_path_without_network() {
        let dir = tempfile::tempdir().expect("tempdir");
        let client = Arc::new(MockClient::new(Some(100)));
        let service = test_service(&dir, client).await;

        let error = service
            .download("acme", "scans", "README.md")
            .await
            .expect_err("extension");
        assert!(matches!(error, ImportError::InvalidExtension));

        let error = service
            .download("acme", "scans", "../escape.pcd")
            .await
            .expect_err("unsafe");
        assert!(matches!(error, ImportError::UnsafePath));
    }

    #[tokio::test]
    async fn rejects_oversized_file_before_download() {
        let dir = tempfile::tempdir().expect("tempdir");
        let client = Arc::new(MockClient::new(Some(MAX_CLOUD_FILE_SIZE_BYTES + 1)));
        let service = test_service(&dir, client).await;

        let error = service
            .download("acme", "scans", "data/scene.pcd")
            .await
            .expect_err("too large");

        assert!(matches!(error, ImportError::TooLarge));
    }

    #[tokio::test]
    async fn missing_file_maps_to_not_found() {
        let dir = tempfile::tempdir().expect("tempdir");
        let client = Arc::new(MockClient::new(Some(100)));
        let service = test_service(&dir, client).await;

        let error = service
            .download("acme", "scans", "data/other.pcd")
            .await
            .expect_err("not found");

        assert!(matches!(error, ImportError::NotFound));
    }
}
