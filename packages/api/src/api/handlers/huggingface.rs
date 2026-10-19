use std::convert::Infallible;
use std::sync::Arc;
use std::time::Duration;

use axum::{
    Json,
    extract::{Path, Query, State},
    response::sse::{Event, KeepAlive, Sse},
};
use futures_util::{Stream, StreamExt};
use serde::Deserialize;
use tokio::sync::mpsc;
use tokio_stream::wrappers::ReceiverStream;

use crate::domain::huggingface::{HfDatasetSummary, HfTreeEntry};
use crate::domain::scene::SceneSummary;
use crate::{AppState, api::auth_extractor::AuthUser, api::errors::ApiError};

#[derive(Deserialize)]
pub struct SearchParams {
    q: String,
    limit: Option<u32>,
}

pub async fn search(
    _auth: AuthUser,
    State(state): State<AppState>,
    Query(params): Query<SearchParams>,
) -> Result<Json<Vec<HfDatasetSummary>>, ApiError> {
    let limit = params.limit.unwrap_or(20).clamp(1, 50);
    let datasets = state.huggingface.search(&params.q, limit).await?;

    Ok(Json(datasets))
}

#[derive(Deserialize)]
pub struct TreeParams {
    path: Option<String>,
}

pub async fn tree(
    _auth: AuthUser,
    State(state): State<AppState>,
    Path((owner, name)): Path<(String, String)>,
    Query(params): Query<TreeParams>,
) -> Result<Json<Vec<HfTreeEntry>>, ApiError> {
    let entries = state
        .huggingface
        .tree(&owner, &name, params.path.as_deref().unwrap_or(""))
        .await?;

    Ok(Json(entries))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DownloadRequest {
    owner: String,
    dataset: String,
    path: String,
}

pub async fn download(
    _auth: AuthUser,
    State(state): State<AppState>,
    Json(request): Json<DownloadRequest>,
) -> Result<Json<SceneSummary>, ApiError> {
    let summary = state
        .huggingface
        .download(&request.owner, &request.dataset, &request.path)
        .await?;

    Ok(Json(summary))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportRequest {
    owner: String,
    dataset: String,
    paths: Vec<String>,
}

/// SSE-стрим прогресса импорта (спека `docs/roadmap-huggingface-import.md`).
/// Отмена = разрыв соединения клиентом: receiver канала дропается вместе со
/// стримом, оркестрация останавливается на ближайшей отправке события.
pub async fn import(
    _auth: AuthUser,
    State(state): State<AppState>,
    Json(request): Json<ImportRequest>,
) -> Result<Sse<impl Stream<Item = Result<Event, Infallible>>>, ApiError> {
    if request.paths.is_empty() {
        return Err(ApiError::BadRequest(
            "Список файлов для импорта пуст".to_string(),
        ));
    }

    let (tx, rx) = mpsc::channel(64);
    let service = Arc::clone(&state.huggingface);
    tokio::spawn(async move {
        service
            .import_many(&request.owner, &request.dataset, request.paths, tx)
            .await;
    });

    let stream = ReceiverStream::new(rx).map(|event| {
        Ok(
            Event::default().data(serde_json::to_string(&event).unwrap_or_else(|_| {
                r#"{"type":"error","filename":null,"message":"Ошибка сериализации события"}"#
                    .to_string()
            })),
        )
    });

    Ok(Sse::new(stream).keep_alive(
        KeepAlive::new()
            .interval(Duration::from_secs(15))
            .text("keep-alive"),
    ))
}
