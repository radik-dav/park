use bytes::Bytes;
use futures_util::stream::{BoxStream, StreamExt};
use serde::Deserialize;

use crate::application::repository::async_trait;
use crate::domain::huggingface::{HfDatasetSummary, HfTreeEntry, is_importable_cloud_path};

/// Ошибки обращения к HuggingFace. Токен сюда не попадает никогда:
/// тело ответа HF в сообщения не копируется.
#[derive(Clone, Debug, thiserror::Error)]
pub enum HuggingFaceError {
    #[error("Датасет или файл HuggingFace не найден")]
    NotFound,
    #[error("HuggingFace недоступен или вернул ошибку")]
    Upstream,
}

// async_trait ставит #[must_use] на сгенерированные методы, чьи типы и так must_use —
// новый clippy (CI) считает это double_must_use.
#[allow(clippy::double_must_use)]
#[async_trait]
pub trait HuggingFaceClient: Send + Sync {
    /// Поиск датасетов по подстроке (HF: GET /api/datasets?search=...&limit=...).
    async fn search_datasets(
        &self,
        query: &str,
        limit: u32,
    ) -> Result<Vec<HfDatasetSummary>, HuggingFaceError>;
    /// Дерево файлов: HF GET /api/datasets/{owner}/{dataset}/tree/main/{path}.
    /// importable выставляется по расширению; size — lfs.size для LFS-файлов.
    async fn list_files(
        &self,
        owner: &str,
        dataset: &str,
        path: &str,
    ) -> Result<Vec<HfTreeEntry>, HuggingFaceError>;
    /// Текущий commit SHA датасета (пиннинг ревизии при скачивании).
    async fn current_revision(
        &self,
        owner: &str,
        dataset: &str,
    ) -> Result<String, HuggingFaceError>;
    /// Поток байтов файла: HF GET /datasets/{owner}/{dataset}/resolve/{revision}/{path}.
    /// HTTP-статус проверяется до начала стрима; ошибки внутри стрима — Upstream.
    async fn download_file_streaming(
        &self,
        owner: &str,
        dataset: &str,
        revision: &str,
        path: &str,
    ) -> Result<BoxStream<'static, Result<Bytes, HuggingFaceError>>, HuggingFaceError>;
}

/// HTTP-клиент huggingface.co; `HF_TOKEN` живёт только в Authorization-заголовке.
#[derive(Clone, Debug)]
pub struct HuggingFaceApiClient {
    http: reqwest::Client,
    base_url: String,
}

#[derive(Deserialize)]
struct RawDataset {
    id: String,
    author: Option<String>,
    #[serde(default)]
    downloads: u64,
    #[serde(default)]
    tags: Vec<String>,
    #[serde(rename = "lastModified")]
    last_modified: Option<String>,
}

#[derive(Deserialize)]
struct RawTreeEntry {
    #[serde(rename = "type")]
    entry_type: String,
    path: String,
    size: Option<u64>,
    lfs: Option<RawLfs>,
}

#[derive(Deserialize)]
struct RawLfs {
    size: u64,
}

#[derive(Deserialize)]
struct RawDatasetInfo {
    sha: String,
}

impl HuggingFaceApiClient {
    /// Продовый клиент huggingface.co; токен опционален (публичные датасеты).
    pub fn new(token: Option<String>) -> Self {
        Self::with_base_url("https://huggingface.co".to_string(), token)
    }

    /// Клиент с явным base URL (тесты на wiremock).
    pub fn with_base_url(base_url: String, token: Option<String>) -> Self {
        let mut headers = reqwest::header::HeaderMap::new();
        if let Some(token) = token
            && let Ok(value) = reqwest::header::HeaderValue::from_str(&format!("Bearer {token}"))
        {
            headers.insert(reqwest::header::AUTHORIZATION, value);
        }
        let http = reqwest::Client::builder()
            .default_headers(headers)
            .build()
            .unwrap_or_default();
        Self { http, base_url }
    }

    async fn get<T: serde::de::DeserializeOwned>(&self, url: &str) -> Result<T, HuggingFaceError> {
        let response = self
            .http
            .get(url)
            .send()
            .await
            .map_err(|_| HuggingFaceError::Upstream)?;
        let response = response
            .error_for_status()
            .map_err(|error| match error.status() {
                Some(reqwest::StatusCode::NOT_FOUND) => HuggingFaceError::NotFound,
                _ => HuggingFaceError::Upstream,
            })?;
        response
            .json::<T>()
            .await
            .map_err(|_| HuggingFaceError::Upstream)
    }
}

