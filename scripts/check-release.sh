#!/usr/bin/env bash
set -euo pipefail

node --test scripts/profile/metrics.test.mjs

# Never reset or stop the developer's stack. Each run owns a new project.
workdir=$(mktemp -d)
project="release-$(basename "$workdir" | tr -cd '[:alnum:]' | tr '[:upper:]' '[:lower:]')"
mkdir "$workdir/supabase"
cp -R supabase/{templates,migrations} "$workdir/supabase/"
# Keep the app origin used by the email templates. Give the disposable stack
# its own ports and enough local Auth capacity for the entire suite.
export SUPABASE_AUTH_EXTERNAL_GOOGLE_CLIENT_ID=release-test.apps.googleusercontent.com
export SUPABASE_AUTH_EXTERNAL_GOOGLE_SECRET=release-test
sed -e '/"before_user_created": {/,/}/s/"enabled": false/"enabled": true/' \
    -e '/"google": {/,/}/s/"enabled": false/"enabled": true/' \
    -e "s/\"grocery-pwa\"/\"$project\"/" \
    -e 's/: 5432/: 5532/g' \
    -e 's/"email_sent": 2,/"email_sent": 100,/' \
    -e 's/"sign_in_sign_ups": 30,/"sign_in_sign_ups": 200,/' \
    supabase/config.jsonc > "$workdir/supabase/config.jsonc"
if [[ ${PROFILE_AUTHORIZATION:-} == 1 ]]; then
  sed 's/"jwt_expiry": 3600,/"jwt_expiry": 120,/' "$workdir/supabase/config.jsonc" > "$workdir/short.jsonc"
  mv "$workdir/short.jsonc" "$workdir/supabase/config.jsonc"
  export PROFILE_NAVIGATION=1
fi
grep -q "\"project_id\": \"$project\"" "$workdir/supabase/config.jsonc"

cli="$PWD/node_modules/.bin/supabase"
cleanup() {
  if [[ -n ${server:-} ]]; then kill "$server" 2>/dev/null || true; fi
  "$cli" stop --workdir "$workdir" --no-backup
  rm -rf "$workdir"
}
trap cleanup EXIT
"$cli" start --workdir "$workdir" -x realtime,storage-api,imgproxy,postgres-meta,studio,edge-runtime,logflare,vector,supavisor > /dev/null
"$cli" status --workdir "$workdir" -o env > "$workdir/local.env"
source "$workdir/local.env"
export NEXT_PUBLIC_SUPABASE_URL="${API_URL:?}" NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY="${PUBLISHABLE_KEY:?}"
export SUPABASE_SECRET_KEY="${SECRET_KEY:?}"
export SUPABASE_TEST_URL="$API_URL" SUPABASE_TEST_KEY="$PUBLISHABLE_KEY" SUPABASE_TEST_ADMIN_KEY="$SECRET_KEY"
export MAILPIT_TEST_URL="${MAILPIT_URL:?}" APP_TEST_URL=http://127.0.0.1:3000

for test_sql in supabase/tests/*.sql; do
  docker exec -i "supabase_db_$project" psql -U supabase_admin -d postgres -v ON_ERROR_STOP=1 < "$test_sql"
done

# Only these two synthetic public signups should pass the pilot hook.
export TEST_PILOT_ID="$project"
docker exec -i "supabase_db_$project" psql -U postgres -v ON_ERROR_STOP=1 \
  -c "insert into private.pilot_signup_emails values ('confirm-$project@example.com'), ('unconfirmed-$project@example.com')"
export GOOGLE_AUTH_ORIGIN=''
if [[ ${PROFILE_PREFETCH:-} == 1 || ${PROFILE_INTERACTIONS:-} == 1 || ${PROFILE_ACTIONS:-} == 1 ]]; then export PROFILE_NAVIGATION=1; fi
npm run build -- "$@"
if [[ ${PROFILE_DASHBOARD:-} == 1 || ${PROFILE_SAVES:-} == 1 || ${PROFILE_NAVIGATION:-} == 1 ]]; then
  export PROFILE_FILE="$workdir/timings"
  PROFILE_START=$(node -p "Date.now()")
  export PROFILE_START
  if [[ ${PROFILE_NAVIGATION:-} == 1 ]]; then export NEXT_OTEL_VERBOSE=1; fi
  node --import ./scripts/profile/server.mjs node_modules/.bin/next start -H 127.0.0.1 -p 3000 &
else
  node_modules/.bin/next start -H 127.0.0.1 -p 3000 &
fi
server=$!
wait_for_login() {
  for attempt in {1..60}; do
    kill -0 "$server"
    if curl -fs --max-time 3 "$APP_TEST_URL/login" > /dev/null; then return; fi
    sleep 1
  done
  echo "Timed out waiting for $APP_TEST_URL/login" >&2
  return 1
}
wait_for_login
if [[ ${PROFILE_AUTHORIZATION:-} == 1 ]]; then
  docker exec -i "supabase_db_$project" psql -U supabase_admin -d postgres -v ON_ERROR_STOP=1 < scripts/profile/enforcement.sql
  node scripts/profile/authorization.mjs
  exit
elif [[ ${PROFILE_ACTIONS:-} == 1 ]]; then
  node scripts/profile/actions.mjs
  exit
elif [[ ${PROFILE_INTERACTIONS:-} == 1 ]]; then
  node scripts/profile/interactions.mjs
  exit
elif [[ ${PROFILE_DASHBOARD:-} == 1 ]]; then
  node scripts/profile/dashboard.mjs
  exit
elif [[ ${PROFILE_SAVES:-} == 1 ]]; then
  node scripts/profile/saves.mjs
  exit
elif [[ ${PROFILE_PREFETCH:-} == 1 ]]; then
  node scripts/profile/prefetch.mjs
  exit
elif [[ ${PROFILE_NAVIGATION:-} == 1 ]]; then
  node scripts/profile/navigation.mjs
  exit
fi
node --test supabase/tests/google.test.mjs
kill "$server"
wait "$server" || true
export GOOGLE_AUTH_ORIGIN="$APP_TEST_URL"
node_modules/.bin/next start -H 127.0.0.1 -p 3000 &
server=$!
wait_for_login
node --test --test-concurrency=1 supabase/tests/*.test.mjs
