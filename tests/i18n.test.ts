import { describe, expect, it } from "vitest";
import { LOCALES, fmt, localeFromText, resolveLocale, t, welcomeFor, widgetStrings, type WidgetKey } from "@/lib/i18n/widget";

const placeholders = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
const en = widgetStrings("en");
const keys = Object.keys(en) as WidgetKey[];

describe("widget translations", () => {
  for (const locale of LOCALES) {
    it(`${locale}: has every phrase, with the same placeholders as English`, () => {
      const s = widgetStrings(locale);
      expect(Object.keys(s).sort()).toEqual([...keys].sort());
      for (const k of keys) {
        expect(s[k].trim(), `${locale}.${k} is empty`).not.toBe("");
        expect(placeholders(s[k]), `${locale}.${k} placeholders`).toEqual(placeholders(en[k]));
      }
    });
  }

  it("non-English languages aren't left in English", () => {
    for (const locale of LOCALES.filter((l) => l !== "en")) {
      const s = widgetStrings(locale);
      // Every sentence-like phrase should differ from English (short labels like "AI" are fine either way).
      for (const k of ["teaser", "placeholder", "send", "tooMany", "cantAnswerNow", "waTextOnly"] as WidgetKey[])
        expect(s[k], `${locale}.${k}`).not.toBe(en[k]);
    }
  });

  it("fills placeholders and leaves unknown ones alone", () => {
    expect(fmt("Hi {name}, {other}", { name: "Tess" })).toBe("Hi Tess, {other}");
    expect(t("hi", "typing", { name: "Tess" })).toBe("Tess लिख रहे हैं…");
    expect(t("en", "sources", { n: 3 })).toBe("Sources (3)");
  });
});

describe("resolveLocale", () => {
  it("uses a fixed assistant language over the visitor's", () => {
    expect(resolveLocale("ta", "hi-IN,en")).toBe("ta");
  });
  it("picks the first supported language from the visitor's list", () => {
    expect(resolveLocale("auto", "hi-IN,hi;q=0.9,en-US;q=0.8")).toBe("hi");
    expect(resolveLocale("auto", "fr-FR,mr;q=0.8,en;q=0.5")).toBe("mr");
    expect(resolveLocale("auto", "EN-gb")).toBe("en");
  });
  it("falls back to English", () => {
    expect(resolveLocale("auto", "fr-FR,de")).toBe("en");
    expect(resolveLocale("auto", null)).toBe("en");
    expect(resolveLocale("klingon", "")).toBe("en");
    expect(resolveLocale(undefined, "bn-IN")).toBe("bn");
  });
});

describe("localeFromText", () => {
  it("recognises each script", () => {
    expect(localeFromText("मुझे अपॉइंटमेंट चाहिए")).toBe("hi");
    expect(localeFromText("আমার অর্ডার কোথায়?")).toBe("bn");
    expect(localeFromText("எனக்கு உதவி வேண்டும்")).toBe("ta");
    expect(localeFromText("నాకు సహాయం కావాలి")).toBe("te");
    expect(localeFromText("ನನಗೆ ಸಹಾಯ ಬೇಕು")).toBe("kn");
    expect(localeFromText("મને મદદ જોઈએ છે")).toBe("gu");
    expect(localeFromText("എനിക്ക് സഹായം വേണം")).toBe("ml");
  });
  it("returns null for Latin text, including Hinglish", () => {
    expect(localeFromText("What are your timings?")).toBeNull();
    expect(localeFromText("mujhe appointment chahiye")).toBeNull();
    expect(localeFromText("")).toBeNull();
  });
});

describe("welcomeFor", () => {
  const original = "Hi! How can I help?";
  it("uses the translation for the language, else the original", () => {
    const tr = JSON.stringify({ hi: "नमस्ते! मैं कैसे मदद कर सकती हूँ?" });
    expect(welcomeFor(original, tr, "hi")).toBe("नमस्ते! मैं कैसे मदद कर सकती हूँ?");
    expect(welcomeFor(original, tr, "ta")).toBe(original);
    expect(welcomeFor(original, tr, "en")).toBe(original);
  });
  it("ignores blank translations and broken JSON", () => {
    expect(welcomeFor(original, JSON.stringify({ hi: "   " }), "hi")).toBe(original);
    expect(welcomeFor(original, "{not json", "hi")).toBe(original);
    expect(welcomeFor(original, null, "hi")).toBe(original);
  });
});
