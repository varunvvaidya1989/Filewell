import type { Metadata, Viewport } from "next";
import { headers } from "next/headers";
import { getAssistantByPublicKey } from "@/lib/assistants";
import { getUserById } from "@/lib/auth";
import { planFor } from "@/lib/plans";
import { WidgetChat } from "@/components/WidgetChat";
import { avatarSrc } from "@/components/CharacterAvatar";
import { channelForAssistant } from "@/lib/whatsapp";
import { resolveLocale, t, welcomeFor, widgetStrings } from "@/lib/i18n/widget";
import { appNames, appPaths, iconVersion } from "@/lib/app-install";
import { hasBusiness, parseBusiness } from "@/lib/business";
import { parseTheme } from "@/lib/widget-theme";
import { logoUrl } from "@/lib/brand-logo";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ key: string }>; searchParams: Promise<{ lang?: string }> };

/** The embed script passes the browser's languages as ?lang=; otherwise use Accept-Language. */
async function localeFor(setting: string | undefined, sp: { lang?: string }) {
  const preferred = sp.lang || (await headers()).get("accept-language");
  return resolveLocale(setting, preferred);
}

export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const a = getAssistantByPublicKey((await params).key);
  if (!a) return { title: { absolute: "Chat" }, robots: { index: false } };
  const locale = await localeFor(a.widget_language, await searchParams);
  const p = appPaths(a.public_key);
  const v = iconVersion(a);
  return {
    title: { absolute: `${t(locale, "chatWith", { name: a.character_name })} · ${a.brand_name || a.name}` },
    robots: { index: false },
    // The share link is also an installable app (Android, desktop Chrome/Edge, iPhone "Add to Home Screen").
    ...(a.widget_enabled
      ? {
          manifest: p.manifest,
          icons: { icon: p.icon(192, v), apple: p.icon(180, v) },
          appleWebApp: { capable: true, title: appNames(a).shortName, statusBarStyle: "default" as const },
        }
      : {}),
  };
}

/** Phones tint the browser bar and the installed app's title bar with the brand colour. */
export async function generateViewport({ params }: Props): Promise<Viewport> {
  const a = getAssistantByPublicKey((await params).key);
  return { width: "device-width", initialScale: 1, themeColor: a?.brand_color || "#ffffff" };
}

export default async function WidgetPage({ params, searchParams }: Props) {
  const { key } = await params;
  const a = getAssistantByPublicKey(key);
  const locale = await localeFor(a?.widget_language, await searchParams);
  if (!a || !a.widget_enabled)
    return (
      <div lang={locale} className="h-dvh flex items-center justify-center text-sm text-slate-500 p-6 text-center">
        {t(locale, "unavailable")}
      </div>
    );
  const owner = getUserById(a.user_id);
  const showBranding = !(a.hide_branding && planFor(owner?.plan).whiteLabel);
  const wa = channelForAssistant(a.id);
  const whatsapp = wa?.enabled && wa.display_number && planFor(owner?.plan).whatsapp ? wa.display_number.replace(/[^\d]/g, "") : null;
  const business = parseBusiness(a.business_profile);
  const theme = parseTheme(a.widget_theme);
  return (
    <WidgetChat
      business={hasBusiness(business) ? business : null}
      publicKey={a.public_key}
      brand={a.brand_name || a.name}
      characterName={a.character_name}
      role={a.character_role}
      avatar={avatarSrc(a)}
      color={a.brand_color}
      welcome={welcomeFor(a.welcome_message, a.welcome_translations, locale)}
      showBranding={showBranding}
      whatsapp={whatsapp}
      locale={locale}
      strings={widgetStrings(locale)}
      theme={theme}
      logo={logoUrl(a.public_key, theme.logo)}
    />
  );
}
