# Bonitaa CRM

Lead management CRM for Bonitaa Clinic: leads with status tabs, a sales pipeline, call monitoring, and Meta integration (Lead Ads + Pixel Conversions API).

## Run it

Needs Node.js 20 or newer. No database install is needed: by default it uses PGlite, a Postgres that runs inside Node and stores its data in `./data/pgdata`.

```bash
npm install          # once
npm run dev          # development: UI at http://localhost:5173, API at :4000
```

For a production-style run on one port:

```bash
npm run build        # builds the UI
npm start            # UI and API at http://localhost:4000
```

First login: `admin@bonitaa.local` / `admin123`. Change this password from **Team › Change my password**. You can set a different first admin in `.env` before the first run (copy `.env.example` to `.env`).

Optional demo data (4 executives, a manager and 80 leads; it only runs on an empty database):

```bash
npm run seed:demo    # executives: priya@bonitaa.local ... password demo123
```

To use a real PostgreSQL server, set `DATABASE_URL` in `.env`. The tables are created automatically.

## What's inside

| Screen | What it does |
| --- | --- |
| Dashboard | Today's numbers, leads vs bookings for 14 days, pipeline, follow-ups due, newest leads |
| Leads | Cards for leads today, not called in time, follow-ups due and booked. Status tabs with counts. Search, filter by executive, "not called yet", bulk assign, auto split, add lead, CSV import, Meta sync |
| Lead drawer | Call button (records a "tap"), log call result and talk time, change status, stage, value and follow-up, WhatsApp link, full history |
| Pipeline | Stage cards with count and ₹ value, stale-lead flag, owner and stage filters, quick edit, CSV export and import |
| Call monitoring | Daily and weekly views: calls, connected, talk time, taps without a logged call, missed calls not returned, per-executive table, copy or share the summary on WhatsApp |
| Team | Add users. Roles: **Admin** (everything), **Sales manager** (all leads, assigning), **Executive** (only their own leads) |
| Meta integration | Pixel and Conversions API settings, Lead Ads webhook, form sync, lead rules, activity log |

Status and pipeline stage stay in step: *Interested* moves the lead to *Qualified*, *Booked* to *Closed won*, and *Not interested* or *Invalid* to *Closed lost* (and the other way round).

## Connecting Meta

All of this is done on the **Meta integration** page. Nothing needs to go in code.

1. **Conversions API (Pixel).** In Events Manager, open the Pixel, copy the Pixel ID and generate an access token. Paste both, tick *Send lead status updates to Meta*, and save. Click **Send test event**, with a test event code filled in, and check Events Manager › Test events. Afterwards, Meta leads send `Contacted`, `Qualified`, `Schedule` (booked), `Disqualified` and `Purchase` (closed won) events, with the Meta `lead_id` and hashed phone and email.
2. **Lead Ads.** Enter the Facebook Page ID and a Page or System User token with `leads_retrieval`, `pages_manage_metadata` and `pages_show_list`. Click **Load forms from Page**, tick the forms, save, then click **Sync leads now**.
3. **Live webhook.** In the Meta app (developers.facebook.com › Webhooks › Page), set the callback URL shown on the settings page and the verify token, then subscribe to `leadgen`. Save the App secret so webhook signatures are checked, and click **Subscribe Page to webhook**. Meta needs a public HTTPS URL, so the CRM must be deployed, or exposed with a tunnel such as `cloudflared tunnel --url http://localhost:4000` while testing.

## Deploy on Vercel

The repo is ready for Vercel: `vercel.json` builds the UI into `client/dist`, and `api/index.js` runs the same Express API as a serverless function.

Vercel can't keep files between requests, so the built-in PGlite database does not work there. Connect a hosted Postgres instead:

1. In the Vercel project, open **Storage › Create database › Neon (Postgres)** and connect it. This adds `DATABASE_URL` automatically. Any other Postgres works too: set `DATABASE_URL` yourself.
2. Under **Settings › Environment Variables**, add:
   - `JWT_SECRET`: a long random string
   - `ADMIN_EMAIL` and `ADMIN_PASSWORD`: the first admin login, created on the first request
3. Deploy: `npx vercel --prod`, or push to GitHub and import the repo in Vercel.
4. Open the site and log in. Tables are created automatically. Use `https://<your-domain>/api/meta/webhook` as the Meta webhook URL.

## Project layout

```
server/   Express API (src/routes, src/services/meta.js, schema.sql)
client/   React + Vite UI (src/pages, src/components)
data/     local database (git-ignored)
```
