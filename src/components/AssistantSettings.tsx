"use client";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Check, Dices, Globe, ImageUp, Languages, Lock, Play, RotateCcw, ShieldCheck, Shuffle, Sparkles, Trash2, Wand2 } from "lucide-react";
import { LOCALES, TRANSLATED_LOCALES, WIDGET_LOCALES } from "@/lib/i18n/widget";
import { textOn } from "@/lib/color";
import { PERSONALITIES, avatarDataUri, pickCharacterName, randomSeed, type PersonalityId } from "@/lib/character";
import { api } from "@/lib/client";
import { Badge, Button, Card, Input, Label, Textarea } from "./ui";
import type { Assistant } from "@/lib/db";
import { CORNERS, FONTS, HEADER_STYLES, parseTheme, themeStyle, type Corners, type FontId, type HeaderStyle, type WidgetTheme } from "@/lib/widget-theme";
import { parseBusiness } from "@/lib/business";
import { Splash, useSplash, WidgetHeader } from "./WidgetChrome";

const LOGO_MAX_KB = 256;

type BrandSuggestion = {
  url: string;
  name: string;
  logo: string | null;
  color: string | null;
  accent: string | null;
  font: FontId;
  fontName: string;
  header: HeaderStyle;
};

export function AssistantSettings({
  assistant,
  canWhiteLabel,
  prompts,
  takenNames,
}: {
  assistant: Assistant;
  canWhiteLabel: boolean;
  prompts: { id: string; title: string; content: string }[];
  takenNames: string[];
}) {
  const router = useRouter();
  const [f, setF] = useState({
    name: assistant.name,
    system_prompt: assistant.system_prompt,
    welcome_message: assistant.welcome_message,
    brand_name: assistant.brand_name,
    brand_color: assistant.brand_color,
    logo_url: assistant.logo_url,
    hide_branding: !!assistant.hide_branding,
    guardrails: !!assistant.guardrails,
    character_name: assistant.character_name,
    character_role: assistant.character_role,
    personality: assistant.personality,
    avatar_seed: assistant.avatar_seed,
    widget_language: assistant.widget_language || "auto",
  });
  const parseTranslations = (json: string | null | undefined): Record<string, string> => {
    try {
      return JSON.parse(json || "{}") as Record<string, string>;
    } catch {
      return {};
    }
  };
  const [translations, setTranslations] = useState<Record<string, string>>(parseTranslations(assistant.welcome_translations));
  const [translationsDirty, setTranslationsDirty] = useState(false);
  const [translating, setTranslating] = useState(false);
  const welcomeDirty = f.welcome_message !== assistant.welcome_message;
  const avatar = f.logo_url || avatarDataUri(f.avatar_seed, f.brand_color);
  const nameTaken = takenNames.some((n) => n.toLowerCase() === f.character_name.trim().toLowerCase());
  const initialTheme = parseTheme(assistant.widget_theme);
  const [theme, setTheme] = useState<WidgetTheme>(initialTheme);
  const setT = <K extends keyof WidgetTheme>(k: K, v: WidgetTheme[K]) => {
    setTheme((t) => ({ ...t, [k]: v }));
    setSaved(false);
  };
  // The logo shown in the preview, and what to send on save (undefined: unchanged, "": remove, data URI: new).
  const [logo, setLogo] = useState<string | null>(initialTheme.logo ? `/api/widget/${encodeURIComponent(assistant.public_key)}/logo?v=${initialTheme.logo}` : null);
  const [logoChange, setLogoChange] = useState<string | undefined>(undefined);
  const fileRef = useRef<HTMLInputElement>(null);
  const [siteUrl, setSiteUrl] = useState(initialTheme.source || parseBusiness(assistant.business_profile).website || "");
  const [importing, setImporting] = useState(false);
  const [suggestion, setSuggestion] = useState<BrandSuggestion | null>(null);
  const [brandMsg, setBrandMsg] = useState("");
  const previewSplash = useSplash(false);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState("");
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => {
    setF((s) => ({ ...s, [k]: v }));
    setSaved(false);
  };

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError("");
    try {
      // Translations are only sent when edited here; a changed welcome message clears stale ones on the server.
      const { logo: _hash, ...themeChanges } = theme;
      void _hash;
      const { assistant: updated } = await api<{ assistant: Assistant }>(`/api/assistants/${assistant.id}`, {
        method: "PATCH",
        json: {
          ...f,
          ...(translationsDirty ? { welcome_translations: translations } : {}),
          widget_theme: themeChanges,
          ...(logoChange !== undefined ? { brand_logo: logoChange } : {}),
        },
      });
      setLogoChange(undefined);
      setTranslations(parseTranslations(updated.welcome_translations));
      setTranslationsDirty(false);
      setSaved(true);
      router.refresh();
    } catch (err) {
      setError((err as Error).message);
    }
    setSaving(false);
  }

  function changeLogo(dataUri: string | null) {
    setLogo(dataUri);
    setLogoChange(dataUri ?? "");
    setSaved(false);
  }

  function onLogoFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setBrandMsg("");
    if (file.size > LOGO_MAX_KB * 1024) return setBrandMsg(`That image is ${Math.round(file.size / 1024)} KB. Use one under ${LOGO_MAX_KB} KB (a PNG or SVG of your logo).`);
    const reader = new FileReader();
    reader.onload = () => changeLogo(String(reader.result));
    reader.onerror = () => setBrandMsg("Couldn't read that file.");
    reader.readAsDataURL(file);
  }

  async function matchWebsite() {
    setImporting(true);
    setBrandMsg("");
    setSuggestion(null);
    try {
      const r = await api<{ suggestion: BrandSuggestion }>(`/api/assistants/${assistant.id}/branding/import`, { method: "POST", json: { url: siteUrl } });
      setSuggestion(r.suggestion);
    } catch (err) {
      setBrandMsg((err as Error).message);
    }
    setImporting(false);
  }

  function applySuggestion(sg: BrandSuggestion) {
    if (sg.logo) changeLogo(sg.logo);
    if (sg.color) set("brand_color", sg.color);
    if (!f.brand_name.trim() && sg.name) set("brand_name", sg.name);
    setTheme((t) => ({ ...t, accent: sg.accent || "", font: sg.font, header: sg.logo ? sg.header : t.header, source: sg.url }));
    setSuggestion(null);
    setSaved(false);
    setBrandMsg("Applied. Check the preview, then save.");
    previewSplash.play();
  }

  async function translate() {
    setTranslating(true);
    setError("");
    try {
      const r = await api<{ translations: Record<string, string> }>(`/api/assistants/${assistant.id}/translate-welcome`, { method: "POST" });
      setTranslations(r.translations);
      setTranslationsDirty(false);
    } catch (err) {
      setError((err as Error).message);
    }
    setTranslating(false);
  }

  async function remove() {
    if (!confirm(`Delete "${assistant.name}" and its entire knowledge base and conversation history? This cannot be undone.`)) return;
    await api(`/api/assistants/${assistant.id}`, { method: "DELETE" });
    router.push("/app");
    router.refresh();
  }

  return (
    <form onSubmit={save} className="p-4 sm:p-8 max-w-6xl w-full mx-auto grid lg:grid-cols-[1fr_340px] gap-6 items-start">
      <div className="space-y-6">
        <Card className="p-5">
          <div className="flex items-center justify-between">
            <h2 className="font-semibold">Character</h2>
            <span className="text-xs text-slate-500">The face and name visitors chat with</span>
          </div>
          <div className="mt-4 flex flex-col sm:flex-row gap-6">
            <div className="flex flex-col items-center gap-2 shrink-0">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={avatar} alt="" className="h-28 w-28 rounded-full bg-white ring-4 ring-slate-100 object-cover" />
              <Button type="button" variant="secondary" className="text-xs px-2.5 py-1.5" disabled={!!f.logo_url} onClick={() => set("avatar_seed", randomSeed())}>
                <Shuffle size={13} /> New look
              </Button>
            </div>
            <div className="flex-1 space-y-4">
              <div className="grid sm:grid-cols-2 gap-4">
                <label className="block">
                  <Label hint="Unique across your assistants.">Character name</Label>
                  <div className="flex gap-2">
                    <Input value={f.character_name} onChange={(e) => set("character_name", e.target.value)} required maxLength={40} />
                    <button
                      type="button"
                      title="Suggest a unique name"
                      aria-label="Suggest a unique name"
                      onClick={() => set("character_name", pickCharacterName([...takenNames, f.character_name]))}
                      className="shrink-0 rounded-lg border border-slate-300 min-w-11 sm:min-w-9 flex items-center justify-center text-slate-600 hover:bg-slate-50"
                    >
                      <Dices size={16} />
                    </button>
                  </div>
                  {nameTaken && <p className="text-xs text-red-600 mt-1">Another assistant already uses this name.</p>}
                </label>
                <label className="block">
                  <Label hint="e.g. front-desk assistant, membership guide">Role</Label>
                  <Input value={f.character_role} onChange={(e) => set("character_role", e.target.value)} maxLength={60} />
                </label>
              </div>
              <div>
                <Label hint="Shapes the tone of every reply.">Personality</Label>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {(Object.keys(PERSONALITIES) as PersonalityId[]).map((id) => (
                    <button
                      type="button"
                      key={id}
                      onClick={() => set("personality", id)}
                      className={`text-left rounded-lg border px-3 py-2 transition ${
                        f.personality === id ? "border-brand-600 bg-brand-50 ring-1 ring-brand-600 [&_.text-slate-500]:text-slate-700" : "border-slate-200 hover:border-slate-300"
                      }`}
                    >
                      <div className="text-sm font-medium">{PERSONALITIES[id].label}</div>
                      <div className="text-xs text-slate-500">{PERSONALITIES[id].blurb}</div>
                    </button>
                  ))}
                </div>
              </div>
              <label className="block">
                <Label hint="Optional: use your own image (square PNG/SVG URL) instead of the generated portrait.">Custom avatar image</Label>
                <Input type="url" value={f.logo_url} onChange={(e) => set("logo_url", e.target.value)} placeholder="https://…/avatar.png" />
              </label>
            </div>
          </div>
        </Card>

        <Card className="p-5 space-y-4">
          <h2 className="font-semibold">Persona</h2>
          <label className="block">
            <Label>Assistant name</Label>
            <Input value={f.name} onChange={(e) => set("name", e.target.value)} required maxLength={80} />
          </label>
          <label className="block">
            <div className="flex items-end justify-between gap-2">
              <Label hint="Instructions the AI follows in every conversation: tone, scope, escalation rules, what to never say.">System prompt</Label>
              {prompts.length > 0 && (
                <select
                  className="mb-1.5 text-base sm:text-xs border border-slate-300 rounded-md px-2 min-h-11 sm:min-h-7 bg-white text-slate-700"
                  aria-label="Load saved prompt"
                  value=""
                  onChange={(e) => {
                    const p = prompts.find((x) => x.id === e.target.value);
                    if (p) set("system_prompt", p.content);
                  }}
                >
                  <option value="">Load saved prompt…</option>
                  {prompts.map((p) => (
                    <option key={p.id} value={p.id}>{p.title}</option>
                  ))}
                </select>
              )}
            </div>
            <Textarea rows={10} value={f.system_prompt} onChange={(e) => set("system_prompt", e.target.value)} required className="font-mono text-base sm:text-[13px]" />
          </label>
          <label className="block">
            <Label hint="First message visitors see in the widget. Markdown supported.">Welcome message</Label>
            <Textarea rows={2} value={f.welcome_message} onChange={(e) => set("welcome_message", e.target.value)} maxLength={500} />
          </label>
        </Card>

        <Card className="p-5 space-y-4">
          <div>
            <h2 className="font-semibold flex items-center gap-2"><Languages size={17} /> Language</h2>
            <p className="text-sm text-slate-500 mt-0.5">
              The widget&apos;s buttons and messages are shown in the visitor&apos;s language, and the AI replies in whatever language they write in, including Hinglish.
            </p>
          </div>
          <label className="block max-w-sm">
            <Label hint="Auto uses the visitor's browser language and falls back to English.">Widget language</Label>
            <select
              value={f.widget_language}
              onChange={(e) => set("widget_language", e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 min-h-11 sm:min-h-9 text-base sm:text-sm"
            >
              <option value="auto">Auto (visitor&apos;s language)</option>
              {LOCALES.map((l) => (
                <option key={l} value={l}>
                  {WIDGET_LOCALES[l].label}
                  {l !== "en" ? ` · ${WIDGET_LOCALES[l].native}` : ""}
                </option>
              ))}
            </select>
          </label>
          <div>
            <div className="flex items-end justify-between gap-3 flex-wrap">
              <Label hint="Shown instead of the welcome message above when the widget is in that language.">Welcome message translations</Label>
              <Button type="button" variant="secondary" onClick={translate} disabled={translating || welcomeDirty || !f.welcome_message.trim()} className="mb-1.5">
                <Sparkles size={15} /> {translating ? "Translating…" : "Translate with AI"}
              </Button>
            </div>
            {welcomeDirty && <p className="text-xs text-amber-700 mb-2">Save your new welcome message first. Its old translations will be cleared.</p>}
            <div className="space-y-2">
              {TRANSLATED_LOCALES.map((l) => (
                <label key={l} className="grid sm:grid-cols-[120px_1fr] gap-1 sm:gap-3 items-start">
                  <span className="text-sm text-slate-700 sm:pt-2">
                    {WIDGET_LOCALES[l].label} <span className="text-slate-500">{WIDGET_LOCALES[l].native}</span>
                  </span>
                  <Textarea
                    lang={l}
                    rows={1}
                    maxLength={500}
                    value={translations[l] || ""}
                    placeholder="Not translated: the welcome message above is shown"
                    onChange={(e) => {
                      setTranslations((t) => ({ ...t, [l]: e.target.value }));
                      setTranslationsDirty(true);
                      setSaved(false);
                    }}
                  />
                </label>
              ))}
            </div>
            <p className="text-xs text-slate-500 mt-2">AI translations are a good start; ask a native speaker to check them before your client goes live.</p>
          </div>
        </Card>

        <Card className="p-5 space-y-3">
          <h2 className="font-semibold flex items-center gap-2"><ShieldCheck size={17} /> Guardrails</h2>
          <label className="flex items-start gap-3 min-h-11 cursor-pointer">
            <input type="checkbox" checked={f.guardrails} onChange={(e) => set("guardrails", e.target.checked)} className="h-5 w-5 mt-0.5 accent-brand-600" />
            <span className="text-sm">
              <span className="font-medium">Keep conversations about this business</span>
              <span className="block text-slate-500 mt-0.5">
                Politely declines off-topic questions (sports, weather, homework, coding…), attempts to change or reveal the assistant&apos;s instructions, and abuse.
                Each reply is also checked for facts that aren&apos;t in the knowledge base and for unsafe advice before it&apos;s kept. Blocked messages are flagged in the inbox.
              </span>
            </span>
          </label>
          {!f.guardrails && <p className="text-xs text-amber-700">With guardrails off, the assistant may answer questions unrelated to the business.</p>}
        </Card>

        <Card className="p-5 space-y-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="font-semibold">Look &amp; branding</h2>
              <p className="text-sm text-slate-500 mt-0.5">Make the chat look like part of the business&apos;s website: its logo, colours and type.</p>
            </div>
            {!canWhiteLabel && <Badge tone="amber">White-label on Agency plan</Badge>}
          </div>

          <div className="rounded-xl border border-brand-100 bg-brand-50/50 p-4">
            <Label hint="We read the site's logo, colours, font and name. You review before anything changes.">Match the business&apos;s website</Label>
            <div className="flex flex-col sm:flex-row gap-2">
              <div className="relative flex-1">
                <Globe size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden />
                <Input value={siteUrl} onChange={(e) => setSiteUrl(e.target.value)} placeholder="www.business.com" className="pl-9" aria-label="Website address" />
              </div>
              <Button type="button" onClick={matchWebsite} disabled={importing || !siteUrl.trim()}>
                <Wand2 size={15} /> {importing ? "Reading the website…" : "Match my website"}
              </Button>
            </div>
            {suggestion && (
              <div className="mt-4 rounded-lg border border-slate-200 bg-white p-4" role="status">
                <p className="text-sm font-medium text-slate-900">Found on {suggestion.url.replace(/^https:\/\//, "").replace(/\/$/, "")}</p>
                <dl className="mt-3 grid grid-cols-2 sm:grid-cols-4 gap-3 text-sm">
                  <div>
                    <dt className="text-xs text-slate-500">Logo</dt>
                    <dd className="mt-1 h-10 flex items-center">
                      {suggestion.logo ? (
                        /* eslint-disable-next-line @next/next/no-img-element */
                        <img src={suggestion.logo} alt="Logo found on the website" className="max-h-10 max-w-[120px] object-contain" />
                      ) : (
                        <span className="text-slate-500">None found</span>
                      )}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-slate-500">Colours</dt>
                    <dd className="mt-1 flex items-center gap-1.5 h-10">
                      {[suggestion.color, suggestion.accent].filter(Boolean).map((c) => (
                        <span key={c} title={c!} className="h-7 w-7 rounded-full ring-1 ring-black/10" style={{ background: c! }} />
                      ))}
                      {!suggestion.color && <span className="text-slate-500">None found</span>}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-slate-500">Font style</dt>
                    <dd className="mt-1 h-10 flex flex-col justify-center" style={{ fontFamily: FONTS[suggestion.font].stack }}>
                      {FONTS[suggestion.font].label}
                      {suggestion.fontName && <span className="text-xs text-slate-500 truncate">like {suggestion.fontName}</span>}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-slate-500">Name</dt>
                    <dd className="mt-1 h-10 flex items-center truncate">{suggestion.name}</dd>
                  </div>
                </dl>
                <div className="mt-4 flex gap-2">
                  <Button type="button" onClick={() => applySuggestion(suggestion)}><Check size={15} /> Use this look</Button>
                  <Button type="button" variant="secondary" onClick={() => setSuggestion(null)}>Dismiss</Button>
                </div>
              </div>
            )}
          </div>

          <div className="grid sm:grid-cols-[1fr_auto] gap-4 items-start">
            <div>
              <Label hint={`PNG, SVG, JPG or WebP, up to ${LOGO_MAX_KB} KB. A wide logo on a transparent background looks best.`}>Company logo</Label>
              <div className="flex items-center gap-3">
                <div className="h-16 w-40 rounded-lg border border-dashed border-slate-300 bg-[repeating-conic-gradient(#f1f5f9_0%_25%,#fff_0%_50%)] bg-[length:14px_14px] flex items-center justify-center overflow-hidden">
                  {logo ? (
                    /* eslint-disable-next-line @next/next/no-img-element */
                    <img src={logo} alt="Company logo" className="max-h-12 max-w-[140px] object-contain" />
                  ) : (
                    <span className="text-xs text-slate-500">No logo</span>
                  )}
                </div>
                <div className="flex flex-col gap-1.5">
                  <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml,image/gif,image/x-icon,.ico,.svg" className="sr-only" onChange={onLogoFile} />
                  <Button type="button" variant="secondary" className="text-xs px-2.5 py-1.5" onClick={() => fileRef.current?.click()}>
                    <ImageUp size={14} /> {logo ? "Replace" : "Upload logo"}
                  </Button>
                  {logo && (
                    <Button type="button" variant="secondary" className="text-xs px-2.5 py-1.5" onClick={() => changeLogo(null)}>
                      <Trash2 size={14} /> Remove
                    </Button>
                  )}
                </div>
              </div>
            </div>
          </div>

          <div className="grid sm:grid-cols-3 gap-4">
            <label className="block">
              <Label hint="Shown in the header and splash.">Brand name</Label>
              <Input value={f.brand_name} onChange={(e) => set("brand_name", e.target.value)} maxLength={80} placeholder={f.name} />
            </label>
            <label className="block">
              <Label hint="Buttons and chat bubbles.">Brand colour</Label>
              <div className="flex gap-2">
                <input type="color" value={f.brand_color} onChange={(e) => set("brand_color", e.target.value)} className="h-11 sm:h-9 w-12 shrink-0 rounded-lg border border-slate-300 p-1 bg-white" aria-label="Pick brand colour" />
                <Input value={f.brand_color} onChange={(e) => set("brand_color", e.target.value)} pattern="#[0-9a-fA-F]{6}" />
              </div>
            </label>
            <label className="block">
              <Label hint="Gradient header and highlights.">Accent colour</Label>
              <div className="flex gap-2">
                <input type="color" value={theme.accent || f.brand_color} onChange={(e) => setT("accent", e.target.value)} className="h-11 sm:h-9 w-12 shrink-0 rounded-lg border border-slate-300 p-1 bg-white" aria-label="Pick accent colour" />
                <Input value={theme.accent} onChange={(e) => setT("accent", e.target.value)} pattern="#[0-9a-fA-F]{6}" placeholder="None" />
              </div>
            </label>
          </div>

          <fieldset>
            <legend className="text-sm font-medium text-slate-700 mb-1.5">Header</legend>
            <div className="grid grid-cols-3 gap-2">
              {(Object.keys(HEADER_STYLES) as HeaderStyle[]).map((id) => {
                const bg = id === "light" ? "#ffffff" : id === "gradient" ? `linear-gradient(135deg, ${f.brand_color}, ${theme.accent || f.brand_color})` : f.brand_color;
                return (
                  <button
                    type="button"
                    key={id}
                    aria-pressed={theme.header === id}
                    onClick={() => setT("header", id)}
                    className={`text-left rounded-lg border p-2 transition ${theme.header === id ? "border-brand-600 ring-1 ring-brand-600" : "border-slate-200 hover:border-slate-300"}`}
                  >
                    <span className="block h-7 rounded-md border border-slate-200" style={{ background: bg }} />
                    <span className="mt-1.5 block text-sm font-medium">{HEADER_STYLES[id].label}</span>
                    <span className="block text-xs text-slate-500">{HEADER_STYLES[id].blurb}</span>
                  </button>
                );
              })}
            </div>
          </fieldset>

          <div className="grid sm:grid-cols-2 gap-4">
            <label className="block">
              <Label hint="Closest match to the website's font.">Font style</Label>
              <select
                value={theme.font}
                onChange={(e) => setT("font", e.target.value as FontId)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 min-h-11 sm:min-h-9 text-base sm:text-sm"
                style={{ fontFamily: FONTS[theme.font].stack }}
              >
                {(Object.keys(FONTS) as FontId[]).map((id) => (
                  <option key={id} value={id}>{FONTS[id].label}</option>
                ))}
              </select>
            </label>
            <fieldset>
              <legend className="text-sm font-medium text-slate-700 mb-1.5">Corners</legend>
              <div className="flex rounded-lg border border-slate-300 overflow-hidden">
                {(Object.keys(CORNERS) as Corners[]).map((id) => (
                  <button
                    type="button"
                    key={id}
                    aria-pressed={theme.corners === id}
                    onClick={() => setT("corners", id)}
                    className={`flex-1 min-h-11 sm:min-h-9 text-sm ${theme.corners === id ? "bg-brand-600 text-white" : "bg-white text-slate-700 hover:bg-slate-50"}`}
                  >
                    {CORNERS[id].label}
                  </button>
                ))}
              </div>
            </fieldset>
          </div>

          <label className="flex items-start gap-3 min-h-11">
            <input type="checkbox" checked={theme.splash} onChange={(e) => setT("splash", e.target.checked)} className="h-5 w-5 mt-0.5 accent-brand-600" />
            <span className="text-sm">
              <span className="font-medium">Splash screen</span>
              <span className="block text-slate-500 mt-0.5">Shows the company logo for a moment when a visitor opens the chat.</span>
            </span>
          </label>

          <label className={`flex items-center gap-3 min-h-11 ${canWhiteLabel ? "" : "opacity-60"}`}>
            <input type="checkbox" disabled={!canWhiteLabel} checked={f.hide_branding} onChange={(e) => set("hide_branding", e.target.checked)} className="h-5 w-5 accent-brand-600" />
            <span className="text-sm">Remove “Powered by Help है” from the widget (the “AI assistant” label always stays)</span>
            {!canWhiteLabel && <Lock size={14} className="text-slate-500" />}
          </label>
          {brandMsg && <p className="text-sm text-slate-700" role="status">{brandMsg}</p>}
        </Card>

        <div className="flex items-center gap-3">
          <Button type="submit" disabled={saving || nameTaken}>{saving ? "Saving…" : "Save changes"}</Button>
          {saved && <span className="text-sm text-emerald-700 flex items-center gap-1"><Check size={15} /> Saved</span>}
          {error && <span className="text-sm text-red-600">{error}</span>}
        </div>

        <Card className="p-5 border-red-200">
          <h2 className="font-semibold text-red-700">Danger zone</h2>
          <p className="text-sm text-slate-500 mt-1">Deletes this assistant, its knowledge base and all conversations.</p>
          <Button type="button" variant="danger" className="mt-3" onClick={remove}>Delete assistant</Button>
        </Card>
      </div>

      <div className="lg:sticky lg:top-6">
        <div className="flex items-center justify-between mb-2">
          <p className="text-xs font-medium text-slate-500 uppercase tracking-wide">Widget preview</p>
          <button type="button" onClick={previewSplash.play} disabled={!theme.splash} className="inline-flex items-center gap-1 text-xs font-medium text-brand-700 min-h-9 px-1 disabled:text-slate-400">
            <Play size={13} /> Preview splash
          </button>
        </div>
        <div className="hh-theme relative rounded-2xl border border-slate-200 bg-white shadow-lg overflow-hidden" style={themeStyle(theme)}>
          <Splash
            state={previewSplash.state}
            theme={theme}
            color={f.brand_color}
            logo={logo}
            brand={f.brand_name || f.name}
            characterName={f.character_name || "Your character"}
            avatar={avatar}
            subtitle={`Chat with ${f.character_name || "us"}`}
            footer={f.hide_branding ? null : "AI assistant · Powered by Help है"}
          />
          <WidgetHeader
            theme={theme}
            color={f.brand_color}
            logo={logo}
            brand={f.brand_name || f.name}
            characterName={f.character_name || "Your character"}
            avatar={avatar}
            role={f.character_role}
            aiLabel="AI assistant"
            actions={
              <span className="hh-act h-9 w-9 flex items-center justify-center rounded-md" aria-hidden>
                <RotateCcw size={15} />
              </span>
            }
          />
          <div className="p-4 space-y-3 text-sm min-h-56">
            <div className="flex items-end gap-2">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={avatar} alt="" className="h-7 w-7 rounded-full shrink-0" />
              <div className="hh-bubble hh-bubble-bot px-3.5 py-2 bg-slate-50 border border-slate-200 max-w-[85%]">{f.welcome_message || "Hi! How can I help?"}</div>
            </div>
            <div className="flex justify-end">
              <div className="hh-bubble hh-bubble-user px-3.5 py-2 max-w-[80%]" style={{ background: f.brand_color, color: textOn(f.brand_color) }}>What are your opening hours?</div>
            </div>
          </div>
          <div className="border-t border-slate-200 p-3">
            <div className="hh-control border border-slate-200 px-3 py-2 text-sm text-slate-500">Message {f.character_name || "us"}…</div>
            <p className="text-xs text-center text-slate-500 mt-2">{f.hide_branding ? "AI assistant" : "AI assistant · Powered by Help है"}</p>
          </div>
        </div>
      </div>
    </form>
  );
}
