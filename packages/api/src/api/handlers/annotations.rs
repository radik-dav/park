use axum::{
    Json,
    extract::rejection::JsonRejection,
    extract::{Path, State},
};
use serde_json::Value;
use tracing::error;

use crate::application::validation::{
    ValidationFailure, format_validation_error_message, validate_annotation_document,
};
use crate::{AppState, api::errors::ApiError};

pub async fn save_annotations(
    State(state): State<AppState>,
    document: Result<Json<Value>, JsonRejection>,
) -> Result<Json<Value>, ApiError> {
    let Json(document) = document.map_err(ApiError::from)?;

    match validate_annotation_document(&document) {
        Ok(()) => {}
        Err(ValidationFailure::Invalid(errors)) => {
            return Err(ApiError::UnprocessableEntity(
                format_validation_error_message(&errors),
            ));
        }
        Err(ValidationFailure::SchemaBroken(reason)) => {
            error!(error = %reason, "Встроенная схема аннотаций v1 недоступна");
            return Err(ApiError::Internal);
        }
    }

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
