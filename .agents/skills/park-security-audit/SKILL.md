---
name: park-security-audit
description: Повторяемый security-аудит ПАРК для PR, ветки, релиза и периодической проверки репозитория. Использовать при запросах «проверь безопасность», «security gate», «нет ли секретов в GitHub», перед релизом и при изменениях auth, env, API, зависимостей, Docker или GitHub Actions. Проверяет секреты, уязвимости зависимостей, auth/authz, загрузки, web/API, CI/CD и настройки GitHub без раскрытия секретов.
---

# Security-аудит ПАРК

## Режим и безопасность аудита

- **PR/ветка**: зафиксируй base/head, изучи весь diff и выполни общие проверки плюс профиль затронутых поверхностей.
- **Полный/предрелизный**: проверь всю Git-историю, рабочее дерево, зависимости, CI/release и настройки GitHub на точном commit.
- Работай read-only. Не исправляй находки, не добавляй audit-ignore и не меняй внешние настройки без отдельного запроса.
- Не открывай локальные `.env*` ради содержимого. Не копируй секреты в отчёты, issues, PR, логи или артефакты; используй `--redact`, тип находки, путь и commit.
- Существующий CI — источник обязательных гейтов, но не доказательство безопасности uncommitted-файлов или настроек вне CI.

## 1. Зафиксировать контекст

Прочитай корневой `AGENTS.md`, затронутые `packages/*/AGENTS.md` и актуальные ADR. Для PR получи diff через `gh pr diff <N>`; для ветки сравни с актуальным `origin/main`.

```bash
git status --short --branch
git rev-parse HEAD
git diff --stat origin/main...HEAD
```

Не включай чужие незакоммиченные изменения в вывод о ветке. Отдельно укажи, входили ли они в сканирование.

## 2. Проверить секреты и файлы окружения

Полный аудит всей истории:

```bash
gitleaks git --exit-code 1 --redact --log-opts="--all" .
```

Для PR дополнительно ограничь диапазон ревью (`origin/main..HEAD`), но не заменяй им полный CI-гейт истории:

```bash
gitleaks git --exit-code 1 --redact --log-opts="origin/main..HEAD" .
```

Просканируй отдельно содержимое индекса и рабочие копии изменённых и untracked non-ignored файлов. Индекс может отличаться от рабочей копии. Не запускай `gitleaks dir .` по всему дереву: это включает build-артефакты. Содержимое индекса временно сохраняется с исходными путями в закрытой директории и удаляется при выходе:

```bash
set -euo pipefail
umask 077
tmp_index=$(mktemp -d)
trap 'rm -rf -- "$tmp_index"' EXIT
mkdir -- "$tmp_index/files"
git diff --cached --name-only --diff-filter=ACMR -z > "$tmp_index/staged-list"
{ git diff --name-only --diff-filter=ACMR -z HEAD; git ls-files --others --exclude-standard -z; } > "$tmp_index/work-list"
while IFS= read -r -d '' file; do
  mkdir -p -- "$tmp_index/files/$(dirname -- "$file")"
  git show ":$file" > "$tmp_index/files/$file"
done < "$tmp_index/staged-list"
gitleaks dir --exit-code 1 --redact -- "$tmp_index/files"
while IFS= read -r -d '' file; do
  if [ -f "$file" ]; then
    gitleaks dir --exit-code 1 --redact -- "$file"
  fi
done < "$tmp_index/work-list"
```

Если цикл прерван или какой-то файл пропущен, перечисли непроверенные пути; не выдавай частичный прогон за чистый аудит. Ignored-файлы отдельно проверь правилами ниже: они не должны попасть в commit.

Проверь только имена tracked-файлов, не их содержимое. Единственный разрешённый env-файл — `.env.example`; остальные совпадения требуют ручной классификации:

```bash
git ls-files -- '.env' '.env.*' '**/.env' '**/.env.*' '*.pem' '**/*.pem' '*.key' '**/*.key' '*.p12' '**/*.p12' '*.pfx' '**/*.pfx'
git check-ignore -v .env .env.local .env.production local.env
if git check-ignore -q .env.example; then
  printf '%s\n' '.env.example не должен быть ignored' >&2
  exit 1
fi
```

Проверь также, что `storage/`, `.superpowers/`, `.worktrees/`, `.tools/` и локальные БД не попадают в Git.

При подтверждённом секрете: не повторяй его значение; укажи затронутые commit/пути, немедленную ротацию как отдельное действие и необходимость очистки истории. Удаление из последнего commit не отзывает скомпрометированный секрет.

## 3. Проверить зависимости

```bash
cargo audit
corepack pnpm audit --prod --audit-level=high
corepack pnpm audit --audit-level=high
```

- Сверь исключения `.cargo/audit.toml`: каждое должно иметь актуальное обоснование и доказательство недостижимости; не добавляй ignore ради зелёного результата.
- Для advisory оцени реальную достижимость в собираемом артефакте, но не скрывай найденную уязвимость только на основании названия пакета.
- Проверь, что Dependabot по-прежнему покрывает npm, Cargo и GitHub Actions.
- Если инструмент или advisory DB недоступны, запиши `не проверено`, а не `чисто`.

