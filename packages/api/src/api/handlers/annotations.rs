use axum::{
    extract::rejection::JsonRejection,
    Json,
    extract::{Path, State},
};
use serde_json::Value;

use crate::{
    AppState,
    api::errors::ApiError,
    storage::annotation_store::AnnotationStore,
};

pub async fn save_annotations(
    State(state): State<AppState>,
    document: Result<Json<Value>, JsonRejection>,
) -> Result<Json<Value>, ApiError> {
    let Json(document) = document.map_err(ApiError::from)?;
    let store = AnnotationStore::new(state.storage_root.clone());
    let saved = store.save(&document).await?;

    Ok(Json(saved))
}

pub async fn get_annotations(
    State(state): State<AppState>,
    Path(scene_id): Path<String>,
) -> Result<Json<Value>, ApiError> {
    let store = AnnotationStore::new(state.storage_root.clone());
    let loaded = store.load(&scene_id).await?;

    Ok(Json(loaded))
}
