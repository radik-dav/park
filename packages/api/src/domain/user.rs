use serde::{Deserialize, Serialize};

/// Роль пользователя (issue #58): owner управляет аккаунтами, annotator — разметка.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Role {
    Owner,
    Annotator,
}

impl Role {
    pub fn as_str(self) -> &'static str {
        match self {
            Role::Owner => "owner",
            Role::Annotator => "annotator",
        }
    }

    pub fn parse(value: &str) -> Option<Self> {
        match value {
            "owner" => Some(Role::Owner),
            "annotator" => Some(Role::Annotator),
            _ => None,
        }
    }
}

/// Пользователь системы (без секретов — хеш пароля не покидает application-слой).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct User {
    pub id: i64,
    pub username: String,
    pub role: Role,
}
