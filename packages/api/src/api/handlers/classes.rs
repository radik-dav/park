//! CRUD справочника классов аннотаций (issue #53).

use axum::{
    Json,
    extract::{Path, State},
    http::StatusCode,
};

use crate::domain::class_definition::{
    ClassDefinition, ClassValidationError, NewClassDefinition, UpdateClassDefinition,
    generate_class_id, is_valid_class_color, is_valid_class_id, is_valid_class_label,
};
use crate::{AppState, api::auth_extractor::AuthUser, api::errors::ApiError};

pub async fn list_classes(
    _auth: AuthUser,
    State(state): State<AppState>,
) -> Result<Json<Vec<ClassDefinition>>, ApiError> {
    let classes = state.repo.list_classes().await?;

    Ok(Json(classes))
}

pub async fn create_class(
    _auth: AuthUser,
    State(state): State<AppState>,
    Json(request): Json<NewClassDefinition>,
) -> Result<(StatusCode, Json<ClassDefinition>), ApiError> {
    let label = validate_label(&request.label)?;
    validate_color(&request.color)?;

    let id = match &request.id {
        Some(id) => {
            if !is_valid_class_id(id) {
                return Err(validation_error(ClassValidationError::InvalidId));
            }
            id.clone()
        }
        None => generate_class_id(&label),
    };

    let class = ClassDefinition {
        id,
        label,
        color: request.color,
    };
    state.repo.create_class(&class).await?;

    Ok((StatusCode::CREATED, Json(class)))
}

pub async fn update_class(
    _auth: AuthUser,
    State(state): State<AppState>,
    Path(id): Path<String>,
    Json(request): Json<UpdateClassDefinition>,
) -> Result<Json<ClassDefinition>, ApiError> {
    let label = validate_label(&request.label)?;
    validate_color(&request.color)?;

    state.repo.update_class(&id, &label, &request.color).await?;

    Ok(Json(ClassDefinition {
        id,
        label,
        color: request.color,
    }))
}

pub async fn delete_class(
    _auth: AuthUser,
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> Result<StatusCode, ApiError> {
    state.repo.delete_class(&id).await?;

    Ok(StatusCode::NO_CONTENT)
}

fn validate_label(label: &str) -> Result<String, ApiError> {
    let trimmed = label.trim();
    if !is_valid_class_label(trimmed) {
        return Err(validation_error(ClassValidationError::EmptyLabel));
    }
    Ok(trimmed.to_string())
}

fn validate_color(color: &str) -> Result<(), ApiError> {
    if !is_valid_class_color(color) {
        return Err(validation_error(ClassValidationError::InvalidColor));
    }
    Ok(())
}

fn validation_error(error: ClassValidationError) -> ApiError {
    ApiError::UnprocessableEntity(error.to_string())
}
