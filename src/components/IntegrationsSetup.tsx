"use client";
import { useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, Check, CreditCard, Loader2, RefreshCw, ShoppingBag, Trash2, Users, X } from "lucide-react";
import { api } from "@/lib/client";
import type { integrationsSetup } from "@/lib/integrations-admin";
import { Badge, Button, Card, Input, Label, PageHeader, cx } from "./ui";

type Setup = ReturnType<typeof integrationsSetup>;
type Msg = { tone: "ok" | "error"; text: string } | null;

const STATUS_TONE: Record<string, "green" | "amber" | "red" | "slate"> = {
  connected: "green",
  degraded: "amber",
  needs_review: "amber",
  needs_reconnect: "red",
  unreachable: "red",
  disabled: "slate",
};
const STATUS_LABEL: Record<string, string> = {
  connected: "Connected",
  degraded: "Some errors",
  needs_review: "Check needed",
  needs_reconnect: "Key refused",
  unreachable: "Not responding",
  disabled: "Off",
};
const LINK_STATUS: Record<string, string> = { created: "Not paid", partially_paid: "Part paid", paid: "Paid", expired: "Expired", cancelled: "Cancelled" };

const inr = (paise: number) => new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: paise % 100 ? 2 : 0 }).format(paise / 100);

// ---------------------------------------------------------------------------
// Building blocks
// ---------------------------------------------------------------------------

function Switch({ on, onChange, label, disabled, busy }: { on: boolean; onChange: (on: boolean) => void; label: string; disabled?: boolean; busy?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      aria-busy={busy}
      disabled={disabled || busy}
      onClick={() => onChange(!on)}
      className={cx(
        "relative h-6 w-11 shrink-0 rounded-full transition-colors duration-200 outline-offset-4 before:absolute before:-inset-2.5 before:content-[''] disabled:cursor-not-allowed disabled:opacity-50",
        on ? "bg-brand-600" : "bg-slate-300",
      )}
    >
      <span className={cx("absolute top-0.5 grid h-5 w-5 place-items-center rounded-full bg-white shadow transition-all duration-200", on ? "left-[22px]" : "left-0.5")}>
        {busy && <Loader2 size={12} className="animate-spin text-slate-500" aria-hidden />}
      </span>
    </button>
  );
}

function Message({ msg }: { msg: Msg }) {
  if (!msg) return null;
  return (
    <p role={msg.tone === "error" ? "alert" : "status"} className={cx("text-sm", msg.tone === "error" ? "text-red-600" : "text-emerald-700")}>
      {msg.text}
    </p>
  );
}

/** What the integration lets the assistant do, and the one thing it never does. */
function Capabilities({ can, never }: { can: string[]; never: string }) {
  return (
    <ul className="grid gap-1.5 text-sm text-slate-600 sm:grid-cols-2">
      {can.map((c) => (
        <li key={c} className="flex gap-2">
          <Check size={15} className="mt-0.5 shrink-0 text-emerald-600" aria-hidden /> {c}
        </li>
      ))}
      <li className="flex gap-2 text-slate-500">
        <X size={15} className="mt-0.5 shrink-0 text-slate-400" aria-hidden /> {never}
      </li>
    </ul>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-2">
      <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">{title}</h3>
      {children}
    </section>
  );
}

/**
 * One integration: a header row (icon, name, summary, status, switch) and, only while it's on, the
 * details. Off with a connection = paused (kept, not used). Off without one = nothing to set up yet.
 */
