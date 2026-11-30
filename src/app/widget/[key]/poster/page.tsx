import type { Metadata } from "next";
import QRCode from "qrcode";
import { getAssistantByPublicKey } from "@/lib/assistants";
import { appPaths } from "@/lib/app-install";
import { appUrl } from "@/lib/config";
import { isLocale, resolveLocale, t } from "@/lib/i18n/widget";
import { avatarSrc } from "@/components/CharacterAvatar";
import { PrintButton } from "@/components/PrintButton";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: { absolute: "Poster" }, robots: { index: false } };

/** A printable poster with the assistant's QR code, for counters, reception desks and shop windows. */
export default async function PosterPage({ params, searchParams }: { params: Promise<{ key: string }>; searchParams: Promise<{ lang?: string }> }) {
  const { key } = await params;
  const { lang } = await searchParams;
  const a = getAssistantByPublicKey(key);
  if (!a || !a.widget_enabled) return <p className="p-8 text-center text-slate-500">This assistant isn&apos;t available.</p>;
  const locale = isLocale(lang) ? lang : resolveLocale(a.widget_language, null);
  const brand = a.brand_name || a.name;
  const link = `${appUrl()}${appPaths(a.public_key).base}`;
  const qr = await QRCode.toString(link, { type: "svg", margin: 1, errorCorrectionLevel: "M", color: { dark: "#111827", light: "#ffffff" } });

  return (
    <main lang={locale} className="min-h-screen bg-slate-100 print:bg-white flex flex-col items-center py-8 print:py-0">
      <div className="mb-4 print:hidden flex gap-2">
        <PrintButton />
      </div>
      <article className="w-[148mm] min-h-[210mm] bg-white shadow-lg print:shadow-none rounded-xl print:rounded-none overflow-hidden flex flex-col text-center">
        {/* Extra bottom padding leaves room for the avatar to overlap the band without covering the name. */}
        <header className="px-8 pt-6 pb-16 text-white" style={{ background: a.brand_color }}>
          <p className="text-lg font-semibold tracking-wide">{brand}</p>
        </header>
        <div className="flex-1 flex flex-col items-center justify-center px-10 pb-10">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={avatarSrc(a)} alt="" className="h-24 w-24 rounded-full bg-white ring-4 ring-white shadow-sm object-cover -mt-12 mb-auto" />
          <div className="flex flex-col items-center mb-auto">
          <h1 className="mt-4 text-3xl font-bold text-slate-900">{t(locale, "scanToChat", { name: a.character_name })}</h1>
          <p className="mt-2 text-base text-slate-600 max-w-[110mm]">{t(locale, "posterSub", { brand })}</p>
          <div className="mt-6 w-[80mm] h-[80mm] [&_svg]:w-full [&_svg]:h-full" dangerouslySetInnerHTML={{ __html: qr }} />
          <p className="mt-4 text-sm text-slate-500 break-all">{link.replace(/^https?:\/\//, "")}</p>
          </div>
        </div>
        <footer className="px-8 py-4 text-xs text-slate-500 border-t border-slate-100">{t(locale, "aiAssistant")} · {a.character_name}</footer>
      </article>
    </main>
  );
}
