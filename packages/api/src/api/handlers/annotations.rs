use axum::{
    Json,
    extract::rejection::JsonRejection,
    extract::{Path, State},
};
use serde_json::Value;
use tracing::error;

use crate::api::auth_extractor::AuthUser;
use crate::application::validation::{
    ValidationFailure, format_validation_error_message, validate_annotation_document,
};
use crate::{AppState, api::errors::ApiError};

pub async fn save_annotations(
    auth: AuthUser,
    State(state): State<AppState>,
    document: Result<Json<Value>, JsonRejection>,
) -> Result<Json<Value>, ApiError> {
    let Json(mut document) = document.map_err(ApiError::from)?;

    // Авторство — серверное (ADR-020): клиенту не доверяем, перезаписываем из сессии.
    document
        .as_object_mut()
        .ok_or_else(|| {
            ApiError::BadRequest("Документ аннотаций должен быть JSON-объектом".to_string())
        })?
        .entry("export")
        .or_insert_with(|| Value::Object(serde_json::Map::new()))
        .as_object_mut()
        .ok_or_else(|| ApiError::BadRequest("Поле export должно быть объектом".to_string()))?
        .insert(
            "annotator".to_string(),
            Value::String(auth.user.username.clone()),
        );

    // Ключ сцены нужен для ответа со статусом (автосброс review, issue #59).
    let scene_key = crate::domain::scene::extract_scene_meta(&document)
        .map(|meta| meta.scene_key)
        .ok_or_else(|| {
            ApiError::BadRequest(
                "Отсутствует scene.sourcePointCloud.relativePath или scene.sourceImage.relativePath"
                    .to_string(),
            )
        })?;

    match validate_annotation_document(&document) {
        Ok(()) => {}
        Err(ValidationFailure::Invalid(errors)) => {
            return Err(ApiError::UnprocessableEntity(
                format_validation_error_message(&errors),
            ));
        }
        Err(ValidationFailure::SchemaBroken(reason)) => {
            error!(error = %reason, "Встроенная схема аннотаций недоступна");
            return Err(ApiError::Internal);
        }
    }

    let mut saved = state.repo.save(&document, Some(auth.user.id)).await?;

    // Ответ += sceneStatus: UI сразу видит автосброс approved/in_review → draft.
    if let Some(summary) = state.repo.find_scene_by_key(&scene_key).await? {
        saved.as_object_mut().ok_or(ApiError::Internal)?.insert(
            "sceneStatus".to_string(),
            Value::String(summary.status.as_str().to_string()),
        );
    }

    Ok(Json(saved))
}

pub async fn get_annotations(
    _auth: AuthUser,
    State(state): State<AppState>,
    Path(scene_id): Path<String>,
) -> Result<Json<Value>, ApiError> {
    let loaded = state.repo.load(&scene_id).await?;

    Ok(Json(loaded))
}