function IntegrationCard(o: {
  icon: ReactNode;
  tint: string;
  name: string;
  summary: string;
  badges?: ReactNode;
  on: boolean;
  onToggle?: (on: boolean) => void;
  switchDisabled?: boolean;
  busy?: boolean;
  offNote?: string;
  /** Shown whether the card is open or not (a failed "turn on" leaves it closed). */
  msg?: Msg;
  children?: ReactNode;
}) {
  const id = `int-${o.name.toLowerCase().replace(/\W+/g, "-")}`;
  return (
    <Card className={cx("overflow-hidden transition-shadow", o.on && "ring-1 ring-brand-100")}>
      <div className="flex items-start gap-4 p-5">
        <div className={cx("grid h-10 w-10 shrink-0 place-items-center rounded-lg", o.tint)} aria-hidden>
          {o.icon}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 id={id} className="font-semibold text-slate-900">
              {o.name}
            </h2>
            {o.badges}
          </div>
          <p className="mt-0.5 text-sm text-slate-500">{o.on || !o.offNote ? o.summary : o.offNote}</p>
        </div>
        {o.onToggle ? (
          <Switch on={o.on} onChange={o.onToggle} label={`${o.name}: ${o.on ? "on" : "off"}`} disabled={o.switchDisabled} busy={o.busy} />
        ) : (
          <Badge tone="slate">Coming soon</Badge>
        )}
      </div>
      {o.on && o.children ? (
        <div className="space-y-5 border-t border-slate-100 bg-slate-50/40 p-5" role="region" aria-labelledby={id}>
          {o.children}
          <Message msg={o.msg ?? null} />
        </div>
      ) : (
        o.msg && (
          <div className="px-5 pb-4">
            <Message msg={o.msg} />
          </div>
        )
      )}
    </Card>
  );
}

/** Runs an API call that returns the new setup, with a busy flag and a message. */
function useAction(setSetup: (s: Setup) => void) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<Msg>(null);
  async function act(what: string, fn: () => Promise<Setup>, ok: string | null) {
    setBusy(what);
    setMsg(null);
    try {
      setSetup(await fn());
      if (ok) setMsg({ tone: "ok", text: ok });
      router.refresh();
      return true;
    } catch (e) {
      setMsg({ tone: "error", text: (e as Error).message });
      return false;
    } finally {
      setBusy(null);
    }
  }
  return { busy, msg, act };
}

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

export function IntegrationsSetup({ assistantId, initial, canUse }: { assistantId: string; initial: Setup; canUse: boolean }) {
  const [setup, setSetup] = useState(initial);
  const base = `/api/assistants/${assistantId}`;
  const shared = {
    setup,
    setSetup,
    canUse,
    reload: () => api<Setup>(`${base}/integrations/shopify`),
    disconnectUrl: (id: string) => `${base}/connections?connection=${id}`,
  };
  const live = [setup.shopify, setup.razorpay].filter((x) => x?.enabled).length;

  return (
    <div>
      <PageHeader
        title="Integrations"
        description="Connect the tools your business already uses. The assistant only uses integrations that are turned on, and you can pause one at any time without losing its setup."
        actions={<Badge tone={live ? "green" : "slate"}>{live ? `${live} on` : "None on"}</Badge>}
      />
      <div className="space-y-4">
        {!canUse && (
          <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">Integrations need the Growth or Agency plan. Upgrade in Billing to turn them on.</p>
        )}
        {setup.alerts.length > 0 && (
          <ul className="space-y-1 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900" role="status">
            {setup.alerts.map((a) => (
              <li key={a.id} className="flex gap-2">
                <AlertTriangle size={15} className="mt-0.5 shrink-0" aria-hidden /> {a.message}
              </li>
            ))}
          </ul>
        )}
        <ShopifyCard {...shared} url={`${base}/integrations/shopify`} />
        <RazorpayCard {...shared} url={`${base}/integrations/razorpay`} />
        <IntegrationCard
          icon={<Users size={20} />}
          tint="bg-red-50 text-red-600"
          name="Zoho CRM"
          summary="Save leads from chats, look up a customer, and add notes to their record."
          on={false}
        />
      </div>
    </div>
  );
}

type CardProps = { setup: Setup; setSetup: (s: Setup) => void; url: string; reload: () => Promise<Setup>; disconnectUrl: (id: string) => string; canUse: boolean };

// ---------------------------------------------------------------------------
// Shopify
// ---------------------------------------------------------------------------