#[async_trait]
impl HuggingFaceClient for HuggingFaceApiClient {
    async fn search_datasets(
        &self,
        query: &str,
        limit: u32,
    ) -> Result<Vec<HfDatasetSummary>, HuggingFaceError> {
        let url = format!(
            "{}/api/datasets?search={}&limit={}",
            self.base_url,
            urlencoding(query),
            limit
        );
        let raw: Vec<RawDataset> = self.get(&url).await?;
        Ok(raw
            .into_iter()
            .map(|dataset| HfDatasetSummary {
                id: dataset.id,
                author: dataset.author,
                downloads: dataset.downloads,
                tags: dataset.tags,
                last_modified: dataset.last_modified,
            })
            .collect())
    }

    async fn list_files(
        &self,
        owner: &str,
        dataset: &str,
        path: &str,
    ) -> Result<Vec<HfTreeEntry>, HuggingFaceError> {
        let url = format!(
            "{}/api/datasets/{}/{}/tree/main/{}",
            self.base_url,
            urlencoding(owner),
            urlencoding(dataset),
            path
        );
        let raw: Vec<RawTreeEntry> = self.get(&url).await?;
        Ok(raw
            .into_iter()
            .map(|entry| HfTreeEntry {
                importable: entry.entry_type == "file" && is_importable_cloud_path(&entry.path),
                size: entry.lfs.map(|lfs| lfs.size).or(entry.size),
                entry_type: entry.entry_type,
                path: entry.path,
            })
            .collect())
    }

    async fn current_revision(
        &self,
        owner: &str,
        dataset: &str,
    ) -> Result<String, HuggingFaceError> {
        let url = format!(
            "{}/api/datasets/{}/{}",
            self.base_url,
            urlencoding(owner),
            urlencoding(dataset)
        );
        let info: RawDatasetInfo = self.get(&url).await?;
        Ok(info.sha)
    }

    async fn download_file_streaming(
        &self,
        owner: &str,
        dataset: &str,
        revision: &str,
        path: &str,
    ) -> Result<BoxStream<'static, Result<Bytes, HuggingFaceError>>, HuggingFaceError> {
        let url = format!(
            "{}/datasets/{}/{}/resolve/{}/{}",
            self.base_url,
            urlencoding(owner),
            urlencoding(dataset),
            urlencoding(revision),
            path
        );
        let response = self
            .http
            .get(&url)
            .send()
            .await
            .map_err(|_| HuggingFaceError::Upstream)?;
        let response = response
            .error_for_status()
            .map_err(|error| match error.status() {
                Some(reqwest::StatusCode::NOT_FOUND) => HuggingFaceError::NotFound,
                _ => HuggingFaceError::Upstream,
            })?;
        Ok(response
            .bytes_stream()
            .map(|chunk| chunk.map_err(|_| HuggingFaceError::Upstream))
            .boxed())
    }
}

