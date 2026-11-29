# Filewell

**White-label AI assistants for agencies.** Give every client a branded AI assistant trained on their own documents, embed it on their website with one script tag, watch every conversation, and charge for it.

Filewell is a lean, self-hostable MVP: one Next.js app, one SQLite file, Claude for chat, and Razorpay for subscription billing in Indian Rupees.

---

## Features

| Area | What you get |
| --- | --- |
| **Chat** | Streaming responses from Claude, Markdown rendering, a stop button, and multi-conversation history (rename and delete) per assistant |
| **Characters** | Every assistant gets its own character: a name unique within the account (with a suggest button), a role, one of five personality styles, and a generated illustrated avatar (shuffle for a new look, or use your own image). The character greets visitors from the website launcher, appears in the widget and chat, and Claude answers in character |
| **Persona** | An editable system prompt per assistant, a welcome message, and the option to load a system prompt from your saved prompts |
| **Knowledge base (RAG)** | Upload PDF, TXT, MD, CSV, JSON or HTML files (up to 10 MB), import public URLs, or paste text. Sources are chunked, embedded and retrieved for every question, and answers cite them as `[1]`, `[2]` |
| **Saved prompts** | A reusable prompt library you can insert into any chat from the input bar |
| **Widget** | A `<script>` chat bubble, an inline `<iframe>`, or a hosted share link. Each one carries the client's name, logo and colour. You can rotate its public key or switch it off |
| **White-label** | The Agency plan removes the "Powered by Filewell" line |
| **Inbox** | Each assistant has a conversation inbox covering the widget and the playground |
| **Admin** | An `/admin` page with instance stats, every user with plan and usage, and searchable conversations across all accounts |
| **Plans and limits** | Monthly message, assistant and knowledge-source limits per plan, checked on the server |
| **Billing (India)** | INR plans billed monthly or yearly through Razorpay Subscriptions (UPI Autopay, cards, netbanking). Prices shown exclusive of 18% GST, with the GST-inclusive total. Business name and GSTIN capture, cancel-at-period-end, plan switching, and a signed webhook that keeps each account's plan in sync |
| **Auth** | Email and password (bcrypt) with signed, httpOnly JWT session cookies |
| **Landing page** | Hero, features, how it works, pricing, FAQ and CTA. Works on mobile |

### Plans and pricing (edit in `src/lib/plans.ts`)

Prices are in Indian Rupees and exclude 18% GST. Yearly billing costs 10 months' price, so 2 months are free.

| | Free | Growth | Agency |
|---|---|---|---|
| Monthly price | ₹0 | ₹1,499 + GST (₹1,768.82) | ₹3,999 + GST (₹4,718.82) |
| Yearly price | ₹0 | ₹14,990 + GST (₹17,688.20) | ₹39,990 + GST (₹47,188.20) |
| AI characters (assistants) | 1 | 5 | 25 |
| AI messages / month | 100 | 1,500 | 6,000 |
| Knowledge sources | 10 | 100 | 500 |
| Remove Filewell branding | — | — | ✓ |

Limits are read from `src/lib/plans.ts`. The amount actually charged is the amount of the Razorpay plan, so if you change a price, also create a new Razorpay plan (see below) and update the `RAZORPAY_PLAN_*` variable.

---

## Tech stack

