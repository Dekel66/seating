#!/bin/sh
# רץ בכל פריסה: כותב מזהה גרסה חדש, והאפליקציה הפתוחה אצל המשתמשים מזהה אותו ומתרעננת לבד
V="${CF_PAGES_COMMIT_SHA:-${GITHUB_SHA:-$(date +%s)}}"
printf '{"v":"%s"}\n' "$V" > public/version.json
echo "version $V"