function ShopifyCard({ setup, setSetup, url, reload, disconnectUrl, canUse }: CardProps) {
  const { busy, msg, act } = useAction(setSetup);
  const s = setup.shopify;
  // Not connected yet: the switch just opens the setup form.
  const [open, setOpen] = useState(false);
  const [shop, setShop] = useState("");
  const [country, setCountry] = useState("IN");
  const on = s ? s.enabled : open;

  function toggle(next: boolean) {
    if (!s) return setOpen(next);
    act("toggle", () => api<Setup>(url, { method: "PATCH", json: { enabled: next } }), next ? "Shopify is on. The assistant searches your store again." : null);
  }
  async function disconnect() {
    if (!s || !window.confirm(`Disconnect ${s.shop}? The assistant stops searching your products, and the setup is removed.`)) return;
    if (await act("disconnect", async () => {
      await api(disconnectUrl(s.id), { method: "DELETE" });
      return reload();
    }, "Store disconnected.")) setOpen(false);
  }

  return (
    <IntegrationCard
      icon={<ShoppingBag size={20} />}
      tint="bg-emerald-50 text-emerald-700"
      name="Shopify"
      summary="Answer product, price, stock and policy questions from your store, and send checkout links."
      offNote={s ? `Paused. ${s.shop} stays connected; the assistant doesn't use it.` : undefined}
      badges={s && s.enabled && <Badge tone={STATUS_TONE[s.status] || "slate"}>{STATUS_LABEL[s.status] || s.status}</Badge>}
      on={on}
      onToggle={toggle}
      switchDisabled={!canUse && !on}
      busy={busy === "toggle"}
      msg={msg}
    >
      <Section title="What the assistant can do">
        <Capabilities
          can={["Search products, prices, sizes and stock, live", "Answer return and shipping questions from your policies", "Send a checkout link: customers pay on your store"]}
          never="Never places or changes orders"
        />
      </Section>

      {s ? (
        <Section title="Connection">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
            <a className="font-medium text-brand-700 underline underline-offset-2" href={`https://${s.shop}`} target="_blank" rel="noreferrer">
              {s.shop}
            </a>
            <span className="text-slate-500">
              {s.country}
              {s.currency ? ` · ${s.currency}` : ""}
            </span>
          </div>
          {s.status === "needs_review" && (
            <p className="text-sm text-amber-800">
              Shopify changed {s.changed.length ? s.changed.join(", ") : "the tools Filewell uses"}. The assistant won&apos;t search the store until you check it again (a test search runs first).
            </p>
          )}
          {s.status === "unreachable" && <p className="text-sm text-red-700">The store isn&apos;t responding. Filewell keeps trying every 15 minutes.</p>}
          <div className="flex flex-wrap gap-2 pt-1">
            <Button variant="secondary" disabled={!!busy || !canUse} onClick={() => act("check", () => api<Setup>(url, { method: "PUT" }), "Checked. Everything works.")}>
              <RefreshCw size={15} className={cx(busy === "check" && "animate-spin")} aria-hidden /> Check again
            </Button>
            <Button variant="ghost" disabled={!!busy} onClick={disconnect}>
              <Trash2 size={15} aria-hidden /> Disconnect
            </Button>
          </div>
        </Section>
      ) : (
        <Section title="Connect your store">
          <p className="text-sm text-slate-500">No Shopify login needed: the assistant reads the public storefront your website already shows.</p>
          <form
            className="grid items-end gap-3 sm:grid-cols-[1fr_7rem_auto]"
            onSubmit={(e) => {
              e.preventDefault();
              act("connect", () => api<Setup>(url, { method: "POST", json: { shop, country } }), "Store connected. The assistant can search your products now.");
            }}
          >
            <div>
              <Label hint="The address shoppers see, e.g. www.yourstore.com">Store address</Label>
              <Input value={shop} onChange={(e) => setShop(e.target.value)} placeholder="yourstore.myshopify.com" required />
            </div>
            <div>
              <Label hint="For prices">Country</Label>
              <Input value={country} maxLength={2} onChange={(e) => setCountry(e.target.value.toUpperCase())} />
            </div>
            <Button type="submit" disabled={!!busy || !canUse || !shop.trim()}>
              {busy === "connect" ? "Checking…" : "Connect"}
            </Button>
          </form>
          {setup.testProfile && <p className="text-xs text-slate-400">Development mode: calls use Shopify&apos;s public test profile because Shopify can&apos;t reach this server.</p>}
        </Section>
      )}
    </IntegrationCard>
  );
}

