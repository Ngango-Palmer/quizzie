#!/usr/bin/env bash
# Deploy the current Git commit from your laptop to the EC2 instance.
#   bash scripts/aws/deploy.sh <ec2-public-ip> <path-to-key.pem>
# First run installs everything (setup-ec2.sh). Later runs update the code and restart the service.
set -euo pipefail
IP="${1:?usage: deploy.sh <ec2-public-ip> <key.pem>}"
KEY="${2:?usage: deploy.sh <ec2-public-ip> <key.pem>}"
cd "$(dirname "$0")/../.."

git archive --format=tar.gz -o /tmp/quizzie.tar.gz HEAD   # committed files only: no .env, no node_modules
scp -i "$KEY" -o StrictHostKeyChecking=accept-new /tmp/quizzie.tar.gz "ubuntu@$IP:/tmp/quizzie.tar.gz"
ssh -i "$KEY" "ubuntu@$IP" 'rm -rf ~/quizzie && mkdir ~/quizzie && tar -xzf /tmp/quizzie.tar.gz -C ~/quizzie && sudo bash ~/quizzie/scripts/aws/setup-ec2.sh'
rm -f /tmp/quizzie.tar.gz
