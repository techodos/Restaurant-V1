import { type ClassValue, clsx } from "clsx";
import { twMerge } from "tailwind-merge";

/** Tailwind-aware class merge used by every shared UI primitive. */
export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}

/** The restaurant admin's URL (sub starts with "/"). One deployment = one restaurant, so it has no slug in it. */
export function adminPath(sub = ""): string {
  return `/admin${sub}`;
}

/** True for `/admin` and anything below it (not `/administrator`, not `/super-admin`). */
export function isAdminPath(pathname: string | null | undefined): boolean {
  return /^\/admin(?:\/|$)/.test(pathname ?? "");
}

/**
 * JSON for a `<script>` body (JSON-LD). JSON.stringify leaves `<` as is, and the payload carries text visitors
 * typed (review author/title/comment), so `</script><script>…` would end the block and run as markup (stored
 * XSS). Escaping `<` as a unicode escape keeps the same text for any JSON parser; U+2028/U+2029 likewise for old JS parsers.
 */
export function scriptSafeJson(data: unknown): string {
  return JSON.stringify(data)
    .replace(/</g, "\\u003c")
    .replace(new RegExp("[\\u2028\\u2029]", "g"), (separator) => `\\u${separator.charCodeAt(0).toString(16)}`);
}

/**
 * A URL slug (lowercase a–z, 0–9, hyphens: `server/validation/menu.ts`) from a display name. Accents are folded
 * ("Croffle à la Mode" -> "croffle-a-la-mode"). A name with no Latin letters or digits at all (Arabic "مشاوي",
 * Urdu, emoji) used to give "" — the admin form then refused to save until a slug was typed by hand — so it gets
 * `<fallback>-<short hash of the name>` instead: stable while the name stays the same, and distinct per name.
 */
export function slugify(value: string, fallback = "item"): string {
  const slug = value
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-+|-+$)/g, "")
    .slice(0, 100)
    .replace(/-+$/g, "");
  if (slug || !value.trim()) return slug;
  let hash = 0;
  for (const char of value.trim()) hash = (Math.imul(hash, 31) + char.codePointAt(0)!) >>> 0;
  return `${fallback}-${hash.toString(36)}`;
}
