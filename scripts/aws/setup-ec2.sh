#!/usr/bin/env bash
# One-time setup of Quizzie on an AWS EC2 instance (Ubuntu 24.04 LTS, t2.micro / t3.micro free tier).
# Run ON the instance from the unpacked app folder:   sudo bash scripts/aws/setup-ec2.sh
#
# What it does:
#   1. Installs Node.js 22 and Caddy (a web server that gets a free HTTPS certificate automatically)
#   2. Copies the app to /opt/quizzie, installs production dependencies, loads the question bank
#   3. Creates /etc/quizzie.env for secrets (ANTHROPIC_API_KEY): never stored in Git
#   4. Runs Quizzie as a systemd service on port 3000 (restarts on crash and on reboot)
#   5. Puts Caddy in front on ports 80/443 using a free <ip>.sslip.io hostname for HTTPS
set -euo pipefail

APP_DIR=/opt/quizzie
ENV_FILE=/etc/quizzie.env
SRC_DIR="$(cd "$(dirname "$0")/../.." && pwd)"

echo "==> Installing Node.js 22, build tools and Caddy"
apt-get update -y
apt-get install -y curl rsync ca-certificates gnupg build-essential python3 debian-keyring debian-archive-keyring apt-transport-https
if ! command -v node >/dev/null || [[ "$(node -v)" != v22* ]]; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
  apt-get install -y nodejs
fi
if ! command -v caddy >/dev/null; then
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' > /etc/apt/sources.list.d/caddy-stable.list
  apt-get update -y
  apt-get install -y caddy
fi

echo "==> Installing the app in $APP_DIR"
id -u quizzie >/dev/null 2>&1 || useradd --system --home "$APP_DIR" --shell /usr/sbin/nologin quizzie
mkdir -p "$APP_DIR"
rsync -a --delete --exclude node_modules --exclude 'data/*.db*' --exclude .env "$SRC_DIR"/ "$APP_DIR"/
cd "$APP_DIR"
npm ci --omit=dev
chown -R quizzie:quizzie "$APP_DIR"
sudo -u quizzie env DB_FILE="$APP_DIR/data/quizzie.db" node scripts/seed.js --offline

echo "==> Environment file $ENV_FILE (secrets live here, not in Git)"
if [[ ! -f "$ENV_FILE" ]]; then
  cat > "$ENV_FILE" <<'EOF'
NODE_ENV=production
PORT=3000
DB_FILE=/opt/quizzie/data/quizzie.db
TRUST_PROXY=true
COOKIE_SECURE=true
# Paste your Anthropic API key after the = sign, then: sudo systemctl restart quizzie
ANTHROPIC_API_KEY=
EOF
fi
chmod 600 "$ENV_FILE"

echo "==> systemd service"
cat > /etc/systemd/system/quizzie.service <<EOF
[Unit]
Description=Quizzie (ITEC 4020 project)
After=network.target

[Service]
User=quizzie
WorkingDirectory=$APP_DIR
EnvironmentFile=$ENV_FILE
ExecStart=/usr/bin/node src/server.js
Restart=always
RestartSec=3

[Install]
WantedBy=multi-user.target
EOF
systemctl daemon-reload
systemctl enable --now quizzie
systemctl restart quizzie

echo "==> HTTPS with Caddy"
TOKEN=$(curl -s -X PUT "http://169.254.169.254/latest/api/token" -H "X-aws-ec2-metadata-token-ttl-seconds: 60")
PUBLIC_IP=$(curl -s -H "X-aws-ec2-metadata-token: $TOKEN" http://169.254.169.254/latest/meta-data/public-ipv4)
HOST="${PUBLIC_IP//./-}.sslip.io"
cat > /etc/caddy/Caddyfile <<EOF
$HOST {
  encode gzip
  reverse_proxy localhost:3000
}
EOF
systemctl reload caddy || systemctl restart caddy

echo
echo "Done. Quizzie should be live at: https://$HOST"
echo "Health check: curl https://$HOST/api/health"
echo "To enable the AI coach: sudo nano $ENV_FILE  (set ANTHROPIC_API_KEY), then sudo systemctl restart quizzie"
