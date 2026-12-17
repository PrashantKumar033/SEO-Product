#!/bin/sh
set -eu
umask 077
: "PGHOST:?Required}" "PGUSER:?Required}" "PGDATABASE:?Required}" "PGPASSWORD:?Inject through secrets}" "BACKUP_DIR:?Required}"
mkdir -p "$BACKUP_DIR"
backup_file="$BACKUP_DIR/expert-$(date -u +%Y%m%dT%H%M%SZ).dump"
test ! -e "$backup_file"
pg_dump --format=custom --no-owner --no-acl --file="$backup_file.partial"
pg_restore --list "$backup_file.partial" > /dev/null
mv "$backup_file.partial" "$backup_file"
sha256sum "$backup_file" > "$backup_file.sha256"
printf '%s\n' 'PostgreSQL backup created and archive inventory validated. Rehearse a restore before relying on this backup.'