/// Минимальное percent-encoding сегментов (owner/dataset/revision/query).
fn urlencoding(segment: &str) -> String {
    let mut encoded = String::new();
    for byte in segment.bytes() {
        match byte {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                encoded.push(char::from(byte));
            }
            other => encoded.push_str(&format!("%{other:02X}")),
        }
    }
    encoded
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used, clippy::expect_used)]

    use super::*;
    use wiremock::matchers::{header, method, path, query_param};
    use wiremock::{Mock, MockServer, ResponseTemplate};

    #[tokio::test]
    async fn search_maps_dataset_fields() {
        let server = MockServer::start().await;
        Mock::given(method("GET"))
            .and(path("/api/datasets"))
            .and(query_param("search", "lidar"))
            .and(query_param("limit", "5"))
            .respond_with(ResponseTemplate::new(200).set_body_json(serde_json::json!([
                {
                    "id": "acme/scans",
                    "author": "acme",
                    "downloads": 42,
                    "tags": ["point-cloud", "lidar"],
                    "lastModified": "2026-01-01T00:00:00.000Z"
                }
            ])))
            .mount(&server)
            .await;

        let client = HuggingFaceApiClient::with_base_url(server.uri(), None);
        let datasets = client.search_datasets("lidar", 5).await.expect("search");

        assert_eq!(datasets.len(), 1);
        assert_eq!(datasets[0].id, "acme/scans");
        assert_eq!(datasets[0].downloads, 42);
        assert_eq!(datasets[0].tags, vec!["point-cloud", "lidar"]);
    }

    #[tokio::test]
    async fn tree_prefers_lfs_size_and_marks_importable() {
        let server = MockServer::start().await;
        Mock::given(method("GET"))
            .and(path("/api/datasets/acme/scans/tree/main/data"))
            .respond_with(ResponseTemplate::new(200).set_body_json(serde_json::json!([
                { "type": "file", "path": "data/scene.laz", "size": 10, "lfs": { "size": 9000 } },
                { "type": "file", "path": "data/readme.md", "size": 5 },
                { "type": "directory", "path": "data/more" }
            ])))
            .mount(&server)
            .await;

        let client = HuggingFaceApiClient::with_base_url(server.uri(), None);
        let entries = client
            .list_files("acme", "scans", "data")
            .await
            .expect("tree");

        assert_eq!(entries.len(), 3);
        assert_eq!(entries[0].size, Some(9000), "lfs.size важнее size");
        assert!(entries[0].importable);
        assert!(!entries[1].importable, "md не импортируется");
        assert!(!entries[2].importable, "каталоги не импортируются");
    }

    #[tokio::test]
    async fn revision_returns_sha() {
        let server = MockServer::start().await;
        Mock::given(method("GET"))
            .and(path("/api/datasets/acme/scans"))
            .respond_with(ResponseTemplate::new(200).set_body_json(serde_json::json!({
                "id": "acme/scans", "sha": "deadbeef"
            })))
            .mount(&server)
            .await;

        let client = HuggingFaceApiClient::with_base_url(server.uri(), None);
        assert_eq!(
            client.current_revision("acme", "scans").await.expect("sha"),
            "deadbeef"
        );
    }

    #[tokio::test]
    async fn download_streams_bytes_and_sends_token_only_to_hf() {
        let server = MockServer::start().await;
        Mock::given(method("GET"))
            .and(path("/datasets/acme/scans/resolve/deadbeef/data/scene.pcd"))
            .and(header("authorization", "Bearer secret-token"))
            .respond_with(ResponseTemplate::new(200).set_body_bytes(b"points".to_vec()))
            .mount(&server)
            .await;

        let client = HuggingFaceApiClient::with_base_url(server.uri(), Some("secret-token".into()));
        let stream = client
            .download_file_streaming("acme", "scans", "deadbeef", "data/scene.pcd")
            .await
            .expect("download");
        let chunks: Vec<Bytes> = stream
            .collect::<Vec<_>>()
            .await
            .into_iter()
            .collect::<Result<Vec<_>, _>>()
            .expect("chunks");

        assert_eq!(chunks.concat(), b"points");
    }

    #[tokio::test]
    async fn download_404_fails_before_stream_starts() {
        let server = MockServer::start().await;
        Mock::given(method("GET"))
            .and(path("/datasets/acme/scans/resolve/deadbeef/missing.pcd"))
            .respond_with(ResponseTemplate::new(404))
            .mount(&server)
            .await;

        let client = HuggingFaceApiClient::with_base_url(server.uri(), None);
        let result = client
            .download_file_streaming("acme", "scans", "deadbeef", "missing.pcd")
            .await;

        assert!(matches!(result, Err(HuggingFaceError::NotFound)));
    }

    #[tokio::test]
    async fn not_found_and_upstream_errors_are_mapped_without_leaking_body() {
        let server = MockServer::start().await;
        Mock::given(method("GET"))
            .and(path("/api/datasets/acme/missing"))
            .respond_with(ResponseTemplate::new(404).set_body_string("secret-token body"))
            .mount(&server)
            .await;
        Mock::given(method("GET"))
            .and(path("/api/datasets/acme/broken"))
            .respond_with(ResponseTemplate::new(500).set_body_string("secret-token body"))
            .mount(&server)
            .await;

        let client = HuggingFaceApiClient::with_base_url(server.uri(), Some("secret-token".into()));

        let not_found = client
            .current_revision("acme", "missing")
            .await
            .expect_err("404");
        assert!(matches!(not_found, HuggingFaceError::NotFound));
        let upstream = client
            .current_revision("acme", "broken")
            .await
            .expect_err("500");
        assert!(matches!(upstream, HuggingFaceError::Upstream));
        let message = upstream.to_string();
        assert!(
            !message.contains("secret-token"),
            "токен не должен попадать в сообщения: {message}"
        );
    }
}
