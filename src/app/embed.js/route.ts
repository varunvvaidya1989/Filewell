// Serves the embeddable widget loader:
// <script src="https://YOUR_APP/embed.js" data-key="pk_..." async></script>
export const dynamic = "force-static";

const SCRIPT = String.raw`(function () {
  var s = document.currentScript || document.querySelector('script[data-key][src*="embed.js"]');
  if (!s || window.__filewellLoaded) return;
  window.__filewellLoaded = true;
  var key = s.getAttribute('data-key');
  var color = s.getAttribute('data-color') || '#4f46e5';
  var pos = s.getAttribute('data-position') === 'left' ? 'left' : 'right';
  var origin = new URL(s.src).origin;
  var open = false;

  var btn = document.createElement('button');
  btn.setAttribute('aria-label', 'Open chat');
  btn.style.cssText = 'position:fixed;bottom:20px;' + pos + ':20px;width:58px;height:58px;border-radius:50%;border:none;cursor:pointer;z-index:2147483646;box-shadow:0 8px 24px rgba(0,0,0,.18);display:flex;align-items:center;justify-content:center;transition:transform .2s;background:' + color;
  var chatIcon = '<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>';
  var closeIcon = '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round"><path d="M18 6 6 18M6 6l12 12"/></svg>';
  btn.innerHTML = chatIcon;
  btn.onmouseenter = function () { btn.style.transform = 'scale(1.06)'; };
  btn.onmouseleave = function () { btn.style.transform = 'scale(1)'; };

  var frame = document.createElement('iframe');
  frame.src = origin + '/widget/' + encodeURIComponent(key) + '?embed=1';
  frame.title = 'Chat';
  frame.allow = 'clipboard-write';
  frame.style.cssText = 'position:fixed;bottom:92px;' + pos + ':20px;width:380px;height:600px;max-height:calc(100vh - 120px);max-width:calc(100vw - 40px);border:none;border-radius:16px;box-shadow:0 12px 48px rgba(0,0,0,.22);z-index:2147483647;display:none;background:#fff;color-scheme:normal';

  btn.onclick = function () {
    open = !open;
    frame.style.display = open ? 'block' : 'none';
    btn.innerHTML = open ? closeIcon : chatIcon;
    btn.setAttribute('aria-label', open ? 'Close chat' : 'Open chat');
  };
  document.body.appendChild(frame);
  document.body.appendChild(btn);
})();`;

export function GET() {
  return new Response(SCRIPT, {
    headers: {
      "Content-Type": "application/javascript; charset=utf-8",
      "Cache-Control": "public, max-age=300",
      "Access-Control-Allow-Origin": "*",
    },
  });
}
