use std::path::Path as FsPath;

use axum::{
    Json,
    body::Body,
    extract::{Path, State},
    http::{Request, StatusCode},
    response::Response,
};
use tower::ServiceExt;
use tower_http::services::ServeFile;
use tracing::error;

use crate::{
    AppState, api::auth_extractor::AuthUser, api::errors::ApiError, domain::scene::SceneSummary,
};

pub async fn list_scenes(
    _auth: AuthUser,
    State(state): State<AppState>,
) -> Result<Json<Vec<SceneSummary>>, ApiError> {
    let scenes = state.repo.list_scenes().await?;

    Ok(Json(scenes))
}

pub async fn delete_scene(
    _auth: AuthUser,
    State(state): State<AppState>,
    Path(id): Path<i64>,
) -> Result<StatusCode, ApiError> {
    let cloud_path = state.repo.delete_scene(id).await?;
    if let Some(relative) = cloud_path {
        state.cloud_store.delete(FsPath::new(&relative)).await?;
    }

    Ok(StatusCode::NO_CONTENT)
}

pub async fn get_scene_cloud(
    _auth: AuthUser,
    State(state): State<AppState>,
    Path(id): Path<i64>,
) -> Result<Response, ApiError> {
    let cloud_path = state.repo.scene_cloud_path(id).await?;
    let relative = cloud_path
        .ok_or_else(|| ApiError::NotFound("Облако сцены не найдено на сервере".to_string()))?;

    // ServeFile поддерживает Range — шов под COPC-стриминг (спека, шов 5).
    let file = ServeFile::new(state.cloud_store.absolute(FsPath::new(&relative)));
    let response = file
        .oneshot(Request::new(Body::empty()))
        .await
        .map_err(|serve_error| {
            error!(error = %serve_error, "Не удалось отдать файл облака");
            ApiError::Internal
        })?;

    Ok(response.map(Body::new))
}
