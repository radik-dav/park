//! Серверная валидация документов аннотаций по exchange-схемам v1/v2.
//! Версия схемы выбирается по корневому `formatVersion`: 1.x → v1, 2.x → v2.

use std::sync::OnceLock;

use jsonschema::Validator;
use serde_json::Value;

/// Встроенные схемы — единый источник правды в docs/schemas/, без runtime-файлов.
const SCHEMA_V1_JSON: &str = include_str!("../../../../docs/schemas/pca-annotation.v1.schema.json");
const SCHEMA_V2_JSON: &str = include_str!("../../../../docs/schemas/pca-annotation.v2.schema.json");

/// Сколько нарушений попадает в сообщение; хвост сворачивается в «… и ещё K».
const MAX_REPORTED_ERRORS: usize = 10;

#[derive(Clone, Copy)]
enum SchemaVersion {
    V1,
    V2,
}

/// Результат отказа валидации документа.
#[derive(Debug)]
pub enum ValidationFailure {
    /// Документ не соответствует схеме: сообщения вида «<путь> — <причина>».
    Invalid(Vec<String>),
    /// Встроенная схема не компилируется — дефект сборки, а не запроса (маппится в 500).
    SchemaBroken(String),
}

fn select_schema(document: &Value) -> Result<SchemaVersion, ValidationFailure> {
    let Some(format_version) = document.get("formatVersion").and_then(Value::as_str) else {
        return Err(ValidationFailure::Invalid(vec![
            "/formatVersion — Ожидалась строка версии формата 1.x или 2.x".to_string(),
        ]));
    };

    match format_version.split('.').next() {
        Some("1") => Ok(SchemaVersion::V1),
        Some("2") => Ok(SchemaVersion::V2),
        _ => Err(ValidationFailure::Invalid(vec![format!(
            "/formatVersion — Неподдерживаемая версия формата «{format_version}»; поддерживаются 1.x и 2.x"
        )])),
    }
}

fn compiled_validator(version: SchemaVersion) -> Result<&'static Validator, String> {
    static VALIDATOR_V1: OnceLock<Result<Validator, String>> = OnceLock::new();
    static VALIDATOR_V2: OnceLock<Result<Validator, String>> = OnceLock::new();

    let cell = match version {
        SchemaVersion::V1 => &VALIDATOR_V1,
        SchemaVersion::V2 => &VALIDATOR_V2,
    };
    let (schema_json, label) = match version {
        SchemaVersion::V1 => (SCHEMA_V1_JSON, "v1"),
        SchemaVersion::V2 => (SCHEMA_V2_JSON, "v2"),
    };

    cell.get_or_init(|| {
        let schema: Value = serde_json::from_str(schema_json)
            .map_err(|error| format!("встроенная схема {label} не парсится: {error}"))?;
        jsonschema::validator_for(&schema)
            .map_err(|error| format!("встроенная схема {label} не компилируется: {error}"))
    })
    .as_ref()
    .map_err(Clone::clone)
}

/// Проверяет документ по схеме, выбранной из `formatVersion` (draft-07).
pub fn validate_annotation_document(document: &Value) -> Result<(), ValidationFailure> {
    let validator =
        compiled_validator(select_schema(document)?).map_err(ValidationFailure::SchemaBroken)?;

    let errors: Vec<String> = validator
        .iter_errors(document)
        .map(|error| {
            let path = error.instance_path().to_string();
            let path = if path.is_empty() {
                "/".to_string()
            } else {
                path
            };
            format!("{path} — {error}")
        })
        .collect();

    if errors.is_empty() {
        Ok(())
    } else {
        Err(ValidationFailure::Invalid(errors))
    }
}

/// Склонение «ошибка/ошибки/ошибок» для русского счётчика.
fn errors_word(count: usize) -> &'static str {
    let rem100 = count % 100;
    if (11..=14).contains(&rem100) {
        return "ошибок";
    }
    match count % 10 {
        1 => "ошибка",
        2..=4 => "ошибки",
        _ => "ошибок",
    }
}

