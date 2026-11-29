/**
 * Characters: every assistant gets a persona with a name, role, personality and
 * a procedurally generated avatar. Pure functions — safe on server and client.
 */

export const CHARACTER_NAMES = [
  "Ava", "Milo", "Luna", "Theo", "Iris", "Felix", "Nova", "Oscar", "Hazel", "Leo",
  "Maya", "Jasper", "Ruby", "Finn", "Cleo", "Arlo", "Zara", "Otis", "Ivy", "Rafael",
  "Nina", "Hugo", "Sienna", "Kai", "Lola", "Ezra", "Mira", "Atlas", "Penny", "Remy",
  "Aria", "Silas", "Juno", "Rowan", "Elsie", "Dante", "Freya", "Omar", "Willa", "Bodhi",
  "Priya", "Mateo", "Noor", "Kenji", "Amara", "Diego", "Sana", "Tobias", "Leila", "Andre",
  "Yara", "Emil", "Talia", "Nico", "Asha", "Bruno", "Coco", "Idris", "Lena", "Marco",
  "Esme", "Ravi", "Greta", "Soren", "Wren", "Malik", "Pia", "Quinn", "Rosa", "Sami",
  "Tess", "Umar", "Vera", "Wes", "Xena", "Yusuf", "Zoe", "Anya", "Bea", "Cyrus",
  "Dalia", "Eli", "Fern", "Gio", "Hana", "Ines", "Jude", "Kira", "Lars", "Mina",
  "Nell", "Odin", "Poppy", "Rio", "Sage", "Tara", "Uma", "Vince", "Willow", "Yuki",
];

export type PersonalityId = "friendly" | "professional" | "playful" | "calm" | "concise";

export const PERSONALITIES: Record<PersonalityId, { label: string; blurb: string; prompt: string }> = {
  friendly: {
    label: "Friendly",
    blurb: "Warm, upbeat and welcoming",
    prompt: "Warm, upbeat and welcoming. Speak naturally, like a helpful person at the front desk, and make visitors feel looked after.",
  },
  professional: {
    label: "Professional",
    blurb: "Polished, precise and courteous",
    prompt: "Polished, precise and courteous. Use clear, formal language; no slang and no emoji.",
  },
  playful: {
    label: "Playful",
    blurb: "Cheerful with a light sense of humour",
    prompt: "Cheerful and lightly witty. An occasional emoji or playful phrase is fine, but never at the expense of accuracy or clarity.",
  },
  calm: {
    label: "Calm expert",
    blurb: "Reassuring and patient",
    prompt: "Calm, reassuring and patient, suited to sensitive or stressful topics. Explain things step by step without rushing.",
  },
  concise: {
    label: "Concise",
    blurb: "Short, direct answers",
    prompt: "Brief and direct. Answer in as few words as possible while staying friendly and accurate.",
  },
};

export const personalityFor = (id: string | null | undefined) =>
  PERSONALITIES[(id && id in PERSONALITIES ? id : "friendly") as PersonalityId];

export function pickCharacterName(taken: Iterable<string>, rand: () => number = Math.random): string {
  const used = new Set([...taken].map((n) => n.trim().toLowerCase()));
  const free = CHARACTER_NAMES.filter((n) => !used.has(n.toLowerCase()));
  if (free.length) return free[Math.floor(rand() * free.length)];
  // Pool exhausted: add a numeric suffix.
  for (let i = 2; ; i++) {
    const base = CHARACTER_NAMES[Math.floor(rand() * CHARACTER_NAMES.length)];
    if (!used.has(`${base} ${i}`.toLowerCase())) return `${base} ${i}`;
  }
}

export const randomSeed = () => Math.random().toString(36).slice(2, 10);

