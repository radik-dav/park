//! Справочник классов аннотаций (issue #53).
//! id — стабильный slug (`car`, `pedestrian`), на него ссылаются документы v1;
//! label/color редактируемы, id неизменяем.

use serde::{Deserialize, Serialize};

/// Класс аннотации с цветом (строка `class_definitions`, ответ `GET /api/classes`).
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ClassDefinition {
    pub id: String,
    pub label: String,
    pub color: String,
}

/// Тело `POST /api/classes`: id опционален — генерируется из label.
#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NewClassDefinition {
    pub id: Option<String>,
    pub label: String,
    pub color: String,
}

/// Тело `PUT /api/classes/{id}`: slug неизменяем, правятся label/color.
#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateClassDefinition {
    pub label: String,
    pub color: String,
}

/// Ошибка валидации полей класса (маппится в 422).
#[derive(Debug, thiserror::Error, PartialEq, Eq)]
pub enum ClassValidationError {
    #[error("Название класса не должно быть пустым")]
    EmptyLabel,
    #[error("id класса: строчные латинские буквы, цифры и дефис, начиная с буквы или цифры")]
    InvalidId,
    #[error("Цвет класса должен быть в формате #RRGGBB")]
    InvalidColor,
}

/// Проверяет slug: `^[a-z0-9][a-z0-9-]*$`, до 64 символов.
pub fn is_valid_class_id(id: &str) -> bool {
    let mut chars = id.chars();
    let Some(first) = chars.next() else {
        return false;
    };
    if !first.is_ascii_lowercase() && !first.is_ascii_digit() {
        return false;
    }
    id.len() <= 64 && chars.all(|ch| ch.is_ascii_lowercase() || ch.is_ascii_digit() || ch == '-')
}

/// Проверяет цвет: `^#[0-9a-fA-F]{6}$`.
pub fn is_valid_class_color(color: &str) -> bool {
    let Some(hex) = color.strip_prefix('#') else {
        return false;
    };
    hex.len() == 6 && hex.chars().all(|ch| ch.is_ascii_hexdigit())
}

/// Проверяет label: непустой после trim, до 100 символов.
pub fn is_valid_class_label(label: &str) -> bool {
    !label.trim().is_empty() && label.chars().count() <= 100
}

/// label → slug: ascii lower, остальное → `-`, схлопывание повторов.
/// `None`, если после нормализации нет ни одной буквы/цифры (например, чистая кириллица).
pub fn slugify_label(label: &str) -> Option<String> {
    let mut slug = String::with_capacity(label.len());
    let mut last_dash = true; // не даём slug начаться с дефиса
    for ch in label.trim().chars() {
        if ch.is_ascii_alphanumeric() {
            slug.push(ch.to_ascii_lowercase());
            last_dash = false;
        } else if !last_dash {
            slug.push('-');
            last_dash = true;
        }
    }
    while slug.ends_with('-') {
        slug.pop();
    }
    if slug.is_empty() || slug.len() > 64 {
        return None;
    }
    Some(slug)
}

/// Генерирует id из label; если slugify не сработал (кириллица и т.п.) — `class-{uuid8}`.
pub fn generate_class_id(label: &str) -> String {
    slugify_label(label).unwrap_or_else(|| {
        let short = &uuid::Uuid::new_v4().simple().to_string()[..8];
        format!("class-{short}")
    })
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used, clippy::expect_used)]

    use super::*;

    #[test]
    fn validates_class_id() {
        assert!(is_valid_class_id("car"));
        assert!(is_valid_class_id("my-class-2"));
        assert!(!is_valid_class_id(""));
        assert!(!is_valid_class_id("Car"));
        assert!(!is_valid_class_id("-car"));
        assert!(!is_valid_class_id("car class"));
        assert!(!is_valid_class_id("авто"));
        assert!(!is_valid_class_id(&"a".repeat(65)));
    }

    #[test]
    fn validates_class_color() {
        assert!(is_valid_class_color("#3b82f6"));
        assert!(is_valid_class_color("#ABCDEF"));
        assert!(!is_valid_class_color("3b82f6"));
        assert!(!is_valid_class_color("#3b82f"));
        assert!(!is_valid_class_color("#3b82f6ff"));
        assert!(!is_valid_class_color("#zzzzzz"));
    }

    #[test]
    fn validates_class_label() {
        assert!(is_valid_class_label("Автомобиль"));
        assert!(!is_valid_class_label("   "));
        assert!(!is_valid_class_label(&"я".repeat(101)));
    }

    #[test]
    fn slugifies_label() {
        assert_eq!(slugify_label("Car"), Some("car".to_string()));
        assert_eq!(slugify_label("My Class 2"), Some("my-class-2".to_string()));
        assert_eq!(
            slugify_label("  --weird__name--  "),
            Some("weird-name".to_string())
        );
        assert_eq!(slugify_label("Автомобиль"), None);
        assert_eq!(slugify_label("!!!"), None);
    }

    #[test]
    fn generates_id_with_uuid_fallback() {
        assert_eq!(generate_class_id("Truck"), "truck");
        let generated = generate_class_id("Автомобиль");
        assert!(generated.starts_with("class-"));
        assert_eq!(generated.len(), "class-".len() + 8);
        assert!(is_valid_class_id(&generated));
    }
}
