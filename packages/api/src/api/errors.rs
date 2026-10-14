use axum::{
    Json,
    extract::rejection::JsonRejection,
    http::StatusCode,
    response::{IntoResponse, Response},
};
use serde_json::json;
use tracing::error;

use crate::application::repository::RepositoryError;

pub enum ApiError {
    BadRequest(String),
    NotFound(String),
    UnprocessableEntity(String),
    UnsupportedMediaType(String),
    Internal,
}

impl From<RepositoryError> for ApiError {
    fn from(value: RepositoryError) -> Self {
        match value {
            RepositoryError::MissingSceneId => {
                Self::BadRequest("Отсутствует scene.sourcePointCloud.relativePath".to_string())
            }
            RepositoryError::NotFound => {
                Self::NotFound("Аннотации для сцены не найдены".to_string())
            }
            RepositoryError::RevisionNotFound => Self::NotFound("Ревизия не найдена".to_string()),
            other => {
                error!(error = %other, "Ошибка хранилища аннотаций");
                Self::Internal
            }
        }
    }
}

impl From<JsonRejection> for ApiError {
    fn from(value: JsonRejection) -> Self {
        match value.status() {
            StatusCode::BAD_REQUEST => {
                Self::BadRequest("Некорректный JSON в теле запроса".to_string())
            }
            StatusCode::UNSUPPORTED_MEDIA_TYPE => {
                Self::UnsupportedMediaType("Content-Type должен быть application/json".to_string())
            }
            status => {
                error!(
                    error = %value,
                    status = %status,
                    "Не удалось обработать JSON-тело запроса"
                );
                Self::Internal
            }
        }
    }
}

impl IntoResponse for ApiError {
    fn into_response(self) -> Response {
        let (status, message) = match self {
            Self::BadRequest(message) => (StatusCode::BAD_REQUEST, message),
            Self::NotFound(message) => (StatusCode::NOT_FOUND, message),
            Self::UnprocessableEntity(message) => (StatusCode::UNPROCESSABLE_ENTITY, message),
            Self::UnsupportedMediaType(message) => (StatusCode::UNSUPPORTED_MEDIA_TYPE, message),
            Self::Internal => (
                StatusCode::INTERNAL_SERVER_ERROR,
                "Внутренняя ошибка сервера".to_string(),
            ),
        };

        (status, Json(json!({ "error": message }))).into_response()
    }
}
