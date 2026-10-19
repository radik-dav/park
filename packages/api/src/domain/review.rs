use serde::{Deserialize, Serialize};

/// Статус разметки сцены (issue #59): `draft` → `in_review` → `approved`;
/// отклонение и переоткрытие возвращают в `draft`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SceneStatus {
    Draft,
    InReview,
    Approved,
}

impl SceneStatus {
    pub fn as_str(self) -> &'static str {
        match self {
            SceneStatus::Draft => "draft",
            SceneStatus::InReview => "in_review",
            SceneStatus::Approved => "approved",
        }
    }

    pub fn parse(value: &str) -> Option<Self> {
        match value {
            "draft" => Some(SceneStatus::Draft),
            "in_review" => Some(SceneStatus::InReview),
            "approved" => Some(SceneStatus::Approved),
            _ => None,
        }
    }

    /// Граф переходов (спека 2026-10-19-review-workflow-design.md §3):
    /// любые, кроме перехода «в себя» и `approved → in_review`.
    /// Права по ролям проверяет handler, здесь — только чистый граф.
    pub fn can_transition(from: Self, to: Self) -> bool {
        from != to && !(from == SceneStatus::Approved && to == SceneStatus::InReview)
    }
}

/// Актор события смены статуса (None — системное событие CLI-импорта).
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct ReviewEventActor {
    pub id: i64,
    pub username: String,
}

/// Событие смены статуса сцены для `GET /api/scenes/{id}/review-events`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReviewEvent {
    pub id: i64,
    pub from_status: Option<SceneStatus>,
    pub to_status: SceneStatus,
    pub actor: Option<ReviewEventActor>,
    pub comment: Option<String>,
    /// true — автосброс в draft при правке не-draft сцены (не действие пользователя).
    pub auto: bool,
    pub created_at: String,
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used, clippy::expect_used)]

    use super::*;

    #[test]
    fn status_parse_roundtrip() {
        for status in [
            SceneStatus::Draft,
            SceneStatus::InReview,
            SceneStatus::Approved,
        ] {
            assert_eq!(SceneStatus::parse(status.as_str()), Some(status));
        }
        assert_eq!(SceneStatus::parse("InReview"), None, "только snake_case");
        assert_eq!(SceneStatus::parse("garbage"), None);
    }

    #[test]
    fn transition_graph() {
        let allowed = [
            (SceneStatus::Draft, SceneStatus::InReview),
            (SceneStatus::Draft, SceneStatus::Approved),
            (SceneStatus::InReview, SceneStatus::Approved),
            (SceneStatus::InReview, SceneStatus::Draft),
            (SceneStatus::Approved, SceneStatus::Draft),
        ];
        for (from, to) in allowed {
            assert!(SceneStatus::can_transition(from, to), "{from:?} → {to:?}");
        }

        let forbidden = [
            (SceneStatus::Draft, SceneStatus::Draft),
            (SceneStatus::InReview, SceneStatus::InReview),
            (SceneStatus::Approved, SceneStatus::Approved),
            (SceneStatus::Approved, SceneStatus::InReview),
        ];
        for (from, to) in forbidden {
            assert!(!SceneStatus::can_transition(from, to), "{from:?} → {to:?}");
        }
    }
}
