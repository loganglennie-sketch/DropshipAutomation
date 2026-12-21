# Store Builder

Logan Ecom's internal app for building and tracking client Shopify stores.
Only Logan signs in. See `CLAUDE.md` for the full brief.

Built so far: **step 1, login and client dashboard**, and **step 2, AI store content**.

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

| `ANTHROPIC_API_KEY` | Anthropic Console → Settings → API Keys. **Secret**: only in `.env.local` and Vercel, never anywhere else |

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

## AI store content

On the dashboard, open a client and press **Store content (AI)**. Type the supplier cost, delivery cost and
what the supplier confirms, then press **Write the content**. It takes a minute or two and costs a few pence.

- **AliExpress links** are read through the AliExpress API (see below). The first time you open a client's content page,
  the supplier box, the supplier cost (cheapest variant in stock) and the product's photos and variants fill in by themselves.
  The photos and variants are saved with the next version, ready for the Shopify push.
- **Other supplier links**: **Read supplier link** reads the page with AI and fills in the supplier box for you to check.
- Every press makes a new version. Edit any field (it saves as you type), compare two versions, and approve one.
- **Check these before using** lists claims the AI wants a person to confirm. Press **Checked** once you have.
- **Undo my edits** puts a version back to exactly what the AI wrote.
- To change the tone or rules, edit `src/lib/ai/prompts.ts` and push. The model and how hard it thinks are set there too.

## AliExpress

The app reads AliExpress products through AliExpress's own dropshipping API. Setting it up, once:

1. AliExpress Open Platform (openservice.aliexpress.com): register as a developer and create an app in the
   **Dropshipping** category. Set its callback URL to `https://<your Vercel address>/api/aliexpress/callback`.
   Wait for AliExpress to approve it.
2. Copy the app's **App Key** and **App Secret** into Vercel as `ALIEXPRESS_APP_KEY` and `ALIEXPRESS_APP_SECRET`.
3. Add `TOKEN_ENCRYPTION_KEY` in Vercel: a long random password (40+ characters) from your password manager.
   It scrambles the AliExpress sign-in (and later the Shopify tokens) in the database. Don't change it later,
   or you'll need to connect again.
4. Run `supabase/migrations/0003_aliexpress_connection.sql` in Supabase's SQL Editor.
5. Redeploy, open any client with an AliExpress link, press **Connect AliExpress (one time)** and sign in with your
   AliExpress account. The app renews the sign-in by itself; if it ever runs out, the button comes back.

Reading products through the API is free. Ratings and review counts are left out on purpose, so the AI can't use them.

## Login

There is one login: yours. Sign-up is switched off in Supabase, so nobody else can make an account.
Use a password manager to keep the password. The app has no "forgot password" page yet. If you lose it,
ask Claude to help you set a new one in Supabase.
