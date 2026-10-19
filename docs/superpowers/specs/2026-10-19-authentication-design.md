# Дизайн: аутентификация и аккаунты (issue #58)

**Status:** Approved
**Date:** 2026-10-19

## Контекст

Инструмент self-hosted; сейчас API и UI открыты всем, кто достучался до порта.
M10 делает систему multi-user: нужна авторизация (сессии/токены), роли
owner/annotator, аннотации с автором (`metadata.annotator` уже есть в схеме v1,
веб его не заполняет). CQRS упомянут в issue «по необходимости».

Backend: axum 0.8, слои domain/application/infrastructure, порт
`AnnotationRepository`, SQLite (sqlx, миграции в `packages/api/migrations/`).
Web: 5 разрозненных `fetch`-call-сайтов (`features/*/api/*-api.ts`), общего
клиента нет. Dev: UI на :5173, API на :8080 (CORS-прокси нет, CORS allowlist).

## Решения

### 1. Механизм — локальные аккаунты + Bearer-сессии (вариант A)

- Таблицы `users` (id, username UNIQUE, password_hash, role, created_at) и
  `sessions` (token_sha256 PK, user_id FK, expires_at) — миграция sqlx.
- Пароль: **argon2id** (crate `argon2`), соль per-user, параметры по умолчанию
  OWASP (m=19 MiB, t=2, p=1).
- Токен сессии: 32 случайных байта, base64url; в БД — только SHA-256 хеш;
  TTL 30 дней (sliding не делаем, expiry фиксированный от выдачи).
- Клиент шлёт `Authorization: Bearer <token>`; серверный extractor `AuthUser`
  (FromRequestParts) валидирует токен и грузит пользователя. Все `/api/*`,
  кроме `POST /api/auth/login`, требуют авторизации; 401 — JSON-ошибка.
- Bootstrap: при пустой таблице users owner создаётся из env
  `PCA_OWNER_USERNAME` (default `owner`) / `PCA_OWNER_PASSWORD`; если пароль
  не задан — генерируется и **печатается в лог один раз**.
- Endpoints: `POST /api/auth/login` {username, password} → {token, user};
  `POST /api/auth/logout`; `GET /api/auth/me`; `GET/POST /api/users`
  (только owner). Смены пароля пока нет (owner пересоздаёт пользователя).

**Шов под OIDC (продуктовая перспектива, не реализуем сейчас):**

- `users.password_hash` — **nullable**, `users.external_subject` TEXT UNIQUE
  NULL — OIDC-пользователь позже получит `external_subject = iss + ":" + sub`,
  `password_hash = NULL`; локальный логин проверяет только строки с хешем.
- Сессионный токен — **свой**, не внешний access_token: OIDC-поток позже
  обменивает code → identity → выдаёт нашу же сессию. Extractor `AuthUser`
  и все protected endpoints не меняются.
- Логин-эндпоинт один (`/api/auth/login`), OIDC добавит `/api/auth/oidc/start`
  + callback рядом — роутинг и UI (кнопка «Войти через SSO») расширяются без
  переделки модели.

Отклонено сейчас (но предусмотрено выше): OIDC/OAuth как единственный
механизм — внешняя зависимость на старте; HTTP Basic с общим паролем из env
(нет per-user авторства — ломает AC «аннотации с автором»).

### 2. Перенос токена — Bearer + localStorage (вариант A)

- SPA в dev на другом порту: cookie подход потребовал бы proxy + CSRF-защиту;
  Bearer проще и не подвержен CSRF по построению.
- Токен в localStorage (`pca.auth.token`), auth-стор в `features/auth`.

Отклонено: HttpOnly cookie + SameSite=Strict — безопаснее против XSS-угона,
но требует same-origin и CSRF-токенов; для self-hosted MVP — оверкилл.
Риск XSS-угона принимаем (React экранирует, dangerouslySetInnerHTML нет).

### 3. Роли — минимум по issue (вариант A)

- `owner`: всё + `GET/POST /api/users`. `annotator`: всё остальное
  (аннотации, классы, сцены, ревизии, HF-импорт).
- Per-scene ACL не делаем — преждевременно (single-team инструмент).

### 4. Автор аннотаций — серверный, не доверяем клиенту

- `save_annotations` перезаписывает `metadata.annotator = auth_user.username`
  до валидации/сохранения (схема: строка, опционально — подстановка валидна).
- Экспорт в UI подставляет текущего пользователя из auth-стора в
  `metadata.annotator` (mapToAnnotationV1), чтобы локальный файл совпадал с
  серверным.

### 5. UI — экран логина

- `features/auth`: стор {token, user, status}, `login/logout`, экран
  `LoginView` (app-view-store += 'login'); при старте `GET /api/auth/me` с
  сохранённым токеном: 200 → editor, 401 → login.
- `shared/api/api-client.ts`: fetch-обёртка (baseUrl, Authorization header,
  401 → logout + редирект на login); 5 существующих call-сайтов переводятся
  на неё.

### 6. CQRS — не нужен (фиксируем в ADR)

Командная и query-стороны тривиальны и делят один репозиторий; разделение
добавит слои без выигрыша на текущем масштабе. Порт `AnnotationRepository`
уже даёт точку расширения.

## Consequences (ожидаемые)

- ✅ API и UI закрыты без авторизации (AC 1); авторство — серверное (AC 2).
- ✅ ADR-020 фиксирует выбор механизма (AC 3).
- ⚠️ Токен в localStorage уязвим при XSS — принятый риск MVP, см. ADR.
- ⚠️ Существующие развёртывания: после обновления API закрыт — нужен
  bootstrap-пароль owner (лог при первом старте).
