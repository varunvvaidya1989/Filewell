// Serves the embeddable widget loader:
// <script src="https://YOUR_APP/embed.js" data-key="pk_..." async></script>
export const dynamic = "force-static";

const SCRIPT = String.raw`(function () {
  var s = document.currentScript || document.querySelector('script[data-key][src*="embed.js"]');
  if (!s || window.__helphaiLoaded || window.__filewellLoaded) return;
  window.__helphaiLoaded = window.__filewellLoaded = true;
  var key = s.getAttribute('data-key');
  var color = s.getAttribute('data-color') || '#4f46e5';
  var pos = s.getAttribute('data-position') === 'left' ? 'left' : 'right';
  var origin = new URL(s.src).origin;
  var open = false;
  var calm = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var ink = '#fff';
  // The visitor's languages; the server picks the text language (or the assistant's fixed one).
  var langs = (navigator.languages && navigator.languages.join(',')) || navigator.language || '';

  var btn = document.createElement('button');
  btn.setAttribute('aria-label', 'Open chat');
  btn.style.cssText = 'position:fixed;bottom:20px;' + pos + ':20px;width:62px;height:62px;padding:0;border-radius:50%;border:3px solid ' + color + ';cursor:pointer;z-index:2147483646;box-shadow:0 8px 24px rgba(0,0,0,.2);display:flex;align-items:center;justify-content:center;transition:' + (calm ? 'none' : 'transform .2s') + ';background:' + color + ';overflow:visible';
  var chatIcon = '<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>';
  function closeIcon() { return '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="' + ink + '" stroke-width="2.4" stroke-linecap="round"><path d="M18 6 6 18M6 6l12 12"/></svg>'; }
  var face = chatIcon;
  btn.innerHTML = face;
  btn.onmouseenter = function () { if (!calm) btn.style.transform = 'scale(1.06)'; };
  btn.onmouseleave = function () { btn.style.transform = 'scale(1)'; };

  var teaser = document.createElement('div');
  teaser.style.cssText = 'position:fixed;bottom:94px;' + pos + ':20px;max-width:240px;background:#fff;color:#0f172a;font:14px/1.4 system-ui,-apple-system,Segoe UI,Roboto,Nirmala UI,Noto Sans Devanagari,Noto Sans Bengali,Noto Sans Tamil,Noto Sans Telugu,Noto Sans Kannada,Noto Sans Gujarati,Noto Sans Malayalam,sans-serif;padding:10px 30px 10px 14px;border-radius:14px;box-shadow:0 8px 30px rgba(0,0,0,.18);z-index:2147483646;display:none;cursor:pointer';
  var teaserClose = document.createElement('span');
  teaserClose.textContent = '\u00d7';
  teaserClose.setAttribute('aria-label', 'Dismiss');
  teaserClose.setAttribute('role', 'button');
  teaserClose.style.cssText = 'position:absolute;top:4px;right:9px;color:#94a3b8;font-size:18px;cursor:pointer';
  var teaserText = document.createElement('span');
  teaser.appendChild(teaserText);
  teaser.appendChild(teaserClose);

  function seen() { try { return sessionStorage.getItem('fw_teased_' + key); } catch (e) { return '1'; } }
  function markSeen() { try { sessionStorage.setItem('fw_teased_' + key, '1'); } catch (e) {} }

  fetch(origin + '/api/widget/' + encodeURIComponent(key) + '/meta?lang=' + encodeURIComponent(langs)).then(function (r) { return r.json(); }).then(function (m) {
    if (!m || !m.enabled) return;
    if (m.textColor) ink = m.textColor;
    face = '<img src="' + m.avatar + '" alt="" style="width:100%;height:100%;border-radius:50%;object-fit:cover;display:block;background:#fff">' +
      '<span style="position:absolute;bottom:1px;' + (pos === 'left' ? 'left' : 'right') + ':1px;width:13px;height:13px;border-radius:50%;background:#22c55e;border:2px solid #fff"></span>';
    if (!open) btn.innerHTML = face;
    btn.style.position = 'fixed';
    var tx = m.text || {};
    if (m.lang) teaser.setAttribute('lang', m.lang);
    btn.setAttribute('aria-label', tx.chatWith || ('Chat with ' + m.name));
    teaserClose.setAttribute('aria-label', tx.dismiss || 'Dismiss');
    if (tx.chatFrameTitle) frame.title = tx.chatFrameTitle;
    teaserText.textContent = tx.teaser || ('Hi, I\'m ' + m.name + '! \ud83d\udc4b');
    if (!seen()) setTimeout(function () { if (!open) teaser.style.display = 'block'; }, 2500);
  }).catch(function () {});

  var frame = document.createElement('iframe');
  frame.src = origin + '/widget/' + encodeURIComponent(key) + '?embed=1&lang=' + encodeURIComponent(langs);
  frame.title = 'Chat';
  frame.allow = 'clipboard-write';
  frame.style.cssText = 'position:fixed;bottom:96px;' + pos + ':20px;width:380px;height:600px;max-height:calc(100vh - 124px);max-width:calc(100vw - 40px);border:none;border-radius:16px;box-shadow:0 12px 48px rgba(0,0,0,.22);z-index:2147483647;display:none;background:#fff;color-scheme:normal';

  function toggle() {
    open = !open;
    frame.style.display = open ? 'block' : 'none';
    // Lets the chat play its splash screen the first time it is opened.
    if (open) { try { frame.contentWindow.postMessage({ type: 'helphai:open' }, origin); } catch (e) {} }
    teaser.style.display = 'none';
    markSeen();
    btn.innerHTML = open ? closeIcon() : face;
    btn.setAttribute('aria-expanded', open ? 'true' : 'false');
  }
  btn.onclick = toggle;
  teaser.onclick = toggle;
  teaserClose.onclick = function (e) { e.stopPropagation(); teaser.style.display = 'none'; markSeen(); };
  document.body.appendChild(teaser);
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
