use axum::{
    Json,
    extract::rejection::JsonRejection,
    http::StatusCode,
    response::{IntoResponse, Response},
};
use serde_json::json;
use tracing::error;

use crate::application::auth::AuthError;
use crate::application::huggingface::ImportError;
use crate::application::repository::RepositoryError;
use crate::infrastructure::huggingface::HuggingFaceError;

#[derive(Debug)]
pub enum ApiError {
    BadRequest(String),
    Unauthorized(String),
    Forbidden(String),
    Conflict(String),
    NotFound(String),
    PayloadTooLarge(String),
    UnprocessableEntity(String),
    UnsupportedMediaType(String),
    BadGateway(String),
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
            RepositoryError::ClassNotFound => Self::NotFound("Класс не найден".to_string()),
            RepositoryError::ClassConflict => {
                Self::Conflict("Класс с таким id или названием уже существует".to_string())
            }
            RepositoryError::InvalidTransition => {
                Self::UnprocessableEntity("Недопустимый переход статуса сцены".to_string())
            }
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
            Self::Unauthorized(message) => (StatusCode::UNAUTHORIZED, message),
            Self::Forbidden(message) => (StatusCode::FORBIDDEN, message),
            Self::Conflict(message) => (StatusCode::CONFLICT, message),
            Self::NotFound(message) => (StatusCode::NOT_FOUND, message),
            Self::PayloadTooLarge(message) => (StatusCode::PAYLOAD_TOO_LARGE, message),
            Self::UnprocessableEntity(message) => (StatusCode::UNPROCESSABLE_ENTITY, message),
            Self::UnsupportedMediaType(message) => (StatusCode::UNSUPPORTED_MEDIA_TYPE, message),
            Self::BadGateway(message) => (StatusCode::BAD_GATEWAY, message),
            Self::Internal => (
                StatusCode::INTERNAL_SERVER_ERROR,
                "Внутренняя ошибка сервера".to_string(),
            ),
        };

        (status, Json(json!({ "error": message }))).into_response()
    }
}

impl From<AuthError> for ApiError {
    fn from(value: AuthError) -> Self {
        match value {
            AuthError::UserConflict => {
                Self::Conflict("Пользователь с таким именем уже существует".to_string())
            }
            other => {
                error!(error = %other, "Ошибка auth-подсистемы");
                Self::Internal
            }
        }
    }
}

impl From<HuggingFaceError> for ApiError {
    fn from(value: HuggingFaceError) -> Self {
        match value {
            HuggingFaceError::NotFound => Self::NotFound(value.to_string()),
            HuggingFaceError::Upstream => Self::BadGateway(value.to_string()),
        }
    }
}

impl From<ImportError> for ApiError {
    fn from(value: ImportError) -> Self {
        match value {
            ImportError::UnsafePath | ImportError::InvalidExtension => {
                Self::UnprocessableEntity(value.to_string())
            }
            ImportError::NotFound => Self::NotFound(value.to_string()),
            ImportError::TooLarge => Self::PayloadTooLarge(value.to_string()),
            ImportError::Upstream => Self::BadGateway(value.to_string()),
            ImportError::Repository(inner) => Self::from(inner),
            // Не должен доходить до HTTP: отмена живёт только внутри SSE-задачи.
            ImportError::Cancelled => Self::Internal,
        }
    }
}
