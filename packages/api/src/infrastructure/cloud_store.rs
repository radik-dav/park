use std::path::{Component, Path, PathBuf};

use crate::application::repository::RepositoryError;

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
}
