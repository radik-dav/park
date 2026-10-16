use std::path::{Component, Path, PathBuf};

use crate::application::repository::RepositoryError;

/// Ошибка потоковой записи (`CloudStore::write_streaming`): источник стрима,
/// диск или прерывание колбэком (`on_chunk` вернул false — лимит/отмена).
#[derive(Debug, thiserror::Error)]
pub enum StreamWriteError<E> {
    #[error(transparent)]
    Source(E),
    #[error(transparent)]
    Io(#[from] std::io::Error),
    #[error("Запись прервана")]
    Aborted,
}

/// Файловый кеш скачанных облаков точек (шов под LOD-тайлы: раскладка
/// зеркалит источник, каталоги не изменятся).
#[derive(Clone, Debug)]
pub struct CloudStore {
    root: PathBuf,
}

impl CloudStore {
    pub fn new(root: PathBuf) -> Self {
        Self { root }
    }

    pub fn root(&self) -> &Path {
        &self.root
    }

    /// Относительный путь облака HF внутри кеша: `{owner}/{dataset}/{path}`.
    /// None — небезопасные сегменты (пустые, `..`, разделители в owner/dataset,
    /// абсолютный path).
    pub fn huggingface_path(owner: &str, dataset: &str, path: &str) -> Option<PathBuf> {
        let mut relative = PathBuf::new();
        for segment in [owner, dataset] {
            if segment.is_empty()
                || segment == "."
                || segment == ".."
                || segment.contains(['/', '\\'])
            {
                return None;
            }
            relative.push(segment);
        }

        let file_path = Path::new(path);
        if file_path.is_absolute() {
            return None;
        }
        for component in file_path.components() {
            match component {
                Component::Normal(part) => relative.push(part),
                _ => return None,
            }
        }

        Some(relative)
    }

    pub fn absolute(&self, relative: &Path) -> PathBuf {
        self.root.join(relative)
    }

    pub async fn write(&self, relative: &Path, bytes: &[u8]) -> Result<(), RepositoryError> {
        let absolute = self.absolute(relative);
        if let Some(parent) = absolute.parent() {
            tokio::fs::create_dir_all(parent).await?;
        }
        tokio::fs::write(absolute, bytes).await?;
        Ok(())
    }

    /// Потоковая запись: чанки → `{path}.part` → атомарный rename в финальный путь.
    /// `on_chunk` получает накопленное число байт после каждого чанка (прогресс SSE);
    /// возврат `false` прерывает запись (`StreamWriteError::Aborted` — лимит/отмена
    /// различаются вызывающей стороной по своему состоянию).
    /// При любой ошибке стрима/диска `.part` удаляется, финальный файл не трогается.
    pub async fn write_streaming<S, E>(
        &self,
        relative: &Path,
        mut stream: S,
        mut on_chunk: impl FnMut(u64) -> bool,
    ) -> Result<u64, StreamWriteError<E>>
    where
        S: futures_util::Stream<Item = Result<bytes::Bytes, E>> + Unpin,
    {
        use tokio::io::AsyncWriteExt;

        let absolute = self.absolute(relative);
        if let Some(parent) = absolute.parent() {
            tokio::fs::create_dir_all(parent)
                .await
                .map_err(StreamWriteError::Io)?;
        }
        // `.part` дописывается к полному имени: scene.pcd → scene.pcd.part
        let part = absolute.with_file_name(format!(
            "{}.part",
            absolute
                .file_name()
                .and_then(|name| name.to_str())
                .unwrap_or("cloud")
        ));
        let result = async {
            let mut file = tokio::fs::File::create(&part)
                .await
                .map_err(StreamWriteError::Io)?;
            let mut total: u64 = 0;
            while let Some(chunk) = futures_util::StreamExt::next(&mut stream).await {
                let chunk = chunk.map_err(StreamWriteError::Source)?;
                file.write_all(&chunk).await.map_err(StreamWriteError::Io)?;
                total += chunk.len() as u64;
                if !on_chunk(total) {
                    return Err(StreamWriteError::Aborted);
                }
            }
            file.flush().await.map_err(StreamWriteError::Io)?;
            drop(file);
            tokio::fs::rename(&part, &absolute)
                .await
                .map_err(StreamWriteError::Io)?;
            Ok(total)
        }
        .await;
        if result.is_err() {
            let _ = tokio::fs::remove_file(&part).await;
        }
        result
    }

    pub async fn exists(&self, relative: &Path) -> bool {
        tokio::fs::try_exists(self.absolute(relative))
            .await
            .unwrap_or(false)
    }

