export const appUrl = () => (process.env.APP_URL || "http://localhost:3000").replace(/\/$/, "");

/** Only same-site paths are allowed as a post-login redirect (no "//host" or "/\host" tricks). */
export const safeNextPath = (next: string | undefined | null) =>
  next && next.startsWith("/") && !next.startsWith("//") && !next.startsWith("/\\") ? next : "/app";
