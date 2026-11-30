import type { Metadata, Viewport } from "next";
import "@fontsource-variable/plus-jakarta-sans";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "Filewell — White-label AI assistants for agencies", template: "%s · Filewell" },
  description:
    "Give every client a branded AI assistant trained on their own documents. Knowledge bases, embeddable chat widget, conversation inbox and billing built in.",
};

export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#ffffff" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-white text-slate-900 font-sans">{children}</body>
    </html>
  );
}
