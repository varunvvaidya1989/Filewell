import Link from "next/link";
import {
  ArrowRight,
  BookOpen,
  Check,
  Code2,
  FileText,
  Globe,
  Inbox,
  MessagesSquare,
  Palette,
  ShieldCheck,
  Smile,
  Sparkles,
  Zap,
} from "lucide-react";
import { ButtonLink, Logo } from "@/components/ui";
import { PLANS } from "@/lib/plans";
import { currentUser } from "@/lib/auth";
import { avatarDataUri } from "@/lib/character";

export default async function Landing() {
  const user = await currentUser();
  return (
    <div className="bg-white">
      <header className="sticky top-0 z-30 border-b border-slate-200/70 bg-white/80 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
          <Link href="/">
            <Logo />
          </Link>
          <nav className="hidden md:flex items-center gap-8 text-sm text-slate-600">
            <a href="#features" className="hover:text-slate-900">Features</a>
            <a href="#how" className="hover:text-slate-900">How it works</a>
            <a href="#pricing" className="hover:text-slate-900">Pricing</a>
            <a href="#faq" className="hover:text-slate-900">FAQ</a>
          </nav>
          <div className="flex items-center gap-2">
            {user ? (
              <ButtonLink href="/app">Open dashboard</ButtonLink>
            ) : (
              <>
                <ButtonLink href="/login" variant="ghost" className="hidden sm:inline-flex">Log in</ButtonLink>
                <ButtonLink href="/signup">Start free</ButtonLink>
              </>
            )}
          </div>
        </div>
      </header>

      {/* Hero */}
      <section className="relative overflow-hidden">
        <div className="absolute inset-0 -z-10 bg-[radial-gradient(60%_50%_at_50%_0%,#e0e7ff_0%,transparent_70%)]" />
        <div className="mx-auto max-w-6xl px-4 sm:px-6 pt-16 pb-20 sm:pt-24 grid lg:grid-cols-2 gap-12 items-center">
          <div>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-brand-200 bg-brand-50 px-3 py-1 text-xs font-medium text-brand-700">
              <Sparkles size={12} /> Built for agencies & consultants
            </span>
            <h1 className="mt-5 text-4xl sm:text-5xl font-semibold tracking-tight text-slate-900 leading-[1.1]">
              Your clients&apos; knowledge, <span className="bg-gradient-to-r from-brand-600 to-purple-500 bg-clip-text text-transparent">answered by AI</span> — under your brand.
            </h1>
            <p className="mt-5 text-lg text-slate-600 max-w-xl">
              Give every client their own AI character — a unique name, face and personality — trained on their docs and web pages.
              Drop it on their site with one line of code. You keep the relationship — and the recurring revenue.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <ButtonLink href={user ? "/app" : "/signup"} className="px-5 py-2.5 text-base">
                Create your first assistant <ArrowRight size={16} />
              </ButtonLink>
              <ButtonLink href="#how" variant="secondary" className="px-5 py-2.5 text-base">See how it works</ButtonLink>
            </div>
            <p className="mt-4 text-xs text-slate-500">Free plan · No credit card required</p>
          </div>
          <HeroMock />
        </div>
      </section>

      {/* Logos / stats strip */}
      <section className="border-y border-slate-200 bg-slate-50/60">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 py-8 grid grid-cols-2 md:grid-cols-4 gap-6 text-center">
          {[
            ["5 min", "to launch a client bot"],
            ["PDF · URL · Text", "knowledge sources"],
            ["1 script tag", "to embed anywhere"],
            ["100%", "your brand, not ours"],
          ].map(([a, b]) => (
            <div key={a}>
              <div className="text-lg font-semibold text-slate-900">{a}</div>
              <div className="text-xs text-slate-500 mt-0.5">{b}</div>
            </div>
          ))}
        </div>
      </section>

      {/* Features */}
      <section id="features" className="mx-auto max-w-6xl px-4 sm:px-6 py-20 sm:py-24">
        <div className="max-w-2xl">
          <h2 className="text-3xl font-semibold tracking-tight">Everything you need to resell AI assistants</h2>
          <p className="mt-3 text-slate-600">One dashboard to build, brand, deploy and monitor assistants for all of your clients.</p>
        </div>
        <div className="mt-12 grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {[
            { icon: BookOpen, title: "Knowledge bases (RAG)", body: "Upload PDFs, docs and URLs. Filewell chunks, embeds and retrieves the right passages so answers stay grounded and cited." },
            { icon: Smile, title: "A character for every client", body: "Each assistant gets its own name, illustrated avatar and personality — Ava for the dentist, Milo for the gym — so visitors remember who helped them." },
            { icon: MessagesSquare, title: "Streaming chat", body: "Fast, token-by-token responses powered by Claude, with conversation history and a library of saved prompts." },
            { icon: Palette, title: "White-label branding", body: "Per-client name, logo, colors and welcome message. Remove Filewell branding entirely on the Agency plan." },
            { icon: Code2, title: "Embeddable widget", body: "Paste one script tag on any site — WordPress, Webflow, Shopify — or share a hosted chat link." },
            { icon: Inbox, title: "Conversation inbox", body: "Read every conversation your assistants have, spot gaps in the knowledge base and prove value to clients." },
          ].map((f) => (
            <div key={f.title} className="rounded-xl border border-slate-200 p-6 hover:shadow-md hover:border-slate-300 transition bg-white">
              <div className="h-10 w-10 rounded-lg bg-brand-50 text-brand-600 flex items-center justify-center">
                <f.icon size={20} />
              </div>
              <h3 className="mt-4 font-semibold">{f.title}</h3>
              <p className="mt-1.5 text-sm text-slate-600 leading-relaxed">{f.body}</p>
            </div>
          ))}
        </div>
      </section>

      {/* How it works */}
      <section id="how" className="bg-slate-950 text-white">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 py-20 sm:py-24">
          <h2 className="text-3xl font-semibold tracking-tight">Launch a client assistant in three steps</h2>
          <div className="mt-12 grid md:grid-cols-3 gap-8">
            {[
              { icon: FileText, n: "01", t: "Feed it knowledge", d: "Drop in the client's FAQs, policies, product sheets or website URLs. We index everything automatically." },
              { icon: Smile, n: "02", t: "Give it a character", d: "Pick a unique name, a generated avatar and a personality, set brand colors, and test it in the built-in playground." },
              { icon: Globe, n: "03", t: "Deploy & bill", d: "Embed the widget on their site or share a link. Monitor conversations and charge a monthly retainer." },
            ].map((s) => (
              <div key={s.n} className="rounded-xl border border-white/10 bg-white/5 p-6">
                <div className="flex items-center justify-between">
                  <s.icon className="text-brand-200" size={22} />
                  <span className="text-sm text-white/40 font-mono">{s.n}</span>
                </div>
                <h3 className="mt-5 text-lg font-semibold">{s.t}</h3>
                <p className="mt-2 text-sm text-white/70 leading-relaxed">{s.d}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Pricing */}
      <section id="pricing" className="mx-auto max-w-6xl px-4 sm:px-6 py-20 sm:py-24">
        <div className="text-center max-w-2xl mx-auto">
          <h2 className="text-3xl font-semibold tracking-tight">Simple pricing that scales with your client list</h2>
          <p className="mt-3 text-slate-600">Start free. Upgrade when you&apos;re ready to white-label and grow.</p>
        </div>
        <div className="mt-12 grid md:grid-cols-2 gap-6 max-w-4xl mx-auto">
          {Object.values(PLANS).map((p) => {
            const featured = p.id === "pro";
            return (
              <div key={p.id} className={`rounded-2xl p-8 border ${featured ? "border-brand-600 ring-4 ring-brand-100 shadow-lg" : "border-slate-200"}`}>
                <div className="flex items-center justify-between">
                  <h3 className="text-lg font-semibold">{p.name}</h3>
                  {featured && <span className="rounded-full bg-brand-600 text-white text-xs px-2.5 py-1 font-medium">Most popular</span>}
                </div>
                <div className="mt-4 flex items-baseline gap-1">
                  <span className="text-4xl font-semibold">{p.price}</span>
                  <span className="text-slate-500">/month</span>
                </div>
                <ul className="mt-6 space-y-2.5">
                  {p.features.map((f) => (
                    <li key={f} className="flex items-start gap-2 text-sm text-slate-700">
                      <Check size={16} className="text-brand-600 mt-0.5 shrink-0" /> {f}
                    </li>
                  ))}
                </ul>
                <ButtonLink href={user ? (featured ? "/app/billing" : "/app") : "/signup"} variant={featured ? "primary" : "secondary"} className="mt-8 w-full py-2.5">
                  {featured ? "Upgrade to Agency" : "Start for free"}
                </ButtonLink>
              </div>
            );
          })}
        </div>
      </section>

      {/* FAQ */}
      <section id="faq" className="border-t border-slate-200 bg-slate-50/60">
        <div className="mx-auto max-w-3xl px-4 sm:px-6 py-20">
          <h2 className="text-3xl font-semibold tracking-tight text-center">Questions, answered</h2>
          <div className="mt-10 divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white">
            {[
              ["Which AI model powers Filewell?", "Filewell uses Anthropic's Claude for chat. Answers are grounded in each assistant's own knowledge base and cite their sources."],
              ["Can I resell this to my clients?", "Yes — that's the point. On the Agency plan you can remove all Filewell branding and give each client their own branded assistant."],
              ["What can I upload?", "PDFs, text, Markdown, CSV, JSON and HTML files up to 10 MB, plus any public web page URL or pasted text."],
              ["Is my clients' data used to train models?", "No. Documents are stored in your Filewell database and only sent to the model as context for the specific question being answered."],
              ["How do I put the assistant on a website?", "Copy the one-line script from the Embed tab and paste it before </body>. A chat bubble appears in the corner, styled with your client's brand."],
            ].map(([q, a]) => (
              <details key={q} className="group p-5">
                <summary className="cursor-pointer list-none flex items-center justify-between font-medium">
                  {q}
                  <span className="ml-4 text-slate-400 group-open:rotate-45 transition text-xl leading-none">+</span>
                </summary>
                <p className="mt-2 text-sm text-slate-600 leading-relaxed">{a}</p>
              </details>
            ))}
          </div>
        </div>
      </section>

      {/* CTA */}
      <section className="mx-auto max-w-6xl px-4 sm:px-6 py-20">
        <div className="rounded-3xl bg-gradient-to-br from-brand-600 to-purple-600 px-6 py-14 sm:px-14 text-center text-white">
          <h2 className="text-3xl font-semibold tracking-tight">Turn AI into a recurring service line</h2>
          <p className="mt-3 text-white/80 max-w-xl mx-auto">Launch your first branded client assistant today — it takes less time than your next status meeting.</p>
          <div className="mt-8 flex justify-center gap-3 flex-wrap">
            <ButtonLink href={user ? "/app" : "/signup"} variant="secondary" className="px-5 py-2.5 text-base">
              Get started free <ArrowRight size={16} />
            </ButtonLink>
          </div>
          <div className="mt-6 flex justify-center gap-6 text-xs text-white/70 flex-wrap">
            <span className="flex items-center gap-1"><Zap size={12} /> Streaming answers</span>
            <span className="flex items-center gap-1"><ShieldCheck size={12} /> Grounded in your docs</span>
            <span className="flex items-center gap-1"><Palette size={12} /> Fully brandable</span>
          </div>
        </div>
      </section>

      <footer className="border-t border-slate-200">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 py-8 flex flex-col sm:flex-row gap-4 items-center justify-between text-sm text-slate-500">
          <Logo className="text-sm" />
          <p>© {new Date().getFullYear()} Filewell. All rights reserved.</p>
        </div>
      </footer>
    </div>
  );
}

