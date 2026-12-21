# Store Builder — project brief

Internal software for Logan Ecom Ltd (UK). Logan builds dropshipping stores on Shopify for clients, then either hands them over or maintains them for £150 a month. This app replaces doing that by hand: add a client, write a short brief, generate the store content with AI, review it, push it to the client's Shopify store, and track every client on one dashboard.

Only Logan logs in. Clients never use this app.

## Who you're working with

Logan is not a professional developer. He has basic scripting experience. So:

- Explain each setup step he has to do himself (accounts, keys, settings) in plain words, one step at a time.
- Before running anything that changes his accounts, a live store or the database schema, say what it will do and wait for a yes.
- Keep the stack small and boring. No extra services unless a feature can't be built without them.
- Write a short `README.md` covering how to run it locally, deploy it and add a client.

## Stack

| Part | Use | Logan has it? |
|---|---|---|
| Code | GitHub | Yes |
| App | Next.js (App Router, TypeScript), Tailwind | – |
| Hosting | Vercel, with Vercel Cron for scheduled jobs | Yes |
| Database and login | Supabase (Postgres, Auth, Row Level Security) | Yes |
| AI | Anthropic API | No — he needs an API key |
| Shopify | Shopify Partner account and Dev Dashboard | No — he needs to create it |

Domain: not bought yet. Plan for `app.<domain>` later; use the Vercel URL until then.

All secrets go in environment variables (`.env.local` locally, Vercel settings in production). Never commit them. Add a `.env.example` listing every variable with no values.

## Version 1 features

Build in this order. Each step should work and be deployed before the next starts.

### 1. Login and client dashboard

- Supabase Auth, email login, for one owner account. Turn off public sign-up. RLS on every table so only the owner's user ID can read or write.
- Port the existing dashboard (`reference-dashboard.html` in this folder). Keep its behaviour:
  - Clients list grouped into Being built, Managed monthly, Handed over, with search.
  - Top figures: monthly income from managed stores, total build fees, managed stores with jobs due.
  - Per client: name, store name, store link, country, product, supplier link, build instructions, build fee, monthly fee, daily ad budget, payment day, "ads after launch" (In my monthly fee / Extra fee / Client runs them).
  - "After launch" choice: Not decided / Hand it over / I maintain it monthly. Choosing monthly fills in £150 if no fee is set.
  - Checklists exactly as in the reference file: Brief, Store, Ads, then the Hand over or Go live list. Managed stores that are fully built get weekly and monthly maintenance jobs, which reset each week and month. The weekly ads check only appears if Logan runs the client's ads.
  - Sales and ad spend per month for managed clients, with sales per £1 of ad spend.
  - Undo for removing a client.
- Import the current clients: Zander, Josh and Brodie, each with a £500 build fee marked as paid (checklist item `b3`). Josh's notes: "Already has a Shopify store. Josh tried building it himself first and it didn't work out. Review what's there before rebuilding." Ask Logan whether a fourth client should be added.
- Works well on a phone.

### 2. AI store content

From a client's brief (product, supplier link, country, notes), generate with the Anthropic API:

- Product title, description, bullet benefits, FAQ, SEO title and meta description
- Suggested price, compare-at price and the margin it gives (Logan enters the supplier cost and delivery cost)
- Shipping, returns, privacy and terms page drafts for the store's country, marked as drafts for the client to check
- Ad copy: 3 hooks, 3 primary texts, 3 headlines, and 2 short video scripts

Rules:

- Save every generation as a new version. Logan can edit any field, compare versions and mark one approved.
- Use structured output (JSON matching a schema) so fields map straight into the database.
- Keep prompts in one file so Logan can tweak the tone.
- Never invent reviews, testimonials, sales numbers, certifications or delivery promises the supplier hasn't confirmed. Flag claims that need checking.
- Show the cost of each generation if the API reports usage.

### 3. Connect a store and push to Shopify

Connection:

- Each client's store is connected through a Shopify app with **custom distribution**, installed by OAuth. Use one app per client store, which Shopify allows for agency client work. Explain to Logan how to create each one in the Dev Dashboard.
- Request only the scopes needed: products, pages (online store content), orders read, and files if images are uploaded.
- Store the shop domain and access token encrypted in Supabase. Never show the token in the UI.
- New stores Logan builds himself should be **client transfer stores** in the Dev Dashboard, so he can hand them over later.

Pushing:

- Logan presses "Push to store" on an approved version. Show exactly what will be created or changed first, then wait for confirmation.
- Create the product as a **draft**, with variants, price, compare-at price, description and images. Create or update the policy and info pages.
- Never publish a product, theme or page live, never change payment, checkout, domain or plan settings, and never delete anything in a store.
- Do not edit theme files. Logan installs one master theme by hand. Writing theme files needs a special exemption from Shopify.
- Log every push: what was sent, when, and Shopify's response. Show errors in plain English.
- Use the Shopify Admin GraphQL API at a recent stable version. Check Shopify's current docs before writing each mutation.

### 4. Live sales figures

- A Vercel Cron job once a day pulls each connected store's orders for the current month and saves total sales and order count.
- The dashboard shows these figures automatically and marks when they were last updated. Ad spend stays typed in by hand for now.
- Handle rate limits and failed stores without stopping the whole job.

## Not in version 1

- Client logins or a client portal
- Meta ad account connection or creating campaigns. Meta requires app review and business verification for managing other people's ad accounts, and Logan's own Meta account has had restrictions. Leave it until last.
- Billing clients through the app
- Building the theme automatically

## Data model (starting point)

- `clients` — details above, `deal`, fees, `ads_by`, notes, created and updated times
- `checklist_items` — client, key (e.g. `b3`, or `2026-12-14_c1` for a weekly job), done, done_at
- `stores` — client, shop domain, encrypted token, scopes, connected_at, status
- `content_versions` — client, version number, JSON content, approved flag, model, cost, created_at
- `pushes` — client, content version, payload summary, result, error, created_at
- `monthly_results` — client, month, sales, orders, ad_spend, source (manual or Shopify), updated_at

## First session

1. Read `reference-dashboard.html` and this file.
2. Propose the folder structure and database schema, and wait for Logan's yes.
3. Walk him through creating the GitHub repo and connecting Supabase and Vercel.
4. Build step 1, deploy it, and check it on a phone-sized screen before moving on.

## Next.js notes

@AGENTS.md