    /// Удаляет файл кеша; отсутствующий файл — не ошибка.
    pub async fn delete(&self, relative: &Path) -> Result<(), RepositoryError> {
        let absolute = self.absolute(relative);
        match tokio::fs::remove_file(absolute).await {
            Ok(()) => Ok(()),
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(()),
            Err(error) => Err(RepositoryError::Io(error)),
        }
    }
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used, clippy::expect_used)]

    use super::*;

    #[test]
    fn builds_mirror_path() {
        let path = CloudStore::huggingface_path("acme", "scans", "data/scene.pcd").expect("path");
        assert_eq!(path, PathBuf::from("acme/scans/data/scene.pcd"));
    }

    #[test]
    fn rejects_unsafe_segments() {
        assert_eq!(CloudStore::huggingface_path("a/b", "ds", "f.pcd"), None);
        assert_eq!(CloudStore::huggingface_path("acme", "..", "f.pcd"), None);
        assert_eq!(CloudStore::huggingface_path("", "ds", "f.pcd"), None);
        assert_eq!(CloudStore::huggingface_path("acme", "ds", "../f.pcd"), None);
        assert_eq!(
            CloudStore::huggingface_path("acme", "ds", "/abs/f.pcd"),
            None
        );
    }

    #[tokio::test]
    async fn write_exists_delete_roundtrip() {
        let dir = tempfile::tempdir().expect("tempdir");
        let store = CloudStore::new(dir.path().join("clouds"));
        let relative = PathBuf::from("acme/scans/scene.pcd");

        assert!(!store.exists(&relative).await);
        store.write(&relative, b"points").await.expect("write");
        assert!(store.exists(&relative).await);
        assert_eq!(
            tokio::fs::read(store.absolute(&relative))
                .await
                .expect("read"),
            b"points"
        );

        store.delete(&relative).await.expect("delete");
        assert!(!store.exists(&relative).await);
        // Повторное удаление — не ошибка.
        store.delete(&relative).await.expect("delete again");
    }

    fn chunk_stream(
        chunks: Vec<Result<bytes::Bytes, &'static str>>,
    ) -> impl futures_util::Stream<Item = Result<bytes::Bytes, &'static str>> + Unpin {
        futures_util::stream::iter(chunks)
    }

    #[tokio::test]
    async fn write_streaming_renames_part_and_reports_progress() {
        let dir = tempfile::tempdir().expect("tempdir");
        let store = CloudStore::new(dir.path().join("clouds"));
        let relative = PathBuf::from("acme/scans/scene.pcd");
        let mut progress = Vec::new();

        let total = store
            .write_streaming(
                &relative,
                chunk_stream(vec![
                    Ok(bytes::Bytes::from_static(b"poi")),
                    Ok(bytes::Bytes::from_static(b"nts")),
                ]),
                |bytes| {
                    progress.push(bytes);
                    true
                },
            )
            .await
            .expect("write");

        assert_eq!(total, 6);
        assert_eq!(progress, vec![3, 6], "прогресс накопительный");
        assert_eq!(
            tokio::fs::read(store.absolute(&relative))
                .await
                .expect("read"),
            b"points"
        );
        assert!(
            !store
                .exists(&PathBuf::from("acme/scans/scene.pcd.part"))
                .await,
            ".part не должен остаться"
        );
    }

    #[tokio::test]
    async fn write_streaming_source_error_removes_part() {
        let dir = tempfile::tempdir().expect("tempdir");
        let store = CloudStore::new(dir.path().join("clouds"));
        let relative = PathBuf::from("acme/scans/scene.pcd");

        let error = store
            .write_streaming(
                &relative,
                chunk_stream(vec![Ok(bytes::Bytes::from_static(b"poi")), Err("boom")]),
                |_| true,
            )
            .await
            .expect_err("source error");

        assert!(matches!(error, StreamWriteError::Source("boom")));
        assert!(!store.exists(&relative).await);
        assert!(
            !store
                .exists(&PathBuf::from("acme/scans/scene.pcd.part"))
                .await
        );
    }

    #[tokio::test]
    async fn write_streaming_abort_removes_part() {
        let dir = tempfile::tempdir().expect("tempdir");
        let store = CloudStore::new(dir.path().join("clouds"));
        let relative = PathBuf::from("acme/scans/scene.pcd");

        let error = store
            .write_streaming(
                &relative,
                chunk_stream(vec![Ok(bytes::Bytes::from_static(b"points"))]),
                |_| false,
            )
            .await
            .expect_err("abort");

        assert!(matches!(error, StreamWriteError::Aborted));
        assert!(!store.exists(&relative).await);
        assert!(
            !store
                .exists(&PathBuf::from("acme/scans/scene.pcd.part"))
                .await
        );
    }
}
