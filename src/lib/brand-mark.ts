/**
 * The HelpHai mark: an "H" whose crossbar is a chat bubble with typing dots, on the brand gradient
 * tile (indigo → violet → magenta, with a soft highlight). Drawn on a 64×64 grid.
 * One source for the in-app logo (components/ui.tsx) and the home-screen icon (app/apple-icon.tsx);
 * app/icon.svg is a copy of markSvg(32) — keep it in step when the mark changes.
 */

const BODY = `<defs>
<linearGradient id="hh-t" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#4f46e5"/><stop offset=".55" stop-color="#7c3aed"/><stop offset="1" stop-color="#c026d3"/></linearGradient>
<radialGradient id="hh-l" cx=".25" cy=".15" r=".7"><stop offset="0" stop-color="#fff" stop-opacity=".35"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient>
<linearGradient id="hh-i" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#4f46e5"/><stop offset="1" stop-color="#a21caf"/></linearGradient>
</defs>
<rect width="64" height="64" rx="RADIUS" fill="url(#hh-t)"/>
<rect width="64" height="64" rx="RADIUS" fill="url(#hh-l)"/>
<rect x="12" y="12" width="10" height="40" rx="5" fill="#fff"/>
<rect x="42" y="12" width="10" height="40" rx="5" fill="#fff"/>
<path d="M22 23h20a3 3 0 0 1 3 3v12a3 3 0 0 1-3 3H30l-5 4.2V41h-3a3 3 0 0 1-3-3V26a3 3 0 0 1 3-3z" fill="#fff"/>
<circle cx="25.5" cy="32" r="2.7" fill="url(#hh-i)"/><circle cx="32" cy="32" r="2.7" fill="url(#hh-i)"/><circle cx="38.5" cy="32" r="2.7" fill="url(#hh-i)"/>`;

/** The full mark as an SVG document. `radius` is the tile's corner radius on the 64 grid (0 = square). */
export function markSvg(size: number, radius = 16): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 64 64">
${BODY.replaceAll("RADIUS", String(radius))}
</svg>`;
}

/** The mark as a data URI, for an <img>. */
export const markDataUri = (size: number, radius = 16) => `data:image/svg+xml,${encodeURIComponent(markSvg(size, radius))}`;
