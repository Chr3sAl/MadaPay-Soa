# Admin Web + Initial Owner Bootstrap

This admin web app talks to `apps/bot-api` for all admin operations.

## One-time owner bootstrap (required before user management)

To safely initialize admin user management, create the **first OWNER account** exactly once from environment variables.

### Required environment variables

Set these in a secure secret manager or deployment environment (never hardcode):

- `BOOTSTRAP_OWNER_EMAIL`: Email for the first owner account.
- `BOOTSTRAP_OWNER_NAME`: Display name for the first owner account.
- `BOOTSTRAP_OWNER_PASSWORD`: Initial password for the first owner account.
- `DATABASE_URL`: Database connection URL used by Prisma.

> Do not commit secret values to Git, `.env.example`, or client-side code.

### Bootstrap flow

1. Run DB migrations so the `Setting` table and admin-role fields exist.

```bash
pnpm --filter bot-api run prisma:migrate:deploy
```

> Run this command from the repository root (`/workspace/MadaPay-Soa`) in local/dev, or as a deploy step in your hosting platform.
2. Execute the one-time bootstrap script from `apps/bot-api`:

```bash
pnpm --filter bot-api run bootstrap:owner
```

3. On success, the script:
   - Creates the first `AdminUser` with role `OWNER`.
   - Stores `settings.bootstrapComplete = true` in DB (via the `Setting` record with key `bootstrapComplete`).
   - Sets `mustChangePassword = true` so the owner is forced to change password at first login.

### Re-run protection

- If `bootstrapComplete` is already `true`, the script exits without creating a second owner.
- If an `OWNER` already exists, the script fails and refuses to create another bootstrap owner.

### Deploy warning: `AdminUser.mustChangePassword column is missing`

If your deploy logs show:

`AdminUser.mustChangePassword column is missing. ... Run pending Prisma migrations.`

it means your DB schema is behind the code. Run:

```bash
pnpm --filter bot-api run prisma:migrate:deploy
```

This applies pending migrations from `packages/database/prisma/migrations` to your production database.

## Local development

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.
