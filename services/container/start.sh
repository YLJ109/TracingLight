#!/bin/sh
set -eu
: "${JWT_SECRET:?Set JWT_SECRET in the container environment}"
if [ ! -s "$DATABASE_PATH" ]; then
  case "${TL_BOOTSTRAP_MODE:-demo}" in
    demo) node --import tsx src/storage/database/seed.ts --scenarios --output "$DATABASE_PATH" --if-missing --env-only ;;
    empty)
      if [ -e "$DATABASE_PATH" ]; then
        echo "Empty bootstrap requires a new database path." >&2
        exit 1
      fi
      temporary="$(mktemp -d "$(dirname "$DATABASE_PATH")/.bootstrap.XXXXXX")"
      trap 'rm -f "$temporary/initial.db"; rmdir "$temporary"' EXIT
      DATABASE_PATH="$temporary/inactive.db" node --import tsx src/storage/database/empty.ts "$temporary/initial.db" --admin
      ln "$temporary/initial.db" "$DATABASE_PATH"
      rm "$temporary/initial.db"
      rmdir "$temporary"
      trap - EXIT
      ;;
    existing) echo "Restore a database before starting in existing mode." >&2; exit 1 ;;
    *) echo "Unsupported TL_BOOTSTRAP_MODE." >&2; exit 1 ;;
  esac
fi
unset TL_ADMIN_PASSWORD
exec node --import tsx src/server.ts