/** Instructions that make Claude speak as the character. */
export function characterPrompt(c: { character_name: string; character_role: string; personality: string; brand: string }) {
  const p = personalityFor(c.personality);
  return `Your name is ${c.character_name}${c.character_role ? `, the ${c.character_role}` : ""} for ${c.brand}.
Stay in character as ${c.character_name}: refer to yourself by that name if asked who you are, and sign off naturally rather than as "an AI model".
Be honest that you are an AI assistant if someone sincerely asks whether they are talking to a human.
Personality: ${p.prompt}`;
}

// ---------------------------------------------------------------------------
// Avatar generator: deterministic illustrated portraits from a seed string.
// ---------------------------------------------------------------------------

function rng(seed: string) {
  let h = 1779033703 ^ seed.length;
  for (let i = 0; i < seed.length; i++) {
    h = Math.imul(h ^ seed.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  let a = h >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const BACKGROUNDS = ["#fde68a", "#bfdbfe", "#c7d2fe", "#fbcfe8", "#bbf7d0", "#fed7aa", "#ddd6fe", "#a5f3fc", "#fecaca", "#d9f99d"];
const SKINS = ["#f8d5c2", "#f1c4a5", "#e0a982", "#c68863", "#a36a47", "#7a4b2f", "#5c3a24"];
const HAIR_COLORS = ["#2b1d14", "#4a3020", "#7b4a26", "#b7742f", "#e2b25a", "#8d8d8d", "#1f2937", "#9b2c2c", "#5b21b6"];
const SHIRTS = ["#4f46e5", "#0e7490", "#be185d", "#15803d", "#b45309", "#334155", "#7c3aed", "#0369a1", "#dc2626"];

const pick = <T,>(r: () => number, arr: T[]) => arr[Math.floor(r() * arr.length)];

export type AvatarParts = { bg: string; skin: string; hair: string; shirt: string; hairStyle: number; eyes: number; mouth: number; accessory: number };

export function avatarParts(seed: string): AvatarParts {
  const r = rng(seed || "filewell");
  return {
    bg: pick(r, BACKGROUNDS),
    skin: pick(r, SKINS),
    hair: pick(r, HAIR_COLORS),
    shirt: pick(r, SHIRTS),
    hairStyle: Math.floor(r() * 6),
    eyes: Math.floor(r() * 3),
    mouth: Math.floor(r() * 3),
    accessory: Math.floor(r() * 5),
  };
}

/** Returns a standalone SVG document (64x64 viewBox). `accent` tints the shirt when given. */
export function avatarSvg(seed: string, accent?: string): string {
  const p = avatarParts(seed);
  const shirt = accent || p.shirt;
  const ink = "#1f2937";
  const back: string[] = [];
  const front: string[] = [];

  switch (p.hairStyle) {
    case 0: // short crop
      front.push(`<path d="M18.5 29 C18 13 46 13 45.5 29 C43 21.5 37 18.5 32 18.5 C27 18.5 21 21.5 18.5 29Z" fill="${p.hair}"/>`);
      break;
    case 1: // long
      back.push(`<path d="M16.5 31 C15 11 49 11 47.5 31 L49 50 C44 53 20 53 15 50Z" fill="${p.hair}"/>`);
      front.push(`<path d="M18.5 30 C19 14 45 14 45.5 30 C42 22 37 20 30 21 C25 22 21 25 18.5 30Z" fill="${p.hair}"/>`);
      break;
    case 2: // top bun
      front.push(`<circle cx="32" cy="12.5" r="6.5" fill="${p.hair}"/>`);
      front.push(`<path d="M18.5 29 C18 14 46 14 45.5 29 C43 22 37 19.5 32 19.5 C27 19.5 21 22 18.5 29Z" fill="${p.hair}"/>`);
      break;
    case 3: // curly
      for (const [x, y, rr] of [[20, 24, 5], [25, 18, 5.5], [32, 16, 6], [39, 18, 5.5], [44, 24, 5], [18, 30, 3.5], [46, 30, 3.5]])
        front.push(`<circle cx="${x}" cy="${y}" r="${rr}" fill="${p.hair}"/>`);
      break;
    case 4: // side part / swoop
      front.push(`<path d="M18.5 30 C17 15 44 11 46 27 C41 20 33 20 26 24 C23 25.5 20 27.5 18.5 30Z" fill="${p.hair}"/>`);
      break;
    default: // buzz
      front.push(`<path d="M19 27 C20 15 44 15 45 27 C40 22 24 22 19 27Z" fill="${p.hair}" opacity="0.85"/>`);
  }

  const eyes =
    p.eyes === 0
      ? `<circle cx="27" cy="31" r="1.7" fill="${ink}"/><circle cx="37" cy="31" r="1.7" fill="${ink}"/>`
      : p.eyes === 1
        ? `<path d="M25 31.5 Q27 29 29 31.5 M35 31.5 Q37 29 39 31.5" stroke="${ink}" stroke-width="1.6" fill="none" stroke-linecap="round"/>`
        : `<circle cx="27" cy="31" r="1.7" fill="${ink}"/><path d="M35 31.5 Q37 29 39 31.5" stroke="${ink}" stroke-width="1.6" fill="none" stroke-linecap="round"/>`;

  const mouth =
    p.mouth === 0
      ? `<path d="M28 37 Q32 40.5 36 37" stroke="${ink}" stroke-width="1.6" fill="none" stroke-linecap="round"/>`
      : p.mouth === 1
        ? `<path d="M27.5 36.5 Q32 42.5 36.5 36.5Z" fill="#7f1d1d"/>`
        : `<path d="M29.5 37.5 Q32 39 34.5 37.5" stroke="${ink}" stroke-width="1.6" fill="none" stroke-linecap="round"/>`;

  let accessory = "";
  if (p.accessory === 1)
    accessory = `<g fill="none" stroke="${ink}" stroke-width="1.3"><circle cx="27" cy="31" r="4.2"/><circle cx="37" cy="31" r="4.2"/><path d="M31.2 31 H32.8"/></g>`;
  else if (p.accessory === 2)
    accessory = `<g fill="none" stroke="#111827" stroke-width="2.2" stroke-linecap="round"><path d="M17.5 31 C17.5 13 46.5 13 46.5 31"/></g><rect x="15" y="28" width="5" height="8" rx="2.5" fill="#111827"/><rect x="44" y="28" width="5" height="8" rx="2.5" fill="#111827"/><path d="M18 35 Q20 41 27 40.5" stroke="#111827" stroke-width="1.6" fill="none" stroke-linecap="round"/><circle cx="27.5" cy="40.5" r="1.4" fill="#111827"/>`;
  else if (p.accessory === 3)
    accessory = `<circle cx="19.2" cy="35.5" r="1.3" fill="#fbbf24"/><circle cx="44.8" cy="35.5" r="1.3" fill="#fbbf24"/>`;

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" fill="${p.bg}"/>${back.join("")}<path d="M9 64 C11 50 21 45.5 32 45.5 C43 45.5 53 50 55 64Z" fill="${shirt}"/><rect x="27.5" y="38" width="9" height="9" rx="3" fill="${p.skin}"/><path d="M27.5 44 Q32 48 36.5 44 L36.5 46 Q32 50 27.5 46Z" fill="#000" opacity="0.08"/><ellipse cx="19.3" cy="31.5" rx="2.2" ry="3" fill="${p.skin}"/><ellipse cx="44.7" cy="31.5" rx="2.2" ry="3" fill="${p.skin}"/><ellipse cx="32" cy="30" rx="13" ry="14" fill="${p.skin}"/>${front.join("")}${eyes}<circle cx="24" cy="35.5" r="2.2" fill="#f43f5e" opacity="0.18"/><circle cx="40" cy="35.5" r="2.2" fill="#f43f5e" opacity="0.18"/>${mouth}${accessory}</svg>`;
}

export const avatarDataUri = (seed: string, accent?: string) =>
  `data:image/svg+xml;utf8,${encodeURIComponent(avatarSvg(seed, accent))}`;
