use axum::{
    Json,
    extract::{Path, State},
};
use serde_json::Value;

use crate::domain::scene::RevisionSummary;
use crate::{AppState, api::auth_extractor::AuthUser, api::errors::ApiError};

pub async fn list_revisions(
    _auth: AuthUser,
    State(state): State<AppState>,
    Path(scene_id): Path<String>,
) -> Result<Json<Vec<RevisionSummary>>, ApiError> {
    let revisions = state.repo.list_revisions(&scene_id).await?;

    Ok(Json(revisions))
}

pub async fn get_revision(
    _auth: AuthUser,
    State(state): State<AppState>,
    Path((scene_id, revision)): Path<(String, i64)>,
) -> Result<Json<Value>, ApiError> {
    let document = state.repo.load_revision(&scene_id, revision).await?;

    Ok(Json(document))
}
