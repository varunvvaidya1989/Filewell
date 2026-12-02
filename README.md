# Filewell

**White-label AI assistants for agencies.** Give every client a branded AI assistant trained on their own documents, embed it on their website with one script tag, watch every conversation, and charge for it.

Filewell is a lean, self-hostable MVP: one Next.js app, one SQLite file, any LLM via Vercel AI Gateway for chat, and Razorpay for subscription billing in Indian Rupees.

---

## Features

| Area | What you get |
| --- | --- |
| **Chat** | Streaming AI responses, Markdown rendering, a stop button, and multi-conversation history (rename and delete) per assistant |
| **Characters** | Every assistant gets its own character: a name unique within the account (with a suggest button), a role, one of five personality styles, and a generated illustrated avatar (shuffle for a new look, or use your own image). The character greets visitors from the website launcher, appears in the widget and chat, and the AI answers in character |
| **Persona** | An editable system prompt per assistant, a welcome message, and the option to load a system prompt from your saved prompts |
| **Knowledge base (RAG)** | Upload PDF, TXT, MD, CSV, JSON or HTML files (up to 10 MB), import public URLs, or paste text. Sources are chunked, embedded and retrieved for every question, and answers cite them as `[1]`, `[2]`. Documents are split by section (each passage keeps its heading, tables keep their header row, CSV rows keep the column header), and the original text is kept so documents can be re-split automatically if the splitting improves |
| **Saved prompts** | A reusable prompt library you can insert into any chat from the input bar |
| **Widget** | A `<script>` chat bubble, an inline `<iframe>`, or a hosted share link. Each one carries the client's name, logo and colour. You can rotate its public key or switch it off |
| **Installable app and share kit** | Every assistant's share link is also an installable app: its own name, icon (the character on the brand colour), theme colour and offline screen. Visitors tap **Install** in the chat header (Android, desktop Chrome/Edge) or follow the **Share → Add to Home Screen** hint (iPhone); no app store needed. **Embed & share → App and share kit** has the QR code (PNG, or SVG for printing), a printable poster in any of the 9 languages, and ready-made share messages for WhatsApp, SMS and email. Rotating the public key breaks installed apps and printed QR codes. Files under `src/app/widget/[key]/` (manifest, app-icon, sw.js, qr, poster) and `src/lib/app-install.ts` |
| **Chat history and About screen** | The share-link app and website chat have **Chat**, **History** and **About** tabs. History lists the visitor's earlier chats on that device (newest first, up to 50), and any of them can be reopened and continued; **New chat** starts a fresh one. Chats are tied to a random ID stored on the visitor's device, so only that device can list them. About shows the business details entered under **Knowledge → Business details** (description, phone, email, website, address, Google Maps link, opening hours), with one-tap Call, WhatsApp, Directions, Website and Email buttons, and only appears once something is filled in. The assistant is also given these details, so it answers "what's your number?" or "where are you?" correctly and doesn't make up contact details. Clients with **Edit knowledge** can keep them up to date. Logic in `src/lib/business.ts` |
| **White-label** | The Agency plan removes the "Powered by Filewell" line |
| **WhatsApp channel** | Connect a client's WhatsApp Business number (Meta WhatsApp Cloud API) so their character answers WhatsApp messages from the same knowledge base. Each assistant gets its own webhook, credentials are stored encrypted, and WhatsApp chats appear in the inbox. Growth and Agency plans |
| **WhatsApp hand-off** | A person from the business can take over any WhatsApp chat. When a customer asks for a person ("talk to someone from your team", "kisi insaan se baat karni hai", or the same in any supported language), they get an acknowledgement in their language, the AI pauses for that chat, and it's flagged **Needs reply** in the inbox (with a count on the Inbox tab). In the inbox, **Take over** / **Hand back to AI** and a reply box send messages on WhatsApp; the chat updates live. Replies are only allowed within WhatsApp's 24-hour customer-service window. If nobody from the business replies for 2 hours, the AI answers the customer's next message. The AI sees the team's replies when it takes over again, and they don't count towards the plan. Agencies can let clients reply with the **Reply on WhatsApp** permission. Logic in `src/lib/handoff.ts` |
| **Analytics** | Account dashboard (`/app/analytics`) for the last 7, 30 or 90 days, for all assistants or one. Shows conversations, customer questions, people helped, the share of replies answered from the knowledge base, and after-hours questions (outside Mon–Sat 9am–6pm IST), each compared with the previous period. Also includes questions per day by channel (with a table view), a busiest-hours heatmap, a per-assistant table, and a knowledge-gaps list of recent questions answered without any source. Playground tests are excluded and times are in IST |
| **Inbox** | Each assistant has a conversation inbox covering the widget and the playground |
| **Client logins** | On **Clients** (`/app/clients`), an agency invites the business an assistant is for. The agency copies a single-use invite link (valid 7 days) and sends it; the client sets a password and sees only the assistants shared with them. Per assistant, the agency chooses **Edit knowledge** (documents and the chat playground), **Read inbox** (widget and WhatsApp chats) and **Reply on WhatsApp** (take over chats and reply to customers). Clients never see settings, branding, embed code, WhatsApp setup, analytics or billing, and documents show who added them. If a client forgets their password, the agency creates a single-use reset link (24 hours) from the same page; setting a new password logs them out everywhere else. Growth includes 5 client logins, Agency 50. Access rules live in `src/lib/access.ts`; invites in `src/lib/clients.ts` |
| **Languages** | The website widget, launcher and WhatsApp replies speak English, Hindi, Marathi, Bengali, Tamil, Telugu, Kannada, Gujarati and Malayalam. Each assistant picks **Auto** (the visitor's browser language) or a fixed language under **Persona & brand → Language**. WhatsApp uses the fixed language or the script the customer writes in. **Translate with AI** fills in the welcome message for every language, and each translation can be edited. The AI replies in the language and script the visitor uses, including Hinglish, and finds answers in English documents for questions asked in Indian languages. Fixed text lives in `src/lib/i18n/widget.ts`; have a native speaker review a language before relying on it |
| **Guardrails** | On by default for every assistant (**Persona & brand → Guardrails**). Four layers: fixed patterns refuse obvious attempts to make the assistant ignore or reveal its instructions; a small, fast model screens each message and blocks off-topic requests, manipulation and abuse (it runs alongside the main answer, which is held back until it says yes, so it adds almost no delay); replies that start repeating the assistant's instructions are cut off while streaming; and each finished reply is checked for off-topic answers, business facts not in the knowledge base, revealed instructions and unsafe advice. Blocked turns get a polite refusal in the visitor's language, don't count towards the monthly message limit, and are flagged with the reason in the inbox and playground. WhatsApp replies are only sent after the final check; on the website a failed reply is swapped for the refusal when it finishes. Logic in `src/lib/guardrails.ts` |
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
| WhatsApp channel | — | ✓ | ✓ |
| Remove Filewell branding | — | — | ✓ |

Limits are read from `src/lib/plans.ts`. The amount actually charged is the amount of the Razorpay plan, so if you change a price, also create a new Razorpay plan (see below) and update the `RAZORPAY_PLAN_*` variable.

---

## Tech stack

- **Next.js 16** (App Router, route handlers), **React 19**, **Tailwind CSS 4**
- **SQLite** via `better-sqlite3`. One file, no database server, created and migrated automatically on first run
- **Vercel AI Gateway** via the AI SDK (`ai`). Default model is `anthropic/claude-sonnet-5.5` (switch to any gateway model with `AI_GATEWAY_MODEL`), streamed, with prompt caching and optional gateway model fallbacks
- **Embeddings** are pluggable:
  - With `AI_GATEWAY_API_KEY` set, Filewell uses dense embeddings through Vercel AI Gateway (default `google/gemini-embedding-001`, change with `AI_GATEWAY_EMBEDDING_MODEL`). Gemini is the default because it matches questions asked in Hindi, Tamil, Marathi, Bengali or Telugu to English documents; in testing, OpenAI's models missed most of them.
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

- **No `AI_GATEWAY_API_KEY` yet?** The app runs in **demo mode**. The chat streams back the passages it retrieved from your knowledge base, so you can click through every feature before you add a key.
- **Become admin:** put your email in `ADMIN_EMAILS` before you sign up (or log in again afterwards), or run `npm run make-admin -- you@example.com`.
- The database lives at `./data/filewell.db`. Delete that file to start over.

To run a production build locally, use `npm run build && npm start`. This needs `AUTH_SECRET` to be set.

---

## Environment variables

| Variable | Required | Description |
| --- | --- | --- |
| `AUTH_SECRET` | **prod** | Long random string used to sign session cookies and encrypt stored WhatsApp credentials. Generate one with `openssl rand -base64 32`. Changing it logs everyone out and means WhatsApp tokens must be re-entered. Dev falls back to an insecure default |
| `APP_URL` | **prod** | Public URL with no trailing slash, e.g. `https://filewell.example.com`. Used in embed snippets |
| `AI_GATEWAY_API_KEY` | for real AI | From https://vercel.com/ai-gateway. Without it, the app runs in demo mode |
| `AI_GATEWAY_MODEL` | no | Defaults to `anthropic/claude-sonnet-5.5` (the pilot ceiling; use `anthropic/claude-haiku-5.5` to cut costs further) |
| `AI_GATEWAY_FALLBACK_MODELS` | no | Comma-separated models the gateway falls back to |
| `AI_EFFORT` | no | Reasoning effort: `low` / `medium` (default) / `high` / `xhigh` / `max` |
| `AI_GATEWAY_GUARD_MODEL` | no | Small, fast model for the guardrail checks. Defaults to `google/gemini-3.5-flash-lite`, with `anthropic/claude-haiku-5.5` as automatic backup |
| `AI_GATEWAY_EMBEDDING_MODEL` | no | Embedding model for knowledge retrieval. Defaults to `google/gemini-embedding-001` (768 dimensions) |
| `AI_GATEWAY_EMBEDDING_MIN_SCORE` | no | Minimum similarity for a passage to be used. Defaults per model: `0.52` for Gemini, `0.2` for OpenAI |
| `RAZORPAY_KEY_ID` | for billing | `rzp_test_...` while testing, `rzp_live_...` in production. Sent to the browser for Checkout |
| `RAZORPAY_KEY_SECRET` | for billing | The matching key secret. Server only |
| `RAZORPAY_WEBHOOK_SECRET` | for billing | The secret you type when creating the webhook in the Razorpay Dashboard |
| `RAZORPAY_PLAN_GROWTH_MONTHLY` · `_GROWTH_YEARLY` · `_AGENCY_MONTHLY` · `_AGENCY_YEARLY` | for billing | Razorpay plan IDs (`plan_...`), printed by `npm run razorpay:plans` |
| `WHATSAPP_GRAPH_VERSION` | no | Meta Graph API version for WhatsApp calls. Defaults to `v23.0`; raise it when Meta retires that version |
| `ADMIN_EMAILS` | no | Comma-separated emails that get the admin role |
| `DATABASE_PATH` | no | SQLite file path. Defaults to `./data/filewell.db`. Point it at a persistent volume in production |

> **Switching embedders:** every chunk records which embedder produced it, and retrieval only compares vectors from the active embedder. When the embedder changes (for example you add `AI_GATEWAY_API_KEY` or change `AI_GATEWAY_EMBEDDING_MODEL`), each assistant's existing sources are re-embedded automatically on its next chat. No re-import needed.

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

## WhatsApp channel

Each assistant can answer on its client's own WhatsApp Business number through Meta's official **WhatsApp Cloud API**. The client (or you, for them) owns the Meta app and the number, and Meta bills WhatsApp conversation charges to that Meta account. Filewell doesn't need Meta partner status.

The assistant's **WhatsApp** tab walks through setup:

1. At [developers.facebook.com](https://developers.facebook.com/apps), create an app of type **Business** and add the **WhatsApp** product.
2. In **WhatsApp → API Setup**, add the business phone number (or use Meta's free test number) and copy its **Phone number ID**.
3. Create a permanent access token: **Business Settings → System users** → add a system user, assign the app, and generate a token with `whatsapp_business_messaging` and `whatsapp_business_management`. Temporary tokens from the API Setup page expire after 24 hours.
4. Copy the **App secret** from **App settings → Basic**.
5. Paste the phone number ID, token and app secret into the WhatsApp tab and save. The token and secret are encrypted (AES-256-GCM) before they are stored.
6. The tab then shows a **Callback URL** (`https://YOUR_DOMAIN/api/whatsapp/<id>`) and a **Verify token**. In **WhatsApp → Configuration → Webhook**, paste both, click **Verify and save**, and subscribe to the **messages** field.
7. Send a WhatsApp message to the number. The status changes to **Live** when the first message arrives.

**How it behaves**

- Text messages (and button or list replies) go through the same pipeline as the widget: knowledge-base retrieval, the character's personality, and the AI model. Replies are converted to WhatsApp formatting (`*bold*`, bullets, citation markers removed) and split at 4,000 characters.
- Messages from the same number within 24 hours continue one conversation. After that, a new conversation starts. Conversations appear in the inbox under **WhatsApp**, labelled with the sender's WhatsApp profile name and a masked number.
- Images, voice notes and other media get a polite "text only for now" reply.
- Every webhook is checked against Meta's `X-Hub-Signature-256` signature. Duplicate deliveries are ignored, and each sender is limited to 15 messages a minute.
- WhatsApp replies count towards the account's monthly message limit. If the limit is reached, the customer gets a generic "can't answer right now" message rather than a billing error.
- **Pause** stops replies without disconnecting. **Send test** sends Meta's pre-approved `hello_world` template to check the number and token.
- When the channel is connected, the website widget shows a WhatsApp button that opens `wa.me/<number>`.
- Filewell only replies to incoming messages, inside WhatsApp's 24-hour customer-service window. It doesn't send marketing or other business-initiated messages, which would need approved templates.

Meta can't reach `localhost`. To test locally, expose port 3000 with a tunnel such as `ngrok http 3000` and set `APP_URL` to the tunnel URL before you copy the callback URL.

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

### Option A — Fly.io with GitHub Actions (recommended)

The repository includes `.github/workflows/fly-deploy.yml`. It builds on Fly's remote builders and deploys to a single machine with a 1 GB volume in Mumbai (`bom`). You don't need to install anything locally.

**1. Fly.io account and token**

1. Sign up at [fly.io](https://fly.io) and add a payment method. Fly requires one even for small apps.
2. Create an API token that can create apps, for example with `fly tokens create org` if you have the CLI, or from the **Tokens** page of your organization in the Fly dashboard. A *deploy* token is limited to one existing app, so it can't do the first-time setup.

**2. GitHub settings** (repository → *Settings → Secrets and variables → Actions*)

| Type | Name | Value |
| --- | --- | --- |
| Variable | `FLY_APP_NAME` | A globally unique name, e.g. `filewell-northstar`. The site will be at `https://<name>.fly.dev` |
| Variable | `FLY_REGION` | Optional. Defaults to `bom` (Mumbai) |
| Variable | `FLY_ORG` | Optional. Defaults to `personal` |
| Secret | `FLY_API_TOKEN` | The token from step 1 |
| Secret | `AI_GATEWAY_API_KEY` | Your Vercel AI Gateway API key |
| Secret | `ADMIN_EMAILS` | Your email, to get the admin console |
| Secret | `RAZORPAY_*`, `APP_URL` | Optional. Same meaning as in [Environment variables](#environment-variables). `APP_URL` defaults to `https://<name>.fly.dev` |

**3. First deploy.** Go to *Actions → Deploy to Fly.io → Run workflow* and tick **First-time setup**. The workflow:

- creates the app and the `filewell_data` volume if they don't exist;
- generates `AUTH_SECRET` on Fly the first time only (it's never regenerated, so logins and stored WhatsApp tokens survive redeploys);
- copies your GitHub secrets to Fly;
- deploys, then checks that `/api/health` responds.

**4. Afterwards**

- Every push to the default branch deploys automatically.
- To change a secret, update it in GitHub and run the workflow again with **First-time setup** ticked.
- Until `FLY_APP_NAME` is set, the workflow skips itself, so pushes don't fail.

**Manual alternative** (with [flyctl](https://fly.io/docs/flyctl/install/) installed):

```bash
fly apps create <your-app>
fly volumes create filewell_data --app <your-app> --region bom --size 1
fly secrets set --app <your-app> AUTH_SECRET=$(openssl rand -base64 32) \
  APP_URL=https://<your-app>.fly.dev AI_GATEWAY_API_KEY=... ADMIN_EMAILS=you@example.com
fly deploy --app <your-app> --ha=false
```

Always deploy with `--ha=false`. SQLite lives on one volume, so the app must run as exactly one machine.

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
3. It sends the model the platform RAG instructions, the assistant's system prompt, the last 20 messages, and the new question wrapped with a `<knowledge_base>` block (`src/lib/llm.ts`, `src/lib/chat.ts`).
4. Tokens stream to the browser as NDJSON events (`meta` → `text`… → `done`).
5. The answer, its sources and the token usage are saved. The conversation then shows up in the assistant's inbox and in the admin view.

## Scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Dev server on :3000 |
| `npm run build` / `npm start` | Production build and server |
| `npm run lint` | Type-check (`tsc --noEmit`) |
| `npm test` | Run the test suite (Vitest). Needs Node 22, the version in `.nvmrc`, because the tests use the real SQLite driver |
| `npm run make-admin -- <email>` | Give an existing user the admin role |
| `npm run set-plan -- <email> <plan>` (`free`, `growth` or `agency`) | Change a user's plan without Razorpay, e.g. for testing. On Fly, run **Actions → Admin: set plan** in GitHub (it needs the same `FLY_APP_NAME` variable and `FLY_API_TOKEN` secret as the deploy workflow), or from your computer: `fly ssh console -a <app> -C "env DATABASE_PATH=/data/filewell.db node /app/scripts/set-plan.mjs <email> agency"` |
| `npm run reset-link -- <email>` | Print a single-use password reset link (24 hours) for any account, e.g. an agency owner who forgot their password. Uses `APP_URL` for the link. On Fly: `fly ssh console -C "node scripts/reset-link.mjs <email>"` |
| `npm run razorpay:plans` | Create the four Razorpay plans and print their IDs |
