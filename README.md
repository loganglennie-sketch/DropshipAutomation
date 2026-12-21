# Store Builder

Logan Ecom's internal app for building and tracking client Shopify stores.
Only Logan signs in. See `CLAUDE.md` for the full brief.

Built so far: **step 1, login and client dashboard.**

## What it uses

- **Next.js** (the app) on **Vercel** (hosting)
- **Supabase** (database and login)
- Code lives on **GitHub**. Every push to `main` deploys to Vercel automatically.

## Settings (environment variables)

`.env.example` lists every setting. Never commit real values.

| Name | Where to find it |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase → Project Settings → Data API → Project URL |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Supabase → Project Settings → API Keys → Publishable key |

The publishable key is safe in the browser. The database only shows data to your signed-in account. **Never** use the `secret` or `service_role` key in this app's settings.

## Run it on your computer

You need Node.js 20 or newer.

```bash
git clone https://github.com/<you>/store-builder.git
cd store-builder
npm install
cp .env.example .env.local    # then open .env.local and paste in the two Supabase values
npm run dev
```

Open http://localhost:3000 and sign in.

## Deploy

Push to `main` on GitHub. Vercel builds and publishes it within a minute or two.
Settings for the live site go in Vercel → your project → Settings → Environment Variables.

## Database changes

Database changes live in `supabase/migrations/`, numbered in order. To apply one, open
Supabase → SQL Editor → New query, paste the file in and press Run. Run each file once, in order.

`supabase/seed.sql` adds the first clients (Zander, Josh and Brodie). Run it once, after your login exists.

## Add a client

1. Sign in and press **Add client** (the yellow button).
2. Type the client's name, product, supplier link and build instructions. Everything saves as you type.
3. Tick the checklist as you go. Under **After launch**, choose **Hand it over** or **I maintain it monthly**.
   Choosing monthly fills in £150 if no monthly fee is set.
4. When every item is ticked, the client moves to **Managed monthly** or **Handed over**.
   Managed stores then get weekly and monthly jobs, which reset each Monday and each 1st of the month (UK time).

Removed a client by mistake? Press **Undo** in the message at the bottom of the screen within 8 seconds.
After that, the client is hidden, not deleted. Ask Claude to bring them back from the database.

## Login

There is one login: yours. Sign-up is switched off in Supabase, so nobody else can make an account.
Use a password manager to keep the password. The app has no "forgot password" page yet. If you lose it,
ask Claude to help you set a new one in Supabase.
