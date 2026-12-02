# CheckList Deployment Guide

This guide covers deploying CheckList to production.

## Prerequisites

1. **Server Access**:
   - SSH access to your deployment server
   - User with sudo privileges
   - SSH keys configured for passwordless access

2. **Environment Variables**:
   - Update `backend/.env.production` with:
     - `BETTER_AUTH_SECRET` (generate with: `openssl rand -base64 32`)
     - `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`
     - `EMAIL_SIGNIN_ISSUER=https://auth.rkroll.com` (turns on "Sign in with email")
     - `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET`
     - Optional: Apple OAuth credentials
   - Frontend `.env.production` is already configured

3. **DNS Configuration**:
   - Primary: `checklist-app.rkroll.com` A record pointing to server IP
   - Optional: `app.kjekit.com` as alias (for kjekit brand)

4. **deploy.sh installed**:
   - The deploy.sh tool should be available at `../deploy.sh/`

## Deployment Architecture

The app is deployed in two parts:

1. **Frontend**: React SPA served by Apache (static files)
2. **Backend**: Express/BetterAuth/Stripe API service (systemd service on port 3001)
3. **Apache**: Proxies `/api/*` requests to backend

## Quick Deployment (Recommended)

Use `deploy-full.sh` to deploy both frontend and backend in one command:

### Initial Deployment (First Time)

```bash
# From project root
./deploy-full.sh init

# This will:
# 1. Build and deploy frontend (React app → Apache)
#    - Set up SSL certificates (Let's Encrypt)
#    - Configure Apache in hybrid mode (static + proxy)
#    - Deploy to /var/www/checklist-app
# 2. Build and deploy backend (Express API → systemd service)
#    - Create checklist system user
#    - Deploy to /var/lib/checklist-api
#    - Create systemd service on port 3001
```

### Subsequent Updates

```bash
# Update test env (bare command defaults to test — see below)
./deploy-full.sh test update

# Update prod (see the production warning below first)
./deploy-full.sh prod update
```

`./deploy-full.sh` takes `[test|prod] [init|update]` and defaults to `test update`.
Always name the environment explicitly — a bare `./deploy-full.sh update` deploys test,
not prod.

### Where to run deploys from

Run deploys from the checkout that holds the tenant state files
(`rowboat-tenant.test.json`, `rowboat-tenant.prod.json`, `.env.tenant.local`). These are
git-ignored per-machine secrets, so a fresh git worktree does NOT have them — deploy from
the main checkout, not a worktree. If the state file for your target is missing, run
`npm run provision:test` (or `provision:prod`), which needs `ROWBOAT_OPERATOR_KEY` for
rowboat.rkroll.com. No schema change means provisioning is a no-op refresh, but the state
file must still exist: the build bakes the tenant database ID from it into the bundle.

### Production warning

`checklist-app.rkroll.com` still runs the Jazz-era backend. Before the first rowboat-era
prod deploy, the Jazz users and their data must be backed up and migrated (one-time
export/import, rehearsed on checklist-test first) — see the Engineering section of
`docs/BACKLOG.md`. Installing the rowboat backend over it without that migration orphans
existing users' lists. `deploy.conf` still carries the `REPLACE_WITH_PROD_DATABASE_ID`
placeholder until `provision:prod` has run.

### Post-Deployment: Create Backend Secrets File

The backend needs production secrets that aren't in the repo:

```bash
# SSH to server and create secrets file
ssh user@checklist-app.rkroll.com

# Create production secrets
sudo nano /var/lib/checklist-api.env

# Add contents from backend/.env.production with real values:
# - BETTER_AUTH_SECRET
# - GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET
# - EMAIL_SIGNIN_ISSUER=https://auth.rkroll.com
# - STRIPE_SECRET_KEY / STRIPE_WEBHOOK_SECRET
# BIND_HOST defaults to 127.0.0.1, since Apache is the only client; leave it unset.

# Save and restart service
sudo systemctl restart checklist-api
```

## Test Environment Prerequisites

`checklist-test.rkroll.com` runs on its own rowboat tenant, separate from prod.

- `npm run provision:test` writes `rowboat-tenant.test.json` (git-ignored);
  `deploy-test.conf` reads the database ID from it. It needs `ROWBOAT_OPERATOR_KEY` set to
  rowboat.rkroll.com's operator key, as does `provision:prod`.
- Deploy the frontend before re-running `provision:*` against a deployed tenant. Provisioning moves
  the tenant to the schema lock's last version, and a bundle built against an older lock is then
  refused on every sync with `409 schema_behind`.
- `backend/secrets-test.env` needs `ROWBOAT_DATABASE_ID`,
  `ROWBOAT_URL=https://rowboat.rkroll.com`, and
  `FRONTEND_URL=https://checklist-test.rkroll.com`. The backend binds `127.0.0.1` unless
  `BIND_HOST` says otherwise.
- The backend needs a fresh auth DB — a Jazz-era one fails with
  `no such column: target_group_id`.
- `./deploy-full.sh test update` deploys both halves.

## Advanced: Deploy Frontend or Backend Separately

