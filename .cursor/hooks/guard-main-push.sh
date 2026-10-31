#!/bin/sh
# Гард прямого push в main: код в ПАРК идёт только через PR (AGENTS.md «Workflow репозитория»).
input=$(cat)
cmd=$(printf '%s' "$input" | grep -o '"command"[[:space:]]*:[[:space:]]*"[^"]*"' | head -n 1 | sed 's/.*"command"[[:space:]]*:[[:space:]]*"//; s/"$//')

[ -z "$cmd" ] && { echo '{ "permission": "allow" }'; exit 0; }

case "$cmd" in
  *"git push"*"main"*|*"git push origin main"*)
    # push --delete тега/ветки в main-контексте тоже перехватывается — это нормально, пусть спросит.
    printf '%s\n' '{
  "permission": "ask",
  "user_message": "Похоже на прямой push в main. В ПАРК код идёт через PR, прямые коммиты в main — только docs-правки. Подтвердите, если это осознанный docs-коммит.",
  "agent_message": "Хук пометил push в main — запрошено подтверждение."
}'
    exit 0
    ;;
esac

echo '{ "permission": "allow" }'
exit 0
