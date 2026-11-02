use std::sync::Arc;

use tokio::sync::mpsc;

use crate::application::repository::{AnnotationRepository, RepositoryError};
use crate::domain::huggingface::{
    HfDatasetSummary, HfTreeEntry, ImportEvent, is_importable_cloud_path,
};
use crate::domain::scene::SceneSummary;
use crate::infrastructure::cloud_store::{CloudStore, StreamWriteError};
use crate::infrastructure::huggingface::{HuggingFaceClient, HuggingFaceError};

/// Лимит размера облака по умолчанию — как MAX_POINT_CLOUD_FILE_SIZE_BYTES в @pca/shared.
/// Переопределяется env PCA_MAX_CLOUD_FILE_SIZE_BYTES (`.with_max_file_size`).
pub const MAX_CLOUD_FILE_SIZE_BYTES: u64 = 512 * 1024 * 1024;

/// Ошибки импорта с HuggingFace; маппятся в ApiError (api/errors.rs).
/// `Cancelled` — только внутри SSE-задачи (клиент закрыл соединение), в HTTP не маппится.
#[derive(Debug, thiserror::Error)]
pub enum ImportError {
    #[error("Небезопасный путь файла")]
    UnsafePath,
    #[error("Неподдерживаемый формат файла (поддерживаются: pcd, ply, las, laz)")]
    InvalidExtension,
    #[error("Датасет или файл HuggingFace не найден")]
    NotFound,
    #[error("Файл превышает допустимый лимит размера")]
    TooLarge,
    #[error("HuggingFace недоступен или вернул ошибку")]
    Upstream,
    #[error("Импорт отменён клиентом")]
    Cancelled,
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
    max_file_size_bytes: u64,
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
            max_file_size_bytes: MAX_CLOUD_FILE_SIZE_BYTES,
        }
    }

    /// Переопределение лимита размера импортируемого файла
    /// (env PCA_MAX_CLOUD_FILE_SIZE_BYTES, в тестах — малые лимиты).
    pub fn with_max_file_size(mut self, max_file_size_bytes: u64) -> Self {
        self.max_file_size_bytes = max_file_size_bytes;
        self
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

    /// Синхронный фасад `import_one` без событий (эндпоинт `POST .../download`).
    /// Идемпотентно: уже скачанная сцена возвращается без обращения к HF.
    pub async fn download(
        &self,
        owner: &str,
        dataset: &str,
        path: &str,
    ) -> Result<SceneSummary, ImportError> {
        self.import_one(owner, dataset, path, None, None).await
    }

    /// Импорт списка файлов одного датасета с SSE-событиями (ADR-013).
    /// Ревизия пиннится один раз на запрос. Ошибка файла → событие `error`,
    /// импорт остальных продолжается. Отмена (закрытый канал) прекращает импорт
    /// без `import_done`. Завершается `import_done { total: успешные }`.
    pub async fn import_many(
        &self,
        owner: &str,
        dataset: &str,
        paths: Vec<String>,
        events: mpsc::Sender<ImportEvent>,
    ) {
        let revision = match self.client.current_revision(owner, dataset).await {
            Ok(revision) => Some(revision),
            Err(error) => {
                let import_error: ImportError = error.into();
                let _ = events
                    .send(ImportEvent::Error {
                        filename: None,
                        message: import_error.to_string(),
                    })
                    .await;
                let _ = events.send(ImportEvent::ImportDone { total: 0 }).await;
                return;
            }
        };

        let mut total: u32 = 0;
        for path in &paths {
            match self
                .import_one(owner, dataset, path, revision.as_deref(), Some(&events))
                .await
            {
                Ok(_) => total += 1,
                Err(ImportError::Cancelled) => return,
                Err(error) => {
                    let _ = events
                        .send(ImportEvent::Error {
                            filename: Some(path.clone()),
                            message: error.to_string(),
                        })
                        .await;
                }
            }
        }
        let _ = events.send(ImportEvent::ImportDone { total }).await;
    }

    /// Ядро импорта одного файла. `revision` — пиннинг от `import_many`; `None` →
    /// ревизия резолвится здесь (фасад `download`). `events` — SSE-канал или None.
    async fn import_one(
        &self,
        owner: &str,
        dataset: &str,
        path: &str,
        revision: Option<&str>,
        events: Option<&mpsc::Sender<ImportEvent>>,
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
            // Кеш-хит: файл не качается, события — мгновенные started/completed.
            Self::send(
                events,
                ImportEvent::FileStarted {
                    filename: path.to_string(),
                    size: None,
                },
            )
            .await?;
            Self::send(
                events,
                ImportEvent::FileCompleted {
                    filename: path.to_string(),
                    scene_id: existing.id,
                },
            )
            .await?;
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
            .is_some_and(|size| size > self.max_file_size_bytes)
        {
            return Err(ImportError::TooLarge);
        }

        let revision = match revision {
            Some(revision) => revision.to_string(),
            None => self.client.current_revision(owner, dataset).await?,
        };

        Self::send(
            events,
            ImportEvent::FileStarted {
                filename: path.to_string(),
                size: entry.size,
            },
        )
        .await?;

        let stream = self
            .client
            .download_file_streaming(owner, dataset, &revision, path)
            .await?;

        // Прогресс + контроль лимита по факту + отмена по закрытому каналу.
        let max_file_size_bytes = self.max_file_size_bytes;
        let mut aborted_too_large = false;
        let mut on_chunk = |total: u64| {
            // Накопленное значение включает текущий чанк: сверяем с лимитом.
            if total > max_file_size_bytes {
                aborted_too_large = true;
                return false;
            }
            if let Some(events) = events {
                // try_send: отмена обнаруживается сразу; при полном буфере прогресс
                // просто пропускается — следующий чанк отправит свежее значение.
                if events
                    .try_send(ImportEvent::FileProgress {
                        filename: path.to_string(),
                        bytes: total,
                    })
                    .is_err()
                {
                    return false;
                }
            }
            true
        };

        let total = self
            .cloud_store
            .write_streaming(&relative, stream, &mut on_chunk)
            .await
            .map_err(|error| match error {
                StreamWriteError::Source(source) => ImportError::from(source),
                StreamWriteError::Io(io) => ImportError::Repository(RepositoryError::Io(io)),
                StreamWriteError::Aborted => {
                    if aborted_too_large {
                        ImportError::TooLarge
                    } else {
                        ImportError::Cancelled
                    }
                }
            })?;
        debug_assert!(total <= max_file_size_bytes);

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

        Self::send(
            events,
            ImportEvent::FileCompleted {
                filename: path.to_string(),
                scene_id: summary.id,
            },
        )
        .await?;

        Ok(summary)
    }

    /// Отправка события в SSE-канал; закрытый канал = отмена импорта клиентом.
    async fn send(
        events: Option<&mpsc::Sender<ImportEvent>>,
        event: ImportEvent,
    ) -> Result<(), ImportError> {
        if let Some(events) = events {
            events
                .send(event)
                .await
                .map_err(|_| ImportError::Cancelled)?;
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used, clippy::expect_used)]

    use super::*;
    use crate::application::repository::async_trait;
    use crate::infrastructure::sqlite::SqliteAnnotationRepository;
    use bytes::Bytes;
    use futures_util::stream::{self, BoxStream};
    use std::sync::atomic::{AtomicUsize, Ordering};

    struct MockClient {
        downloads: AtomicUsize,
        tree_size: Option<u64>,
        /// Сценарий чанков: байты и/или ошибка в середине стрима.
        chunks: Vec<Result<Bytes, HuggingFaceError>>,
        /// Пути, существующие в дереве (остальные → NotFound из import_one).
        known_paths: Vec<String>,
    }

    impl MockClient {
        fn new(tree_size: Option<u64>) -> Self {
            Self {
                downloads: AtomicUsize::new(0),
                tree_size,
                chunks: vec![Ok(Bytes::from_static(b"points"))],
                known_paths: vec!["data/scene.pcd".to_string()],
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
            Ok(self
                .known_paths
                .iter()
                .map(|path| HfTreeEntry {
                    path: path.clone(),
                    entry_type: "file".to_string(),
                    size: self.tree_size,
                    importable: true,
                })
                .collect())
        }

        async fn current_revision(
            &self,
            _owner: &str,
            _dataset: &str,
        ) -> Result<String, HuggingFaceError> {
            Ok("sha1".to_string())
        }

        async fn download_file_streaming(
            &self,
            _owner: &str,
            _dataset: &str,
            _revision: &str,
            _path: &str,
        ) -> Result<BoxStream<'static, Result<Bytes, HuggingFaceError>>, HuggingFaceError> {
            self.downloads.fetch_add(1, Ordering::SeqCst);
            Ok(Box::pin(stream::iter(self.chunks.clone())))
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

    async fn collect_events(mut rx: mpsc::Receiver<ImportEvent>) -> Vec<ImportEvent> {
        let mut events = Vec::new();
        while let Some(event) = rx.recv().await {
            events.push(event);
        }
        events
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
    async fn rejects_oversized_file_by_actual_bytes() {
        let dir = tempfile::tempdir().expect("tempdir");
        let mut client = MockClient::new(Some(3));
        // Лимит сервиса намеренно малый: дерево объявляет 3 байта (проходит
        // предпроверку), стрим отдаёт 3 + 3 байта — счётчик реальных байтов
        // обязан оборвать импорт на втором чанке (3 ≤ 5 < 6).
        client.chunks = vec![
            Ok(Bytes::from_static(b"123")),
            Ok(Bytes::from_static(b"456")),
        ];
        let service = test_service(&dir, Arc::new(client))
            .await
            .with_max_file_size(5);

        let error = service
            .download("acme", "scans", "data/scene.pcd")
            .await
            .expect_err("too large by fact");

        assert!(matches!(error, ImportError::TooLarge));
        assert!(
            !dir.path().join("clouds/acme/scans/data/scene.pcd").exists(),
            "файл не должен остаться"
        );
        assert!(
            !dir.path()
                .join("clouds/acme/scans/data/scene.pcd.part")
                .exists(),
            ".part не должен остаться"
        );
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

    #[tokio::test]
    async fn import_many_streams_events_in_spec_order() {
        let dir = tempfile::tempdir().expect("tempdir");
        let mut client = MockClient::new(Some(6));
        client.chunks = vec![
            Ok(Bytes::from_static(b"poi")),
            Ok(Bytes::from_static(b"nts")),
        ];
        let service = test_service(&dir, Arc::new(client)).await;
        let (tx, rx) = mpsc::channel(64);

        service
            .import_many("acme", "scans", vec!["data/scene.pcd".to_string()], tx)
            .await;
        let events = collect_events(rx).await;

        assert_eq!(
            events,
            vec![
                ImportEvent::FileStarted {
                    filename: "data/scene.pcd".to_string(),
                    size: Some(6),
                },
                ImportEvent::FileProgress {
                    filename: "data/scene.pcd".to_string(),
                    bytes: 3,
                },
                ImportEvent::FileProgress {
                    filename: "data/scene.pcd".to_string(),
                    bytes: 6,
                },
                ImportEvent::FileCompleted {
                    filename: "data/scene.pcd".to_string(),
                    scene_id: events[3].clone().scene_id(),
                },
                ImportEvent::ImportDone { total: 1 },
            ]
        );
    }

    #[tokio::test]
    async fn import_many_file_error_does_not_stop_others() {
        let dir = tempfile::tempdir().expect("tempdir");
        let mut client = MockClient::new(Some(6));
        client.known_paths = vec!["data/scene.pcd".to_string()];
        let service = test_service(&dir, Arc::new(client)).await;
        let (tx, rx) = mpsc::channel(64);

        service
            .import_many(
                "acme",
                "scans",
                vec!["data/missing.pcd".to_string(), "data/scene.pcd".to_string()],
                tx,
            )
            .await;
        let events = collect_events(rx).await;

        assert!(matches!(
            &events[0],
            ImportEvent::Error { filename, message }
                if filename.as_deref() == Some("data/missing.pcd")
                    && *message == ImportError::NotFound.to_string()
        ));
        assert!(
            events.iter().any(
                |event| matches!(event, ImportEvent::FileCompleted { filename, .. }
                    if filename == "data/scene.pcd")
            ),
            "второй файл импортирован: {events:?}"
        );
        assert_eq!(events.last(), Some(&ImportEvent::ImportDone { total: 1 }));
    }

    #[tokio::test]
    async fn import_many_cached_file_emits_started_and_completed_without_network() {
        let dir = tempfile::tempdir().expect("tempdir");
        let client = Arc::new(MockClient::new(Some(100)));
        let downloads = Arc::clone(&client);
        let service = test_service(&dir, client).await;
        service
            .download("acme", "scans", "data/scene.pcd")
            .await
            .expect("warm cache");
        let (tx, rx) = mpsc::channel(64);

        service
            .import_many("acme", "scans", vec!["data/scene.pcd".to_string()], tx)
            .await;
        let events = collect_events(rx).await;

        assert!(matches!(events[0], ImportEvent::FileStarted { .. }));
        assert!(matches!(events[1], ImportEvent::FileCompleted { .. }));
        assert_eq!(events[2], ImportEvent::ImportDone { total: 1 });
        assert_eq!(
            downloads.downloads.load(Ordering::SeqCst),
            1,
            "кеш-хит не качает файл"
        );
    }

    #[tokio::test]
    async fn import_many_cancel_stops_without_import_done_and_cleans_up() {
        let dir = tempfile::tempdir().expect("tempdir");
        let client = Arc::new(MockClient::new(Some(6)));
        let service = test_service(&dir, client).await;
        let (tx, rx) = mpsc::channel(64);
        // Клиент закрыл соединение: receiver дропнут до старта.
        drop(rx);

        service
            .import_many("acme", "scans", vec!["data/scene.pcd".to_string()], tx)
            .await;

        assert!(
            !dir.path().join("clouds/acme/scans/data/scene.pcd").exists(),
            "отмена не оставляет файл"
        );
        assert!(
            service
                .repo
                .find_scene_by_key("huggingface/acme/scans/data/scene.pcd")
                .await
                .expect("repo")
                .is_none(),
            "отмена не регистрирует сцену"
        );
    }

    // Хелпер для вытаскивания scene_id из события в тестах.
    impl ImportEvent {
        fn scene_id(self) -> i64 {
            match self {
                ImportEvent::FileCompleted { scene_id, .. } => scene_id,
                other => panic!("ожидался FileCompleted, получено {other:?}"),
            }
        }
    }
}
