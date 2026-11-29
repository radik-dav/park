use axum::{
    Json,
    extract::rejection::JsonRejection,
    extract::{Path, State},
    http::StatusCode,
};
use serde::Deserialize;
use serde_json::{Value, json};

use crate::api::auth_extractor::AuthUser;
use crate::domain::review::SceneStatus;
use crate::domain::user::Role;
use crate::{AppState, api::errors::ApiError};

#[derive(Debug, Deserialize)]
pub struct SetStatusRequest {
    to: String,
    comment: Option<String>,
}

/// Смена статуса разметки сцены (issue #59). Граф — в домене/репозитории,
/// здесь — права по ролям и обязательность комментария при отклонении:
/// annotator может только `draft → in_review`, остальное — owner.
pub async fn set_scene_status(
    auth: AuthUser,
    State(state): State<AppState>,
    Path(scene_id): Path<i64>,
    payload: Result<Json<SetStatusRequest>, JsonRejection>,
) -> Result<(StatusCode, Json<Value>), ApiError> {
    let Json(payload) = payload.map_err(ApiError::from)?;

    let to = SceneStatus::parse(&payload.to).ok_or_else(|| {
        ApiError::BadRequest("Статус должен быть draft, in_review или approved".to_string())
    })?;

    let comment = payload.comment.map(|value| value.trim().to_string());
    let comment = comment.filter(|value| !value.is_empty());

    // 404 до проверок роли/графа: не раскрываем статус несуществующей сцены.
    let from = state.repo.scene_status(scene_id).await?;

    let is_owner = auth.user.role == Role::Owner;
    let submit_for_review = from == SceneStatus::Draft && to == SceneStatus::InReview;
    if !is_owner && !submit_for_review {
        return Err(ApiError::Forbidden(
            "Только owner может менять этот статус".to_string(),
        ));
    }

    if from == SceneStatus::InReview && to == SceneStatus::Draft && comment.is_none() {
        return Err(ApiError::BadRequest(
            "При отклонении комментарий обязателен".to_string(),
        ));
    }

    // Быстрая 422 до репозитория; гонку всё равно добивает транзакция.
    if !SceneStatus::can_transition(from, to) {
        return Err(ApiError::UnprocessableEntity(
            "Недопустимый переход статуса сцены".to_string(),
        ));
    }

    let event = state
        .repo
        .transition_scene_status(scene_id, to, auth.user.id, comment)
        .await?;

    Ok((
        StatusCode::CREATED,
        Json(json!({ "status": to, "event": event })),
    ))
}

/// История смен статусов сцены (новые сверху).
pub async fn list_review_events(
    _auth: AuthUser,
    State(state): State<AppState>,
    Path(scene_id): Path<i64>,
) -> Result<Json<Value>, ApiError> {
    let events = state.repo.list_review_events(scene_id).await?;
    Ok(Json(json!({ "events": events })))
}