function HeroMock() {
  return (
    <div className="relative">
      <div className="absolute -inset-6 -z-10 rounded-[2rem] bg-gradient-to-br from-brand-100 to-purple-100 blur-2xl opacity-70" />
      <div className="rounded-2xl border border-slate-200 bg-white shadow-xl overflow-hidden">
        <div className="flex items-center gap-3 px-4 py-3 text-white" style={{ background: "#0e7490" }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={avatarDataUri(HERO_SEED, "#0e7490")} alt="" className="h-10 w-10 rounded-full bg-white ring-2 ring-white/40" />
          <div>
            <div className="text-sm font-semibold">Ava</div>
            <div className="text-xs text-white/75">Front-desk assistant · Bloom Dental</div>
          </div>
        </div>
        <div className="p-4 space-y-3 bg-white text-sm">
          <div className="flex justify-end">
            <div className="rounded-2xl rounded-br-md px-3.5 py-2 text-white max-w-[80%]" style={{ background: "#0e7490" }}>
              Do you take Delta Dental insurance?
            </div>
          </div>
          <div className="flex items-end gap-2">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={avatarDataUri(HERO_SEED, "#0e7490")} alt="" className="h-7 w-7 rounded-full shrink-0" />
          <div className="rounded-2xl rounded-bl-md px-3.5 py-2 bg-slate-50 border border-slate-200 max-w-[90%] text-slate-800">
            Yes! Bloom Dental is in-network with Delta Dental PPO and Premier plans [1]. For your first visit, bring your member ID card and
            we&apos;ll verify coverage before treatment [2].
            <div className="mt-2 pt-2 border-t border-slate-200 text-xs text-slate-500 flex items-center gap-1">
              <BookOpen size={11} /> 2 sources · insurance-policy.pdf, bloomdental.com/new-patients
            </div>
          </div>
          </div>
          <div className="flex justify-end">
            <div className="rounded-2xl rounded-br-md px-3.5 py-2 text-white max-w-[80%]" style={{ background: "#0e7490" }}>
              Great — can I book for Saturday?
            </div>
          </div>
          <div className="inline-flex gap-1 rounded-2xl bg-slate-50 border border-slate-200 px-3.5 py-3">
            <span className="dot h-1.5 w-1.5 rounded-full bg-slate-400" />
            <span className="dot h-1.5 w-1.5 rounded-full bg-slate-400" />
            <span className="dot h-1.5 w-1.5 rounded-full bg-slate-400" />
          </div>
        </div>
        <div className="border-t border-slate-200 p-3">
          <div className="rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-400">Message Ava…</div>
        </div>
      </div>
    </div>
  );
}

const HERO_SEED = "seed31676";
