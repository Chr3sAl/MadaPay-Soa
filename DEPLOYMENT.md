# MadaPay deployment

This repository is a pnpm workspace. Deploy the existing Next.js admin app and NestJS API as separate services; keep the PostgreSQL database private.

## 1. Security before going live

- The old committed `.env` file has been removed from the current branch. Removing it from the latest commit does not erase it from Git history.
- Immediately revoke/rotate the Meta Page Access Token that was committed previously.
- Replace the old admin password and API token. Generate a fresh `AUTH_SESSION_SECRET` (at least 32 random characters) and a separate `ADMIN_API_TOKEN`.
- Do not commit real `.env` files or put private secrets in `NEXT_PUBLIC_*` variables.
- If the repository's history must be scrubbed, coordinate a history rewrite after all exposed credentials have been rotated.

## 2. Deploy the backend on Railway

1. Create a Railway project and add a PostgreSQL service.
2. Add a service from this GitHub repository, using the repository root (do not set the root directory to `apps/bot-api`; this app uses the root pnpm workspace and shared Prisma package).
3. Railway reads the root `railway.json`. It builds `bot-api`, runs Prisma migrations before deployment, starts the NestJS API, and checks `/health`.
4. Add these variables to the API service:
   - `DATABASE_URL`: reference the PostgreSQL service's `DATABASE_URL`.
   - `META_VERIFY_TOKEN`: a new random verification token (also configure the same value in Meta webhook settings).
   - `ADMIN_API_TOKEN`: a new long random token.
   - `ADMIN_OWNER_EMAIL`: the owner email to use for the admin account.
   - `ADMIN_OWNER_PASSWORD`: a new unique strong password.
   - `ADMIN_OWNER_NAME`: owner display name.
   - `META_PAGE_ACCESS_TOKEN`: the newly rotated Meta Page Access Token, if Messenger sending is enabled.
   - `CORS_ALLOWED_ORIGINS`: the Vercel admin site's exact origin, if browser requests are made directly to the API.
5. Generate a public HTTPS domain for the API.
6. After the first successful deployment, run the owner bootstrap command once from Railway's service shell/command runner:
   `pnpm --filter bot-api bootstrap:owner`
   Re-run it only when intentionally resetting the owner password/role; it updates that account.

## 3. Deploy the admin frontend on Vercel

1. Import the same GitHub repository into Vercel.
2. Set Root Directory to `apps/admin-web`. Keep the root pnpm lockfile available; if Vercel asks for the install command, use `pnpm install --frozen-lockfile`.
3. Add these server-only environment variables:
   - `AUTH_SESSION_SECRET`: a new random secret of at least 32 characters.
   - `BOT_API_URL`: the Railway API's full HTTPS origin, with no trailing slash.
   - `ADMIN_API_TOKEN`: exactly the same token as the Railway backend.
   - `ADMIN_WEB_USERNAME`: desired login username.
   - `ADMIN_WEB_EMAIL`: same email as `ADMIN_OWNER_EMAIL`.
   - `ADMIN_WEB_PASSWORD`: same password as `ADMIN_OWNER_PASSWORD`.
4. Deploy and open the Vercel domain. The existing frontend API proxy forwards admin requests to Railway.

## 4. Verify

- Open `https://YOUR-RAILWAY-DOMAIN/health`. Expected JSON: `{"status":"ok","database":"connected"}`.
- Open the Vercel admin site and sign in using the newly configured admin username/email and password.
- Check the Railway deployment logs and Vercel function logs if a request fails.
- Configure the Meta webhook callback URL as `https://YOUR-RAILWAY-DOMAIN/webhook`, with the same `META_VERIFY_TOKEN`; subscribe the page to the webhook events your bot handles.

## 5. Local backend commands

From the repository root:

```bash
pnpm install --frozen-lockfile
pnpm --filter bot-api prisma:generate
pnpm --filter bot-api prisma:migrate:deploy
pnpm --filter bot-api build
pnpm --filter bot-api start:prod
```

Do not use a production database URL with `prisma db push`. Use the checked-in migrations via `prisma migrate deploy`.
