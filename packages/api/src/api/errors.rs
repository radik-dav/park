use axum::{
    extract::rejection::JsonRejection,
    Json,
    http::StatusCode,
    response::{IntoResponse, Response},
};
use serde_json::json;
use tracing::error;

use crate::storage::annotation_store::AnnotationStoreError;

pub enum ApiError {
    BadRequest(String),
    NotFound(String),
    UnsupportedMediaType(String),
    Internal,
}

impl From<AnnotationStoreError> for ApiError {
    fn from(value: AnnotationStoreError) -> Self {
        match value {
            AnnotationStoreError::MissingSceneId => {
                Self::BadRequest("Отсутствует scene.sourcePointCloud.relativePath".to_string())
            }
            AnnotationStoreError::Io(error) if error.kind() == std::io::ErrorKind::NotFound => {
                Self::NotFound("Аннотации для сцены не найдены".to_string())
            }
            AnnotationStoreError::Serialize(error) => {
                error!(error = %error, "Не удалось сериализовать аннотации");
                Self::Internal
            }
            AnnotationStoreError::Deserialize(error) => {
                error!(error = %error, "Не удалось десериализовать аннотации");
                Self::Internal
            }
            AnnotationStoreError::Io(error) => {
                error!(error = %error, "Ошибка файловой системы при работе с аннотациями");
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
            Self::UnsupportedMediaType(message) => (StatusCode::UNSUPPORTED_MEDIA_TYPE, message),
            Self::Internal => (
                StatusCode::INTERNAL_SERVER_ERROR,
                "Внутренняя ошибка сервера".to_string(),
            ),
        };

        (status, Json(json!({ "error": message }))).into_response()
    }
}
