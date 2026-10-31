#!/bin/sh
# Гард деструктивных операций: требует подтверждения (AGENTS.md «Безопасность агентных действий»).
# Поддержка: curl/wget, git push, docker login не трогаем; блокируем rm -rf на storage и т.п. — нет, спрашиваем.
input=$(cat)
cmd=$(printf '%s' "$input" | grep -o '"command"[[:space:]]*:[[:space:]]*"[^"]*"' | head -n 1 | sed 's/.*"command"[[:space:]]*:[[:space:]]*"//; s/"$//')

# Если команда не извлечена — пропускаем (fail open; парсинг не должен блокировать работу).
[ -z "$cmd" ] && { echo '{ "permission": "allow" }'; exit 0; }

case "$cmd" in
  *"git reset --hard"*|*"git clean -fd"*|*"rm -rf"*|*"drop table"*|*"DROP TABLE"*|*"storage/"*)
    printf '%s\n' '{
  "permission": "ask",
  "user_message": "Деструктивная операция. По AGENTS.md требуется явное подтверждение пользователя (удаление данных storage, git reset --hard, git clean -fd и т.п.).",
  "agent_message": "Хук пометил команду как деструктивную — запрошено подтверждение."
}'
    exit 0
    ;;
esac

echo '{ "permission": "allow" }'
exit 0
