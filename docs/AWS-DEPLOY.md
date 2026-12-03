# Deploying Quizzie on AWS EC2 (free tier)

The setup is a single Ubuntu virtual machine:
- Node.js runs Quizzie on port 3000 as a systemd service.
- **Caddy** sits in front on ports 80/443 and gets a free HTTPS certificate automatically for a `<ip>.sslip.io` hostname.
- The SQLite database file is stored on the instance's disk, so it survives restarts and redeploys.
- Secrets live in `/etc/quizzie.env` on the server, never in Git.

Allow about 30 minutes the first time.

## 0. Billing alarm (do this first)
1. Sign in to the AWS Console as the root user, then go to **Billing and Cost Management → Billing preferences**.
2. Tick **Receive CloudWatch billing alerts** and save.
3. Switch the region to **US East (N. Virginia)**, which is the only region that holds billing metrics.
4. Go to **CloudWatch → Alarms → Create alarm → Select metric → Billing → Total Estimated Charge → USD**.
5. Set the condition to **Greater than 5** (USD), then create an SNS topic that emails you. Confirm the email AWS sends you.
6. Optional: under **Billing → Budgets**, create a "Zero spend budget". It also emails you as soon as any charge appears.

## 1. Launch the instance
1. Go to **EC2 → Launch instance**.
2. Fill in the launch form:
   - **Name:** `quizzie`
   - **AMI:** Ubuntu Server 24.04 LTS (marked free-tier eligible)
   - **Instance type:** `t2.micro` or `t3.micro`, whichever shows "Free tier eligible"
   - **Key pair:** create a new one, type RSA, format `.pem`. It downloads once, so keep it safe and never commit it.
   - **Network settings → Edit → Security group rules:**

     | Type | Port | Source |
     |---|---|---|
     | SSH | 22 | **My IP** |
     | HTTP | 80 | Anywhere (0.0.0.0/0) |
     | HTTPS | 443 | Anywhere (0.0.0.0/0) |

   - **Storage:** the default 8 GB is enough.
3. Click **Launch instance**, then copy its **Public IPv4 address**.

## 2. Deploy from your laptop
Run this from the project folder (macOS/Linux, or Git Bash on Windows):
```bash
chmod 400 ~/Downloads/quizzie-key.pem
bash scripts/aws/deploy.sh <PUBLIC_IP> ~/Downloads/quizzie-key.pem
```
The script copies the committed code to the instance and runs `scripts/aws/setup-ec2.sh`. That installs Node 22 and Caddy, installs the app in `/opt/quizzie`, loads the 600 questions, creates the service and enables HTTPS. It prints the live URL when it finishes, for example `https://3-91-20-14.sslip.io`.

Run the same command again whenever you want to deploy a new commit.

## 3. Turn on the AI coach (API key stays on the server)
```bash
ssh -i ~/Downloads/quizzie-key.pem ubuntu@<PUBLIC_IP>
sudo nano /etc/quizzie.env        # set ANTHROPIC_API_KEY=sk-ant-...
sudo systemctl restart quizzie
curl -s localhost:3000/api/health  # should show "coach":"enabled"
```

## 4. Check it
- Open the URL in a **private browser window** and on your phone. Register an account, take a quiz, then ask the coach a question.
- Check `https://<host>/api/health`.
- Read the logs with `sudo journalctl -u quizzie -f` (the app) and `sudo journalctl -u caddy -f` (the HTTPS proxy).

## 5. After the presentation
Stop the instance to stop using free-tier hours. When you no longer need it, **terminate** it and delete the key pair and security group. Then submit the recorded demo instead of the live URL, as the brief allows.

## Troubleshooting

| Symptom | Fix |
|---|---|
| The site doesn't load over HTTPS | Ports 80 and 443 must be open in the security group. Caddy needs port 80 to obtain the certificate. |
| Login doesn't stick | `COOKIE_SECURE=true` requires HTTPS. Use the https:// address. |
| Coach says it is not configured | `ANTHROPIC_API_KEY` is empty in `/etc/quizzie.env`. Set it, then restart the service. |
| `npm ci` fails while building `better-sqlite3` | The setup script installs `build-essential`. Re-run `sudo bash ~/quizzie/scripts/aws/setup-ec2.sh`. |
