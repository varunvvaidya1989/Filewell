import { avatarDataUri } from "@/lib/character";
import { cx } from "./ui";

/** A character's avatar: the custom image if set, else the generated portrait. Works in server and client components. */
export function CharacterAvatar({
  seed,
  color,
  url,
  size = 40,
  className,
  online,
}: {
  seed: string;
  color?: string;
  url?: string | null;
  size?: number;
  className?: string;
  online?: boolean;
}) {
  return (
    <span className={cx("relative inline-block shrink-0", className)} style={{ width: size, height: size }}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={url || avatarDataUri(seed, color)} alt="" width={size} height={size} className="h-full w-full rounded-full object-cover bg-white" />
      {online && (
        <span
          className="absolute bottom-0 right-0 rounded-full bg-emerald-500 ring-2 ring-white"
          style={{ width: Math.max(8, size / 4.5), height: Math.max(8, size / 4.5) }}
        />
      )}
    </span>
  );
}

export const avatarSrc = (a: { avatar_seed: string; brand_color: string; logo_url: string }) => a.logo_url || avatarDataUri(a.avatar_seed, a.brand_color);