If you need to deploy only one component, use the individual deploy configs. The backend port
comes from `APP_PORT`, which `deploy-full.sh` sets to 3001 for prod and 3002 for test; a direct
deploy must set it, or the config refuses to load. Add `DEPLOY_SH_CONF=deploy-test.conf` for test.

**Frontend only:**
```bash
APP_PORT=3001 ../deploy.sh/deploy.sh update
```

**Backend only:**
```bash
cd backend
APP_PORT=3001 ../../deploy.sh/deploy.sh update
cd ..
```

Note: Each component has its own `deploy.conf` file with module-specific configuration.

## Verification

`deploy-full.sh` runs health checks then Playwright smoke tests (`npm run test:smoke:<env>`)
as its last step. A smoke failure exits 1 AFTER frontend and backend are already live —
there is no rollback, so "deployment may have issues" means investigate the failing spec
and fix forward (usually a UI regression like an overflowing header on small viewports).

Manual checks after deployment:

```bash
# Check Apache is running
ssh user@checklist-app.rkroll.com "sudo systemctl status apache2"

# Check backend service
ssh user@checklist-app.rkroll.com "sudo systemctl status checklist-api"

# Check SSL certificate
curl -I https://checklist-app.rkroll.com

# Check API endpoint
curl https://checklist-app.rkroll.com/api/auth/get-session

# Check logs
ssh user@checklist-app.rkroll.com "sudo journalctl -u checklist-api -f"
```

## Troubleshooting

### Backend not starting

```bash
# Check service logs
ssh user@checklist-app.rkroll.com "sudo journalctl -u checklist-api -n 50"

# Check environment file
ssh user@checklist-app.rkroll.com "sudo cat /var/lib/checklist-api.env"

# Restart service
ssh user@checklist-app.rkroll.com "sudo systemctl restart checklist-api"
```

### Frontend not loading

```bash
# Check Apache logs
ssh user@checklist-app.rkroll.com "sudo tail -f /var/log/apache2/checklist-app_error.log"

# Check Apache config
ssh user@checklist-app.rkroll.com "sudo apache2ctl configtest"

# Reload Apache
ssh user@checklist-app.rkroll.com "sudo systemctl reload apache2"
```

### SSL issues

```bash
# Check certificate
ssh user@checklist-app.rkroll.com "sudo certbot certificates"

# Renew certificate
ssh user@checklist-app.rkroll.com "sudo certbot renew"
```

### Stripe webhook issues

```bash
# Check webhook logs
ssh user@checklist-app.rkroll.com "sudo journalctl -u checklist-api | grep -i stripe"

# Verify webhook endpoint
curl -X POST https://checklist-app.rkroll.com/api/billing/webhook
```

## Configuration Files

- `deploy-full.sh` - **Main deployment script** (orchestrates both frontend and backend)
- `deploy.conf` - Frontend deployment configuration (Apache + static files)
- `backend/deploy.conf` - Backend deployment configuration (Express systemd service)
- `.env.production` - Frontend environment variables (built into JS)
- `backend/.env.production` - Backend environment template (not deployed directly)

## Multi-Domain Setup

CheckList supports white-label branding with multiple domains:

1. **CheckList** (default): `checklist-app.rkroll.com`
2. **kjekit**: `app.kjekit.com`

Both domains can point to the same deployment. Brand detection happens at runtime based on the hostname.

For multi-domain OAuth:
- Add all domains to Google OAuth console redirect URIs
- Add all domains to Apple OAuth return URLs

## Database Migrations

The backend uses SQLite for authentication and billing data. When schema changes occur, run the migration script before updating the backend.

### Migration v2: Schema Alignment

This migration updates column names to the current schema conventions:

| Table | Old Column | New Column |
|-------|-----------|------------|
| share_invites | folder_covalue_id | target_covalue_id |
| share_invites | permission (view/edit) | permission (reader/writer) |
| subscription_tier | max_lists | max_items |
| subscription_tier | session_retention_days | retention_days |
| usage_snapshot | list_count | item_count |
| user_subscription | status CHECK | adds 'beta' option |

**Run migration on production:**

```bash
# SSH to server
ssh user@checklist-app.rkroll.com

# Navigate to backend directory
cd /var/lib/checklist-api

# Run migration (creates automatic backup)
sudo -u checklist ./scripts/migrate-schema-v2.sh ./auth.db

# Verify and restart service
sudo systemctl restart checklist-api
```

**Rollback if needed:**

```bash
# Find backup file
ls -la ./auth.db.backup.*

# Restore from backup
sudo -u checklist cp ./auth.db.backup.YYYYMMDD_HHMMSS ./auth.db
sudo systemctl restart checklist-api
```

The migration is idempotent - safe to run multiple times.

## Security Notes

1. **Never commit secrets** - Keep OAuth credentials, BETTER_AUTH_SECRET, and Stripe keys out of git
2. **Use strong secrets** - Generate BETTER_AUTH_SECRET with `openssl rand -base64 32`
3. **Update OAuth redirect URIs** - Add production domains to Google/Apple OAuth consoles
4. **Configure Stripe webhooks** - Set webhook endpoint in Stripe dashboard
5. **Keep dependencies updated** - Regularly run `npm audit fix`
