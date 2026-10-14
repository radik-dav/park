use axum::{
    Json,
    extract::{Path, State},
    http::StatusCode,
};

use crate::{AppState, api::errors::ApiError, domain::scene::SceneSummary};

pub async fn list_scenes(
    State(state): State<AppState>,
) -> Result<Json<Vec<SceneSummary>>, ApiError> {
    let scenes = state.repo.list_scenes().await?;

    Ok(Json(scenes))
}

pub async fn delete_scene(
    State(state): State<AppState>,
    Path(id): Path<i64>,
) -> Result<StatusCode, ApiError> {
    state.repo.delete_scene(id).await?;

    Ok(StatusCode::NO_CONTENT)
}
