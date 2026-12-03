# MadaPay deployment

This repository is a pnpm workspace. Deploy the existing Next.js admin app and NestJS API as separate services; keep the PostgreSQL database private.

## 1. Security before going live

- The old committed `.env` file has been removed from the current default branch. Removing it from the latest commit does not erase it from Git history.
- Immediately revoke/rotate the Meta Page Access Token and Meta webhook verification token that may have been committed previously.
- Replace the old admin password and API token. Generate a fresh `AUTH_SESSION_SECRET` (at least 32 random characters) and a separate `ADMIN_API_TOKEN`.
- Do not commit real `.env` files or put private secrets in `NEXT_PUBLIC_*` variables.
- If the repository's history must be scrubbed, coordinate a history rewrite after all exposed credentials have been rotated.

## 2. Existing Railway backend

The repository already has a Railway project with a PostgreSQL service and a `bot-api` service. Keep the project root as the build context because the API uses the root pnpm workspace and shared Prisma schema.

The root `railway.json` builds `bot-api`, starts the NestJS API, and checks `/health`.

Required API service variables:
- `DATABASE_URL`: reference the existing PostgreSQL service's `DATABASE_URL`.
- `META_VERIFY_TOKEN`: a new random webhook verification token; also update the same value in Meta webhook settings.
- `ADMIN_API_TOKEN`: a new long random token, also configured server-side on Vercel.
- `ADMIN_OWNER_EMAIL`: the owner login email.
- `ADMIN_OWNER_PASSWORD`: a new unique strong owner password.
- `ADMIN_OWNER_NAME`: owner display name.
- `META_PAGE_ACCESS_TOKEN`: the newly rotated Meta Page Access Token, required for Messenger replies.
- `CORS_ALLOWED_ORIGINS`: the Vercel admin site's exact origin if browser requests are made directly to the API. The admin proxy uses server-to-server requests.

## 3. Deploy the admin frontend on Vercel

The existing Vercel project is `mada-pay-soa-admin-web`, connected to this repository. Its root directory should remain `apps/admin-web`.

Required server-only environment variables (Production and Preview):
- `AUTH_SESSION_SECRET`: a random secret of at least 32 characters.
- `BOT_API_URL`: the Railway API's full HTTPS origin, with no trailing slash.
- `ADMIN_API_TOKEN`: exactly the same token as the Railway backend.
- `ADMIN_WEB_USERNAME`: desired login username (can be the owner email).
- `ADMIN_WEB_EMAIL`: same email as `ADMIN_OWNER_EMAIL`.
- `ADMIN_WEB_PASSWORD`: same password as `ADMIN_OWNER_PASSWORD`.

Never use `NEXT_PUBLIC_` for admin credentials, API tokens, or session secrets.

## 4. Database notes

The repository currently has an empty Prisma migrations directory. Do not run `prisma migrate deploy` or `prisma db push` blindly against the existing production database. The existing database was used by earlier deployments; preserve it and verify its schema before introducing a new migration. Prisma Client generation is included in the API build.

## 5. Verify

- Open `https://YOUR-RAILWAY-DOMAIN/health`. Expected JSON: `{"status":"ok","database":"connected"}`.
- Open the Vercel admin site and sign in using the newly configured admin username/email and password.
- Check Railway deployment logs and Vercel function logs if a request fails.
- Configure the Meta webhook callback URL as `https://YOUR-RAILWAY-DOMAIN/webhook`, with the same new `META_VERIFY_TOKEN`; subscribe the page to the webhook events the bot handles.

## 6. Local commands

From the repository root:

```bash
pnpm install --frozen-lockfile
pnpm --filter bot-api prisma:generate
pnpm --filter bot-api build
pnpm --filter bot-api start:prod
```
