use axum::{
    Json,
    extract::rejection::JsonRejection,
    extract::{Path, State},
};
use serde_json::Value;

use crate::{AppState, api::errors::ApiError};

pub async fn save_annotations(
    State(state): State<AppState>,
    document: Result<Json<Value>, JsonRejection>,
) -> Result<Json<Value>, ApiError> {
    let Json(document) = document.map_err(ApiError::from)?;
    let saved = state.repo.save(&document).await?;

    Ok(Json(saved))
}

pub async fn get_annotations(
    State(state): State<AppState>,
    Path(scene_id): Path<String>,
) -> Result<Json<Value>, ApiError> {
    let loaded = state.repo.load(&scene_id).await?;

    Ok(Json(loaded))
}