- **Next.js 16** (App Router, route handlers), **React 19**, **Tailwind CSS 4**
- **SQLite** via `better-sqlite3`. One file, no database server, created and migrated automatically on first run
- **Claude** via the official `@anthropic-ai/sdk`. Default model is `claude-opus-5-5`, streamed, with prompt caching and server-side refusal fallback turned on
- **Embeddings** are pluggable:
  - With `VOYAGE_API_KEY` set, Filewell uses [Voyage AI](https://www.voyageai.com/) dense embeddings (recommended for production).
  - Without it, Filewell uses a built-in local lexical embedding. It needs no key and works offline, and is good enough for small knowledge bases.
- **Razorpay** for INR subscriptions (called over its REST API, no SDK), `jose` for JWTs, `bcryptjs` for password hashing, `unpdf` for PDF text extraction

```
src/
  app/
    page.tsx                 landing page
    login/ signup/           auth pages
    app/                     the dashboard (requires login)
      a/[id]/                one assistant: chat · knowledge · settings · embed · inbox
      prompts/ billing/
    admin/                   admin console (requires role = admin)
    widget/[key]/            public chat page (what the embed loads)
    embed.js/                the embed loader script
    api/                     JSON + streaming endpoints
  components/                UI (ChatPanel, KnowledgeManager, ...)
  lib/                       db, auth, chat/RAG pipeline, embeddings, ingest, billing (Razorpay), plans, usage
```

---

## Run it locally

Requirements: **Node.js 20.9+** (22 LTS recommended) and npm.

```bash
git clone https://github.com/varunvvaidya1989/filewell.git
cd filewell
npm install
cp .env.example .env        # then fill in what you have (see below)
npm run dev
```

Open http://localhost:3000, sign up, create an assistant, add some knowledge, and start chatting.

- **No `ANTHROPIC_API_KEY` yet?** The app runs in **demo mode**. The chat streams back the passages it retrieved from your knowledge base, so you can click through every feature before you add a key.
- **Become admin:** put your email in `ADMIN_EMAILS` before you sign up (or log in again afterwards), or run `npm run make-admin -- you@example.com`.
- The database lives at `./data/filewell.db`. Delete that file to start over.

To run a production build locally, use `npm run build && npm start`. This needs `AUTH_SECRET` to be set.

---

## Environment variables

| Variable | Required | Description |
| --- | --- | --- |
| `AUTH_SECRET` | **prod** | Long random string used to sign session cookies. Generate one with `openssl rand -base64 32`. Dev falls back to an insecure default |
| `APP_URL` | **prod** | Public URL with no trailing slash, e.g. `https://filewell.example.com`. Used in embed snippets |
| `ANTHROPIC_API_KEY` | for real AI | From https://console.anthropic.com. Without it, the app runs in demo mode |
| `ANTHROPIC_MODEL` | no | Defaults to `claude-opus-5-5` |
| `CLAUDE_EFFORT` | no | `low` · `medium` (default) · `high` · `xhigh` · `max`. Lower is faster and cheaper |
| `VOYAGE_API_KEY` | no | Turns on Voyage embeddings. Re-import your sources after switching (see below) |
| `VOYAGE_MODEL` | no | Defaults to `voyage-3.5-lite` |
| `RAZORPAY_KEY_ID` | for billing | `rzp_test_...` while testing, `rzp_live_...` in production. Sent to the browser for Checkout |
| `RAZORPAY_KEY_SECRET` | for billing | The matching key secret. Server only |
| `RAZORPAY_WEBHOOK_SECRET` | for billing | The secret you type when creating the webhook in the Razorpay Dashboard |
| `RAZORPAY_PLAN_GROWTH_MONTHLY` · `_GROWTH_YEARLY` · `_AGENCY_MONTHLY` · `_AGENCY_YEARLY` | for billing | Razorpay plan IDs (`plan_...`), printed by `npm run razorpay:plans` |
| `ADMIN_EMAILS` | no | Comma-separated emails that get the admin role |
| `DATABASE_PATH` | no | SQLite file path. Defaults to `./data/filewell.db`. Point it at a persistent volume in production |

> **Switching embedders:** every chunk records which embedder produced it, and retrieval only compares vectors from the active embedder. If you add `VOYAGE_API_KEY` after you have already imported sources, delete those sources and import them again.

---

## Razorpay setup (INR billing)

You need a Razorpay account. Test mode works straight away; live payments need your business KYC to be approved.

1. **API keys.** In the [Razorpay Dashboard](https://dashboard.razorpay.com), switch to **Test mode** and go to *Account & Settings → API Keys*. Generate a key and put the ID and secret in `RAZORPAY_KEY_ID` and `RAZORPAY_KEY_SECRET`.
2. **Subscriptions.** Make sure the **Subscriptions** product is enabled on your account (*Products* in the Dashboard).
3. **Plans.** Create the four plans in one go:
   ```bash
   npm run razorpay:plans
   ```
   The script reads your keys from the environment (export them, or prefix the command with them). It creates monthly and yearly plans for Growth and Agency, with **GST-inclusive amounts** (₹1,768.82, ₹17,688.20, ₹4,718.82 and ₹47,188.20), because Razorpay charges a plan's amount as it is. It then prints four `RAZORPAY_PLAN_*=plan_...` lines to paste into `.env`.
4. **Webhook.** In *Account & Settings → Webhooks*, add `https://YOUR_DOMAIN/api/billing/webhook`, choose a secret and put it in `RAZORPAY_WEBHOOK_SECRET`. Select all `subscription.*` events (at least `authenticated`, `activated`, `charged`, `pending`, `halted`, `cancelled`, `completed`). For local testing, expose port 3000 with a tunnel such as `ngrok http 3000` and use that URL.
5. **Try it.** Restart the app, open **Plan & billing**, and choose a plan. Razorpay Checkout opens and you pay with a [Razorpay test card or test UPI ID](https://razorpay.com/docs/payments/payments/test-card-upi-details/). The account switches plan as soon as the payment is verified.

**How billing behaves**

- **Upgrading or switching plan** (for example Growth monthly → Agency yearly) creates a new subscription. Once it is paid, the old one is cancelled immediately. There is no proration: the unused part of the old period isn't refunded automatically.
- **Cancelling** stops renewal at the end of the paid period. The plan stays active until then, and the account then moves to Free.
- **Failed renewals**: while Razorpay retries (`pending`) the plan stays active. If retries run out (`halted`), the account moves to Free.
- **GST**: prices are shown excluding 18% GST, with the GST-inclusive total that is actually charged. Customers can save a business name and GSTIN on the billing page, and these are attached to their Razorpay subscription as notes. Configure your own GSTIN and invoice settings in the Razorpay Dashboard, and confirm in test mode that the receipts and invoices Razorpay sends meet your GST compliance needs.

## Embedding the widget

Each assistant's **Embed & share** tab gives you a snippet like this:

```html
<script src="https://YOUR_DOMAIN/embed.js" data-key="pk_..." data-color="#4f46e5" async></script>
```

Paste it before `</body>` on any site (WordPress, Webflow, Shopify, plain HTML). Optional attributes:

- `data-position="left"` puts the bubble on the left instead of the right.
- `data-color` sets the bubble colour.

The **hosted link** (`/widget/pk_...`) works on its own as a shareable chat page.

Widget visitors are anonymous. Each one gets a random visitor ID stored in their browser, so they can pick up their conversation again. Their messages count towards the **owner's** monthly limit. Each IP is limited to 20 messages per minute.

---

## Deploy

Filewell keeps its data in a single SQLite file, so deploy it **where the disk persists**: a container with a mounted volume. Serverless hosts with a temporary filesystem, such as Vercel or Netlify, would lose that data.

All of the options below use the included `Dockerfile`.

### Option A — Fly.io (recommended; `fly.toml` uses the Mumbai region, `bom`)

```bash
fly launch --no-deploy                          # pick an app name and region (keeps fly.toml)
fly volumes create filewell_data --size 1
fly secrets set AUTH_SECRET=$(openssl rand -base64 32) \
  APP_URL=https://<your-app>.fly.dev \
  ANTHROPIC_API_KEY=sk-ant-... \
  RAZORPAY_KEY_ID=rzp_live_... RAZORPAY_KEY_SECRET=... RAZORPAY_WEBHOOK_SECRET=... \
  RAZORPAY_PLAN_GROWTH_MONTHLY=plan_... RAZORPAY_PLAN_GROWTH_YEARLY=plan_... \
  RAZORPAY_PLAN_AGENCY_MONTHLY=plan_... RAZORPAY_PLAN_AGENCY_YEARLY=plan_... \
  ADMIN_EMAILS=you@example.com
fly deploy
```

### Option B — Render

On Render, choose **New → Blueprint** and select this repository. `render.yaml` sets up a Docker web service with a 1 GB disk mounted at `/data`. Fill in the env vars that are marked *sync: false*. A persistent disk needs a paid instance.

### Option C — Railway or any VPS with Docker

```bash
docker build -t filewell .
docker run -d -p 3000:3000 -v filewell_data:/data --env-file .env --name filewell filewell
```

On Railway, deploy from the repository (it detects the Dockerfile), add a **Volume** mounted at `/data`, and set the environment variables.

### After you deploy

1. Set `APP_URL` to the real domain so embed snippets point there.
2. Add the Razorpay webhook endpoint described above, using live-mode keys and plans (run `npm run razorpay:plans` again with live keys).
3. Sign up with an email listed in `ADMIN_EMAILS`.
4. Back up `/data/filewell.db`. For example, `sqlite3 /data/filewell.db ".backup backup.db"` on a cron, or [Litestream](https://litestream.io) to S3.

### Scaling past the MVP

- **More than one server instance:** move from SQLite to Postgres with pgvector. All SQL is in `src/lib` and the route handlers. Also move the in-memory rate limiter (`src/lib/ratelimit.ts`) to Redis.
- **Large knowledge bases:** retrieval scores every chunk of an assistant in memory. That is fast up to roughly tens of thousands of chunks per assistant. Beyond that, use a vector index such as pgvector, sqlite-vec or Qdrant.
- **Big uploads:** ingestion runs inside the request. Move it to a background job queue if you need multi-hundred-page PDFs.

---

## How a chat turn works

1. The server checks the owner's monthly message limit (`src/lib/usage.ts`).
2. It retrieves the top 5 chunks for the question from that assistant's knowledge base (`src/lib/rag.ts`).
3. It sends Claude the platform RAG instructions, the assistant's system prompt, the last 20 messages, and the new question wrapped with a `<knowledge_base>` block (`src/lib/llm.ts`, `src/lib/chat.ts`).
4. Tokens stream to the browser as NDJSON events (`meta` → `text`… → `done`).
5. The answer, its sources and the token usage are saved. The conversation then shows up in the assistant's inbox and in the admin view.

## Scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Dev server on :3000 |
| `npm run build` / `npm start` | Production build and server |
| `npm run lint` | Type-check (`tsc --noEmit`) |
| `npm run make-admin -- <email>` | Give an existing user the admin role |
| `npm run razorpay:plans` | Create the four Razorpay plans and print their IDs |
