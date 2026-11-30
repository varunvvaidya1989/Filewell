"use client";
import { useEffect } from "react";
import { useRouter } from "next/navigation";

/** Re-renders the current server page every few seconds while the tab is visible. */
export function AutoRefresh({ everyMs = 15000 }: { everyMs?: number }) {
  const router = useRouter();
  useEffect(() => {
    const id = setInterval(() => {
      if (document.visibilityState === "visible") router.refresh();
    }, everyMs);
    return () => clearInterval(id);
  }, [router, everyMs]);
  return null;
}