## 4. Проверить поверхности по diff

### Auth, сессии и авторизация

Каноник: ADR-020/030 и `packages/api/AGENTS.md`.

- Все маршруты, кроме `POST /api/auth/login`, защищены `AuthUser`; owner-only операции используют `RequireOwner`. Сверь фактическую role-модель, не выдумывай новые ownership-правила.
- `park_session`: HttpOnly, SameSite=Strict, Path=/, Secure по умолчанию; `PCA_AUTH_COOKIE_SECURE=false` допустим только для явного HTTP LAN.
- Bearer и `pca.auth.token` не возвращаются; web использует `apiFetch` с `credentials: 'include'`; токены и пароли не попадают во frontend, localStorage, URL или логи.
- Cookie-mutations проверяют Origin по строгому `PCA_CORS_ORIGINS`; auth-ответы имеют `Cache-Control: no-store`; logout сохраняет документированную anonymous-семантику.
- Пароли хэшируются Argon2id, сессии — по SHA-256 токена с TTL и серверной инвалидацией. Проверь отзыв при смене учётных данных и защиту login от перебора; отсутствие требования отличи от подтверждённого дефекта.
- Новые негативные ветки требуют тестов: anonymous, annotator-vs-owner, чужой/отсутствующий Origin, истёкшая/отозванная сессия.

### API, хранение и импорт

- Новые handlers получают авторизацию до побочных эффектов; SQL-параметры не собираются небезопасной строковой интерполяцией.
- `HF_TOKEN` остаётся только в backend Authorization-заголовке. Внешние owner/dataset/path не дают path traversal, SSRF вне разрешённого HF endpoint или запись вне `STORAGE_PATH`.
- Лимиты размера/количества файлов и ошибок сохраняются; частичная запись использует `.part` + atomic rename; отмена/обрыв не оставляет видимый повреждённый файл.
- Ошибки и SSE не раскрывают токены, внутренние пути, SQL или stack traces. Проверь оба backend, если изменён общий repository contract.

### Web

- Нет новых `dangerouslySetInnerHTML`, небезопасного HTML/URL rendering или обхода `apiFetch`.
- Пользовательский ввод и экспорт не интерпретируются как код; скачиваемые имена/URL не создают XSS или открытый redirect.
- Production bundle и source maps не содержат backend-секретов; `VITE_*` считается публичным.

### CI/CD, Docker и релиз

- В `.github/workflows/*.yml` actions закреплены полным commit SHA; permissions минимальны; secrets недоступны недоверенному fork-коду; опасные `pull_request_target`/checkout-сочетания требуют отдельного разбора.
- Gitleaks, `cargo audit`, оба `pnpm audit` остаются жёсткими гейтами. Релизный Trivy сканирует образ по digest и блокирует CRITICAL; гейты нельзя ослаблять.
- Workflow logs, artifacts, Docker layers и GitHub Release не содержат секретов. Проверь новые curl/install-шаги на непinned или непроверенный supply-chain ввод.
- При изменении deployment проверь, что БД, storage и cookie Secure не получают небезопасный публичный дефолт.

## 5. Проверить GitHub-настройки при полном аудите

Используй `gh` только для чтения:

```bash
gh repo view --json nameWithOwner,visibility
gh api repos/{owner}/{repo} --jq '{security_and_analysis: .security_and_analysis, default_branch: .default_branch}'
gh api repos/{owner}/{repo}/vulnerability-alerts
gh api repos/{owner}/{repo}/branches/main/protection
```

- Secret Scanning, push protection, Dependabot alerts и branch protection отмечай как `подтверждено`, `отключено` или `API не подтверждает`; `null`, 403 и 404 не превращай в успешную проверку.
- Не выводи содержимое security alerts. Для открытых alert сообщай только идентификатор, тип, путь/commit и состояние.
- Отсутствие нативной настройки не отменяет результат Gitleaks; оформи его как отдельный защитный пробел с учётом видимости репозитория и прав доступа.

## 6. Сформировать результат

1. **Вердикт**: `GO` только при отсутствии блокирующих Critical/Important; иначе `NO-GO`. Неполный аудит явно помечай `НЕПОЛНЫЙ`.
2. **Находки**: класс, файл:строка/commit, сценарий риска, sanitised-доказательство, рекомендация.
3. **Блокировка**: для PR новые или затронутые изменением Critical/Important блокируют merge; действующий секрет и auth bypass блокируют всегда. Pre-existing Important вне scope заведи отдельной задачей и не приписывай PR. Для релиза любой незакрытый Critical/Important означает `NO-GO`.
4. **Успешно**: перечисли реально выполненные проверки и commit.
5. **Не проверено**: инструменты, настройки и области, которые нельзя подтвердить.

Классы: **Critical** — действующий секрет, auth bypass или практически эксплуатируемая критическая уязвимость; **Important** — риск, который нужно закрыть до затронутого merge или любого релиза; **Minor** — профилактика и defence-in-depth. Не придумывай находки и не объявляй безопасность абсолютной.