// ---------------------------------------------------------------------------
// Razorpay
// ---------------------------------------------------------------------------

function RazorpayCard({ setup, setSetup, url, reload, disconnectUrl, canUse }: CardProps) {
  const { busy, msg, act } = useAction(setSetup);
  const r = setup.razorpay;
  const [open, setOpen] = useState(false);
  const [keyId, setKeyId] = useState("");
  const [keySecret, setKeySecret] = useState("");
  const [replacing, setReplacing] = useState(false);
  const [maxAmount, setMaxAmount] = useState(String(r?.max_amount ?? 50000));
  const [expiryDays, setExpiryDays] = useState(String(r?.expiry_days ?? 7));
  const on = r ? r.enabled : open;

  function toggle(next: boolean) {
    if (!r) return setOpen(next);
    act("toggle", () => api<Setup>(url, { method: "PATCH", json: { enabled: next } }), next ? "Razorpay is on. The assistant can send payment links again." : null);
  }
  async function saveKey() {
    if (await act("key", () => api<Setup>(url, { method: "POST", json: { key_id: keyId.trim(), key_secret: keySecret.trim() } }), "Razorpay connected. The assistant can send payment links now.")) {
      setKeySecret("");
      setReplacing(false);
    }
  }
  async function disconnect() {
    if (!r || !window.confirm("Disconnect Razorpay? The stored key is deleted. Links already sent keep working.")) return;
    if (await act("disconnect", async () => {
      await api(disconnectUrl(r.id), { method: "DELETE" });
      return reload();
    }, "Razorpay disconnected.")) setOpen(false);
  }

  const keyForm = (
    <form
      className="grid items-end gap-3 sm:grid-cols-[1fr_1fr_auto]"
      onSubmit={(e) => {
        e.preventDefault();
        saveKey();
      }}
    >
      <div>
        <Label hint="Starts with rzp_test_ or rzp_live_">Key ID</Label>
        <Input value={keyId} onChange={(e) => setKeyId(e.target.value)} placeholder="rzp_test_…" autoComplete="off" spellCheck={false} required />
      </div>
      <div>
        <Label hint="Stored encrypted, never shown again">Key Secret</Label>
        <Input type="password" value={keySecret} onChange={(e) => setKeySecret(e.target.value)} autoComplete="new-password" required />
      </div>
      <Button type="submit" disabled={!!busy || !canUse || !keyId.trim() || !keySecret.trim()}>
        {busy === "key" ? "Checking…" : r ? "Save key" : "Connect"}
      </Button>
    </form>
  );

  return (
    <IntegrationCard
      icon={<CreditCard size={20} />}
      tint="bg-blue-50 text-blue-700"
      name="Razorpay"
      summary="Send payment links for amounts you set, and tell customers when their payment came through."
      offNote={r ? `Paused. Your key (${r.key_hint}) is kept; the assistant doesn't send payment links.` : undefined}
      badges={
        r &&
        r.enabled && (
          <>
            <Badge tone={STATUS_TONE[r.status] || "slate"}>{STATUS_LABEL[r.status] || r.status}</Badge>
            <Badge tone={r.mode === "test" ? "amber" : "green"}>{r.mode === "test" ? "Test mode" : "Live"}</Badge>
          </>
        )
      }
      on={on}
      onToggle={toggle}
      switchDisabled={!canUse && !on}
      busy={busy === "toggle"}
      msg={msg}
    >
      <Section title="What the assistant can do">
        <Capabilities
          can={["Send a payment link (UPI, cards, netbanking) after the customer confirms the amount", "Tell customers whether their payment came through"]}
          never="Never refunds, captures or moves money"
        />
      </Section>

      {r ? (
        <>
          <Section title="Connection">
            <p className="text-sm text-slate-600">
              API key <span className="font-mono text-slate-800">{r.key_hint}</span>
            </p>
            {r.status === "needs_reconnect" && <p className="text-sm text-red-700">Razorpay refused this key (it may have been regenerated). Enter the current key.</p>}
            {r.status === "needs_review" && (
              <p className="text-sm text-amber-800">
                Razorpay changed {r.changed.length ? r.changed.join(", ") : "the tools Filewell uses"}. The assistant won&apos;t send payment links until you check it again.
              </p>
            )}
            {(replacing || r.status === "needs_reconnect") && keyForm}
            <div className="flex flex-wrap gap-2 pt-1">
              <Button
                variant="secondary"
                disabled={!!busy || !canUse || r.status === "needs_reconnect"}
                onClick={() => act("check", () => api<Setup>(url, { method: "PUT" }), "Checked. Everything works.")}
              >
                <RefreshCw size={15} className={cx(busy === "check" && "animate-spin")} aria-hidden /> Check again
              </Button>
              {!replacing && r.status !== "needs_reconnect" && (
                <Button variant="ghost" disabled={!!busy} onClick={() => setReplacing(true)}>
                  Change key
                </Button>
              )}
              <Button variant="ghost" disabled={!!busy} onClick={disconnect}>
                <Trash2 size={15} aria-hidden /> Disconnect
              </Button>
            </div>
          </Section>

          <Section title="Limits">
            <form
              className="grid items-end gap-3 sm:grid-cols-[1fr_1fr_auto]"
              onSubmit={(e) => {
                e.preventDefault();
                act("limits", () => api<Setup>(url, { method: "PATCH", json: { max_amount: Number(maxAmount), expiry_days: Number(expiryDays) } }), "Limits saved.");
              }}
            >
              <div>
                <Label hint="Larger amounts go to your team instead">Largest amount (₹)</Label>
                <Input type="number" min={1} max={1000000} value={maxAmount} onChange={(e) => setMaxAmount(e.target.value)} />
              </div>
              <div>
                <Label hint="1 to 90 days">Links valid for (days)</Label>
                <Input type="number" min={1} max={90} value={expiryDays} onChange={(e) => setExpiryDays(e.target.value)} />
              </div>
              <Button type="submit" variant="secondary" disabled={!!busy}>
                {busy === "limits" ? "Saving…" : "Save limits"}
              </Button>
            </form>
          </Section>

          {r.links.length > 0 && (
            <Section title="Recent payment links">
              <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
                <table className="w-full text-sm">
                  <thead className="bg-slate-50 text-left text-xs text-slate-500">
                    <tr>
                      <th className="px-3 py-2 font-medium">Amount</th>
                      <th className="px-3 py-2 font-medium">For</th>
                      <th className="px-3 py-2 font-medium">Status</th>
                      <th className="px-3 py-2 font-medium">Made</th>
                    </tr>
                  </thead>
                  <tbody>
                    {r.links.map((l) => (
                      <tr key={l.id} className="border-t border-slate-100">
                        <td className="px-3 py-2 tabular-nums">
                          <a className="text-brand-700 underline underline-offset-2" href={l.short_url} target="_blank" rel="noreferrer">
                            {inr(l.amount)}
                          </a>
                        </td>
                        <td className="max-w-xs truncate px-3 py-2">{l.description}</td>
                        <td className="px-3 py-2">
                          <Badge tone={l.status === "paid" ? "green" : l.status === "created" || l.status === "partially_paid" ? "amber" : "slate"}>{LINK_STATUS[l.status] || l.status}</Badge>
                          {l.test && <span className="ml-1.5 text-xs text-slate-400">test</span>}
                        </td>
                        <td className="px-3 py-2 text-slate-500">{new Date(l.created_at).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Section>
          )}
        </>
      ) : (
        <Section title="Connect your account">
          <p className="text-sm text-slate-500">In the Razorpay Dashboard, go to Account &amp; Settings → API Keys and generate a key. Start with a test-mode key to try it out.</p>
          {keyForm}
        </Section>
      )}
    </IntegrationCard>
  );
}
