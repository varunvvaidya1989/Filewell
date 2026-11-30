import { getAssistantByPublicKey } from "@/lib/assistants";
import { appNames, appPaths } from "@/lib/app-install";
import { LOCALES, isLocale, t } from "@/lib/i18n/widget";

export const runtime = "nodejs";

/**
 * Service worker for one installed assistant app. It only steps in when a page can't load
 * (no connection) and shows a friendly offline screen in the visitor's language. Chats and
 * API calls are never cached.
 */
export async function GET(_req: Request, { params }: { params: Promise<{ key: string }> }) {
  const { key } = await params;
  const a = getAssistantByPublicKey(key);
  if (!a) return new Response("Not found", { status: 404 });
  const scope = appPaths(a.public_key).base;
  const offline = Object.fromEntries(LOCALES.map((l) => [l, t(l, "offline")]));
  const config = {
    title: appNames(a).name,
    color: a.brand_color,
    fixed: isLocale(a.widget_language) ? a.widget_language : null,
    offline,
  };
  const script = `// Filewell assistant app (${scope})
const CONFIG = ${JSON.stringify(config)};
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));
self.addEventListener("fetch", (event) => {
  if (event.request.mode !== "navigate") return;
  event.respondWith(fetch(event.request).catch(offlinePage));
});
function offlinePage() {
  const lang = CONFIG.fixed || (self.navigator.language || "en").slice(0, 2).toLowerCase();
  const text = CONFIG.offline[lang] || CONFIG.offline.en;
  const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const html = '<!doctype html><html lang="' + esc(lang) + '"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' + esc(CONFIG.title) + '</title></head>' +
    '<body style="margin:0;font:16px/1.5 system-ui,-apple-system,Segoe UI,Roboto,Nirmala UI,Noto Sans,sans-serif;display:flex;flex-direction:column;min-height:100vh">' +
    '<div style="background:' + esc(CONFIG.color) + ';color:#fff;padding:16px;font-weight:600">' + esc(CONFIG.title) + '</div>' +
    '<div style="flex:1;display:flex;align-items:center;justify-content:center;padding:24px;text-align:center;color:#334155">' + esc(text) + '</div></body></html>';
  return new Response(html, { headers: { "Content-Type": "text/html; charset=utf-8" } });
}
`;
  return new Response(script, {
    headers: {
      "Content-Type": "application/javascript; charset=utf-8",
      // Lets the worker control /widget/<key> itself, not just paths below it.
      "Service-Worker-Allowed": scope,
      "Cache-Control": "no-cache",
    },
  });
}
