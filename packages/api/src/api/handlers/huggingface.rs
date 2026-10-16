use axum::{
    Json,
    extract::{Path, Query, State},
};
use serde::Deserialize;

use crate::domain::huggingface::{HfDatasetSummary, HfTreeEntry};
use crate::domain::scene::SceneSummary;
use crate::{AppState, api::errors::ApiError};

#[derive(Deserialize)]
pub struct SearchParams {
    q: String,
    limit: Option<u32>,
}

pub async fn search(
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
    State(state): State<AppState>,
    Json(request): Json<DownloadRequest>,
) -> Result<Json<SceneSummary>, ApiError> {
    let summary = state
        .huggingface
        .download(&request.owner, &request.dataset, &request.path)
        .await?;

    Ok(Json(summary))
}
