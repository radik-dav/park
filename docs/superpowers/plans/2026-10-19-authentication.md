# План: аутентификация и аккаунты (issue #58)

**Spec:** `docs/superpowers/specs/2026-10-19-authentication-design.md` (Approved, A/A/A/A + шов OIDC)
**Date:** 2026-10-19

## Task 1 — API: миграция и порт пользователей

- Миграция `packages/api/migrations/NNNN_users_sessions.sql`:
  `users` (id INTEGER PK, username TEXT UNIQUE NOT NULL,
  password_hash TEXT NULL — шов OIDC, external_subject TEXT UNIQUE NULL,
  role TEXT CHECK IN ('owner','annotator'), created_at TEXT);
  `sessions` (token_sha256 TEXT PK, user_id INTEGER NOT NULL REFERENCES
  users ON DELETE CASCADE, expires_at TEXT NOT NULL).
- `domain/user.rs`: `User { id, username, role }`, `Role { Owner, Annotator }`
  (serde, Display/parse).
- `application/auth.rs`: трейт-порт `AuthRepository` (async_trait):
  `count_users`, `create_user`, `find_user_with_hash(username)`,
  `insert_session(token_hash, user_id, expires_at)`,
  `find_session_user(token_hash)` (None при истёкшей), `delete_session`,
  `list_users`. Реализация в `infrastructure/sqlite.rs` (та же структура).
- Юниты репозитория (sqlite in-memory): bootstrap-пустота, дубликат username,
  сессия живёт/истекла/удалена, внешний пользователь без хеша не логинится.

## Task 2 — API: auth-сервис, хендлеры, extractor

- `application/auth.rs`: `verify_password(hash, password)` (argon2id),
  `hash_password`, `issue_token()` (32 байта, base64url), `sha256_hex`.
- `api/handlers/auth.rs`: `POST /api/auth/login` (200 {token, user} /
  401 «Неверное имя пользователя или пароль»), `POST /api/auth/logout`,
  `GET /api/auth/me`; `GET/POST /api/users` — owner-only (403 «Только owner»).
- `api/auth_extractor.rs`: `AuthUser { user: User }` — `FromRequestParts`,
  Bearer-парсинг, sha256, repo-lookup; 401 JSON-ошибка.
- Роутер: extractor на всех существующих хендлерах (добавить аргументом —
  защита по построению); login — единственный открытый.
- `save_annotations`: `document.metadata.annotator = auth_user.username`
  до валидации.
- Интеграционные тесты (tower::ServiceExt oneshot, как существующие):
  401 без токена на /api/annotations; login ok/bad; me; users owner-only;
  save проставляет annotator; logout инвалидирует.

## Task 3 — API: bootstrap owner

- `lib.rs build_app`: если `count_users == 0` — создать owner из
  `PCA_OWNER_USERNAME`/`PCA_OWNER_PASSWORD`; пароль не задан → сгенерировать,
  `tracing::warn!` напечатать один раз («Bootstrap owner password: ...»).
- `main.rs`: проброс env (без изменений сигнатуры наружу).

## Task 4 — Web: api-client + features/auth

- `shared/api/api-client.ts`: `apiFetch(path, init)` — baseUrl, Authorization
  из auth-стора, 401 → `useAuthStore.logout()`; экспорт `ApiError`.
- `features/auth/`: `model/use-auth-store.ts` {token (localStorage
  `pca.auth.token`), user, status: 'checking'|'anonymous'|'authenticated'},
  `api/auth-api.ts` (login/logout/me), `ui/login-view.tsx` (форма, RU-тексты,
  ошибка 401 «Неверное имя пользователя или пароль»).
- `shared/model/app-view-store.ts`: view += 'login'; main.tsx: при старте
  token? me() → authenticated/editor : login; App рендерит LoginView при
  view='login'.
- Перевод 5 call-сайтов (`annotation-api`, `classes-api`, `scenes-api`,
  `scene-cloud-api`, `huggingface-api`) на apiFetch.
- Тесты: auth-store (login/logout/persist), api-client (header, 401→logout),
  login-view (submit, ошибка), обновить существующие тесты api-модулей.

## Task 5 — Web: annotator в экспорте

- `mapToAnnotationV1`: `metadata.annotator = useAuthStore.getState().user?.username`
  (undefined → поле не пишем). Тест.

## Task 6 — e2e под auth

- e2e теперь стартует на экране логина: playwright webServer для API с
  временный пароль из E2E runner (обновлено security gate); в critical-path добавить шаг
  логина через UI перед импортом сцены.

## Task 7 — доки и ADR

- ADR-020 (механизм, Bearer+localStorage, роли, серверный annotator,
  шов OIDC, отказ от CQRS).
- README: раздел «Аутентификация» (env bootstrap, логин, роли).
- `AGENTS.md` (root), `packages/api/AGENTS.md`, `packages/web/AGENTS.md`:
  auth-слой, apiFetch, защищённые endpoints.

## Task 8 — проверки и PR

- `corepack pnpm agent:check`, `E2E_PORT=5174 corepack pnpm -F web test:e2e`.
- Коммиты по задачам `#58 api:` / `#58 web:` / `#58 docs:`; push;
  PR `feat: аутентификация и аккаунты (#58)`, `Closes #58`; CI; мерж по команде.
