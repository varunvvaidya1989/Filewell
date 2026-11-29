# Filewell

**White-label AI assistants for agencies.** Give every client a branded AI assistant trained on their own documents, embed it on their website with one script tag, watch every conversation, and charge for it.

Filewell is a lean, self-hostable MVP: one Next.js app, one SQLite file, Claude for chat, and Stripe for billing.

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
| **Billing** | Stripe Checkout for subscriptions, the Customer Portal, and a webhook that keeps each user's plan in sync |
| **Auth** | Email and password (bcrypt) with signed, httpOnly JWT session cookies |
| **Landing page** | Hero, features, how it works, pricing, FAQ and CTA. Works on mobile |

### Plans (edit in `src/lib/plans.ts`)

| | Starter (free) | Agency ($49/mo) |
|---|---|---|
| Assistants | 1 | 25 |
| AI messages / month | 100 | 5,000 |
| Knowledge sources | 10 | 500 |
| Remove Filewell branding | — | ✓ |

The price shown on the page is display text only. What a customer is actually charged comes from the Stripe Price you set in `STRIPE_PRICE_ID`.

---

## Tech stack

- **Next.js 16** (App Router, route handlers), **React 19**, **Tailwind CSS 4**
- **SQLite** via `better-sqlite3`. One file, no database server, created and migrated automatically on first run
- **Claude** via the official `@anthropic-ai/sdk`. Default model is `claude-opus-5-5`, streamed, with prompt caching and server-side refusal fallback turned on
- **Embeddings** are pluggable:
  - With `VOYAGE_API_KEY` set, Filewell uses [Voyage AI](https://www.voyageai.com/) dense embeddings (recommended for production).
  - Without it, Filewell uses a built-in local lexical embedding. It needs no key and works offline, and is good enough for small knowledge bases.
- **Stripe** for subscriptions, `jose` for JWTs, `bcryptjs` for password hashing, `unpdf` for PDF text extraction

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
  lib/                       db, auth, chat/RAG pipeline, embeddings, ingest, stripe, usage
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
| `APP_URL` | **prod** | Public URL with no trailing slash, e.g. `https://filewell.example.com`. Used in Stripe redirects and embed snippets |
| `ANTHROPIC_API_KEY` | for real AI | From https://console.anthropic.com. Without it, the app runs in demo mode |
| `ANTHROPIC_MODEL` | no | Defaults to `claude-opus-5-5` |
| `CLAUDE_EFFORT` | no | `low` · `medium` (default) · `high` · `xhigh` · `max`. Lower is faster and cheaper |
| `VOYAGE_API_KEY` | no | Turns on Voyage embeddings. Re-import your sources after switching (see below) |
| `VOYAGE_MODEL` | no | Defaults to `voyage-3.5-lite` |
| `STRIPE_SECRET_KEY` | for billing | `sk_test_...` in test mode |
| `STRIPE_PRICE_ID` | for billing | The recurring Price for the Agency plan (`price_...`) |
| `STRIPE_WEBHOOK_SECRET` | for billing | `whsec_...` from the Stripe CLI or Dashboard webhook endpoint |
| `ADMIN_EMAILS` | no | Comma-separated emails that get the admin role |
| `DATABASE_PATH` | no | SQLite file path. Defaults to `./data/filewell.db`. Point it at a persistent volume in production |

> **Switching embedders:** every chunk records which embedder produced it, and retrieval only compares vectors from the active embedder. If you add `VOYAGE_API_KEY` after you have already imported sources, delete those sources and import them again.

---

## Stripe (test mode) setup

1. In the [Stripe Dashboard](https://dashboard.stripe.com/test/products) (with **Test mode** on), create a product called "Agency" with a **recurring monthly price**, e.g. $49. Copy the price ID (`price_...`) into `STRIPE_PRICE_ID`.
2. Copy your test secret key (`sk_test_...`) into `STRIPE_SECRET_KEY`.
3. Forward webhooks to your machine:
   ```bash
   stripe login
   stripe listen --forward-to localhost:3000/api/stripe/webhook
   ```
   Put the `whsec_...` that it prints into `STRIPE_WEBHOOK_SECRET`, then restart `npm run dev`.
4. In the app, go to **Plan & billing → Upgrade to Agency** and pay with the test card `4242 4242 4242 4242` (any future expiry date, any CVC). The webhook switches your account to Agency within a few seconds.
5. **Manage billing** opens the Stripe Customer Portal. Turn the portal on once at *Settings → Billing → Customer portal*. When a subscription is cancelled, the account drops back to Starter automatically.

In production, add a webhook endpoint at `https://YOUR_DOMAIN/api/stripe/webhook` for these events: `checkout.session.completed`, `customer.subscription.created`, `customer.subscription.updated` and `customer.subscription.deleted`.

---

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

### Option A — Fly.io (recommended, about $5/month)

```bash
fly launch --no-deploy                          # pick an app name and region (keeps fly.toml)
fly volumes create filewell_data --size 1
fly secrets set AUTH_SECRET=$(openssl rand -base64 32) \
  APP_URL=https://<your-app>.fly.dev \
  ANTHROPIC_API_KEY=sk-ant-... \
  STRIPE_SECRET_KEY=sk_test_... STRIPE_PRICE_ID=price_... STRIPE_WEBHOOK_SECRET=whsec_... \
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

1. Set `APP_URL` to the real domain so embed snippets and Stripe redirects point there.
2. Add the Stripe webhook endpoint described above.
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