/// Текст ответа 422: русский заголовок со счётчиком + перечень нарушений (≤ 10).
pub fn format_validation_error_message(errors: &[String]) -> String {
    let total = errors.len();
    let mut message = format!(
        "Документ не соответствует схеме аннотаций ({total} {})",
        errors_word(total)
    );
    for error in errors.iter().take(MAX_REPORTED_ERRORS) {
        message.push_str("\n• ");
        message.push_str(error);
    }
    let remaining = total.saturating_sub(MAX_REPORTED_ERRORS);
    if remaining > 0 {
        message.push_str(&format!(
            "\n• … и ещё {remaining} {}",
            errors_word(remaining)
        ));
    }
    message
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used, clippy::expect_used)]

    use serde_json::{Value, json};

    use super::{ValidationFailure, format_validation_error_message, validate_annotation_document};

    fn invalid_errors(document: &Value) -> Vec<String> {
        match validate_annotation_document(document) {
            Err(ValidationFailure::Invalid(errors)) => errors,
            other => panic!("ожидалась ошибка валидации, получено: {other:?}"),
        }
    }

    #[test]
    fn accepts_v1_and_v2_example_documents() {
        let v1: Value =
            serde_json::from_str(include_str!("../../../../examples/annotation-v1.json"))
                .expect("v1 example doc parses");
        let v2: Value =
            serde_json::from_str(include_str!("../../../../examples/annotation-v2.json"))
                .expect("v2 example doc parses");

        assert!(
            validate_annotation_document(&v1).is_ok(),
            "examples/annotation-v1.json обязан проходить схему v1"
        );
        assert!(
            validate_annotation_document(&v2).is_ok(),
            "examples/annotation-v2.json обязан проходить схему v2"
        );
    }

    #[test]
    fn accepts_frontend_autosave_payload_shape() {
        // Зеркало документа, который собирает mapToAnnotationV2 (автосейв frontend).
        let document = json!({
            "formatVersion": "2.0.0",
            "scene": {
                "id": "demo.pcd",
                "sourcePointCloud": { "relativePath": "demo.pcd", "format": "pcd" }
            },
            "objects": [
                {
                    "id": "cuboid-1",
                    "class": { "label": "Транспорт" },
                    "shape": {
                        "type": "cuboid",
                        "cuboid": {
                            "center": { "x": 1.0, "y": 2.0, "z": 3.0 },
                            "size": { "x": 4.0, "y": 2.0, "z": 1.5 },
                            "rotation": {
                                "type": "euler-xyz-radians",
                                "eulerXyz": { "x": 0.0, "y": 0.0, "z": 0.5 }
                            }
                        }
                    }
                }
            ]
        });
        assert!(validate_annotation_document(&document).is_ok());
    }

    #[test]
    fn rejects_missing_or_unknown_format_version() {
        let missing = json!({
            "scene": { "id": "s", "sourcePointCloud": { "relativePath": "s.pcd" } },
            "objects": []
        });
        let unknown = json!({
            "formatVersion": "3.0.0",
            "scene": { "id": "s", "sourcePointCloud": { "relativePath": "s.pcd" } },
            "objects": []
        });

        for document in [&missing, &unknown] {
            let errors = invalid_errors(document);
            assert!(
                errors.iter().any(|error| error.contains("formatVersion")),
                "ошибки должны упоминать formatVersion: {errors:?}"
            );
        }
    }

    #[test]
    fn rejects_additional_root_property() {
        let document = json!({
            "formatVersion": "1.0.0",
            "scene": { "id": "s", "sourcePointCloud": { "relativePath": "s.pcd" } },
            "objects": [],
            "unexpected": true
        });
        let errors = invalid_errors(&document);
        assert!(
            errors.iter().any(|error| error.contains("unexpected")),
            "ошибки должны упоминать лишнее свойство: {errors:?}"
        );
    }

    #[test]
    fn rejects_shape_without_cuboid() {
        let document = json!({
            "formatVersion": "1.0.0",
            "scene": { "id": "s", "sourcePointCloud": { "relativePath": "s.pcd" } },
            "objects": [
                {
                    "id": "obj-1",
                    "class": { "label": "Объект" },
                    "shape": { "type": "cuboid" }
                }
            ]
        });
        let errors = invalid_errors(&document);
        assert!(
            errors
                .iter()
                .any(|error| error.contains("/objects/0/shape")),
            "ошибки должны содержать путь /objects/0/shape: {errors:?}"
        );
    }

    #[test]
    fn rejects_invalid_v2_geometry() {
        let document = json!({
            "formatVersion": "2.0.0",
            "scene": {
                "id": "image.png",
                "sourceImage": { "relativePath": "image.png", "width": 100, "height": 100 }
            },
            "objects": [{
                "id": "obj-1",
                "class": { "label": "Объект" },
                "shape": {
                    "type": "polygon",
                    "polygon": { "points": [{ "x": 0.0, "y": 0.0 }, { "x": 1.0, "y": 1.0 }] }
                }
            }]
        });

        let errors = invalid_errors(&document);
        assert!(
            !errors.is_empty(),
            "polygon с двумя точками должен отклоняться"
        );
    }

    #[test]
    fn rejects_unknown_rotation_type() {
        let document = json!({
            "formatVersion": "1.0.0",
            "scene": { "id": "s", "sourcePointCloud": { "relativePath": "s.pcd" } },
            "objects": [
                {
                    "id": "obj-1",
                    "class": { "label": "Объект" },
                    "shape": {
                        "type": "cuboid",
                        "cuboid": {
                            "center": { "x": 0.0, "y": 0.0, "z": 0.0 },
                            "size": { "x": 1.0, "y": 1.0, "z": 1.0 },
                            "rotation": { "type": "matrix" }
                        }
                    }
                }
            ]
        });
        let errors = invalid_errors(&document);
        assert!(
            !errors.is_empty(),
            "rotation.type вне enum обязан отклоняться"
        );
    }

    #[test]
    fn rejects_empty_scene_id() {
        let document = json!({
            "formatVersion": "1.0.0",
            "scene": { "id": "", "sourcePointCloud": { "relativePath": "s.pcd" } },
            "objects": []
        });
        let errors = invalid_errors(&document);
        assert!(
            errors.iter().any(|error| error.contains("/scene/id")),
            "ошибки должны содержать путь /scene/id: {errors:?}"
        );
    }

    #[test]
    fn message_uses_russian_pluralization_and_error_limit() {
        let many: Vec<String> = (1..=12).map(|i| format!("/p{i} — err {i}")).collect();
        let message = format_validation_error_message(&many);
        assert!(
            message.starts_with("Документ не соответствует схеме аннотаций (12 ошибок)"),
            "{message}"
        );
        assert!(message.contains("\n• /p10 — err 10"), "{message}");
        assert!(!message.contains("/p11"), "{message}");
        assert!(message.contains("\n• … и ещё 2 ошибки"), "{message}");

        let single = format_validation_error_message(&["/ — err".to_string()]);
        assert!(
            single.starts_with("Документ не соответствует схеме аннотаций (1 ошибка)"),
            "{single}"
        );
    }
}
