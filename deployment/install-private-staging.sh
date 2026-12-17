#!/usr/bin/env bash
# Opt-in, isolated staging only. Run on Ubuntu as root AFTER local tests.
# Does not configure Nginx, public domains, global Node, or existing PM2 services.
set -euo pipefail
umask 027
[[ $EUID == 0 ]] || { echo 'Run as root for the isolated service setup.' >&2; exit 1; }
[[ $# == 1 && $1 == /* && -x $1 ]] || { echo 'Usage: sudo bash deployment/install-private-staging.sh /absolute/path/to/node22-or-newer' >&2; exit 1; }
NODE_BIN=$(readlink -f "$1")
"$NODE_BIN" -e 'const [a,b]=process.versions.node.split(".").map(Number);if(a<22||(a===22&&b<13))process.exit(1);require("node:sqlite");' || { echo 'Node 22.13+ with node:sqlite required' >&2; exit 1; }
command -v systemctl >/dev/null; command -v python3 >/dev/null; command -v ss >/dev/null; command -v curl >/dev/null
python3 -c 'import sys;assert sys.version_info>=(3,10)'
BASE=/var/www/itsoftexpert-search-intelligence-staging-v040
SERVICE=itsoftexpert-search-intelligence-staging-v040
ACCOUNT=expertsearchstage
PORT=4387
SOURCE=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
[[ -f $SOURCE/src/server.mjs && -f $SOURCE/package.json ]] || exit 1
[[ ! -e $BASE && ! -L $BASE && ! -e /etc/systemd/system/$SERVICE.service && ! -L /etc/systemd/system/$SERVICE.service ]] || { echo 'Destination or service already exists; refusing overwrite.' >&2; exit 1; }
if getent passwd "$ACCOUNT" >/dev/null || getent group "$ACCOUNT" >/dev/null; then echo 'Service account/group already exists; refusing to reuse.' >&2; exit 1; fi
[[ -z $(ss -H -ltn "sport = :$PORT") ]] || { echo 'Port 4387 occupied. Stop here, not the other service.' >&2; exit 1; }
# Existing VPS has high memory pressure. Fail early rather than force changes.
AVAILABLE_KB=$(awk '/^MemAvailable:/{print $2}' /proc/meminfo)
[[ $AVAILABLE_KB -ge 1048576 ]] || { echo 'Less than 1 GiB available RAM. Do not deploy on this server yet.' >&2; exit 1; }
read -r -p "Create NEW private staging service at $BASE? Type PRIVATE-STAGING: " confirm
[[ $confirm == PRIVATE-STAGING ]] || { echo 'Cancelled'; exit 1; }
useradd --system --user-group --home-dir "$BASE" --shell /usr/sbin/nologin "$ACCOUNT"
install -d -m 0750 -o root -g "$ACCOUNT" "$BASE" "$BASE/runtime"
install -d -m 0700 -o "$ACCOUNT" -g "$ACCOUNT" "$BASE/data"
# Only trusted application source files. No copying local secrets/data or prior databases.
for item in src engines public scripts tests docs package.json package-lock.json README.md .env.example; do
 cp -R -- "$SOURCE/$item" "$BASE/"
done
chown -R root:"$ACCOUNT" "$BASE/src" "$BASE/engines" "$BASE/public" "$BASE/scripts" "$BASE/tests" "$BASE/docs"
chmod -R u=rwX,g=rX,o= "$BASE/src" "$BASE/engines" "$BASE/public" "$BASE/scripts" "$BASE/tests" "$BASE/docs"
install -m 0755 -o root -g root "$NODE_BIN" "$BASE/runtime/node"
install -m 0640 -o root -g "$ACCOUNT" "$SOURCE/.env.example" "$BASE/.env"
# The explicit service environment overrides conflicting .env values in Node.
cat > /etc/systemd/system/$SERVICE.service <<UNIT
[Unit]
Description=iTSoftExpert Search Intelligence PRIVATE staging only
After=network-online.target
[Service]
Type=simple
User=$ACCOUNT
Group=$ACCOUNT
WorkingDirectory=$BASE
Environment=NODE_ENV=development
Environment=PORT=$PORT
Environment=DATA_DIR=$BASE/data
Environment=ALLOW_PAID_AI=false
Environment=ENABLE_GEMINI_GROUNDING=false
Environment=PYTHON_BIN=/usr/bin/python3
ExecStart=$BASE/runtime/node --env-file-if-exists=.env src/server.mjs
Restart=on-failure
RestartSec=5
UMask=0077
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=strict
ProtectHome=true
ReadWritePaths=$BASE/data
MemoryMax=384M
CPUQuota=50%
TasksMax=48
LimitNOFILE=1024
[Install]
WantedBy=multi-user.target
UNIT
systemctl daemon-reload
# Deliberately not enabled at boot until staging acceptance.
systemctl start "$SERVICE"
if ! curl --silent --fail --retry 8 --retry-connrefused --retry-delay 1 --max-time 3 "http://127.0.0.1:$PORT/health"; then
 systemctl stop "$SERVICE"; echo 'New service stopped; inspect journalctl. Existing applications untouched.' >&2; exit 1
fi
printf '\nPrivate staging running. Access using SSH tunnel, NOT public proxy.\n'
printf 'ssh -N -L 4387:127.0.0.1:4387 root@YOUR_VPS_IP\n'
printf 'Then visit http://127.0.0.1:4387/audit or /visibility.\n'
printf 'Stop only new service: systemctl stop %s\n' "$SERVICE"
