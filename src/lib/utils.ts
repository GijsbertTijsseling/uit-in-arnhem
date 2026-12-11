import { type ClassValue, clsx } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function formatDate(dateString: string | null | undefined, locale = "nl-NL"): string {
  if (!dateString) return "";
  try {
    const d = new Date(dateString);
    if (isNaN(d.getTime())) return dateString;
    return d.toLocaleDateString(locale, {
      day: "numeric",
      month: "short",
      year: "numeric",
    });
  } catch {
    return dateString || "";
  }
}

export function formatDateTime(dateString: string | null | undefined): string {
  if (!dateString) return "";
  try {
    const d = new Date(dateString);
    if (isNaN(d.getTime())) return dateString;
    return `${d.toLocaleDateString("nl-NL", {
      weekday: "short",
      day: "numeric",
      month: "short",
    })} om ${d.toLocaleTimeString("nl-NL", {
      hour: "2-digit",
      minute: "2-digit",
    })}`;
  } catch {
    return dateString || "";
  }
}

export function formatTime(dateString: string | null | undefined): string {
  if (!dateString) return "";
  try {
    const d = new Date(dateString);
    if (isNaN(d.getTime())) return "";
    return d.toLocaleTimeString("nl-NL", {
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return "";
  }
}

export function formatPrice(amount: number | null | undefined): string {
  if (amount == null || isNaN(amount)) return "–";
  return `€${amount.toFixed(2).replace(".", ",")}`;
}

export function isLogoFallbackImage(url?: string | null): boolean {
  if (!url) return true;
  const normalized = url.trim().toLowerCase();
  return (
    normalized === "/logo.png" ||
    normalized.endsWith("/logo.png") ||
    normalized.includes("/logo-placeholder")
  );
}

const DOMAIN_LABEL_REGEX = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i;
const TLD_REGEX = /^(?:[a-z]{2,63}|xn--[a-z0-9-]{2,59})$/i;

export function normalizeOptionalHttpUrl(
  raw?: string | null
): { valid: boolean; url?: string } {
  if (typeof raw !== "string") return { valid: true, url: undefined };
  const trimmed = raw.trim();
  if (!trimmed) return { valid: true, url: undefined };

  // Geen spaties toegestaan in een URL
  if (/\s/.test(trimmed)) {
    return { valid: false };
  }

  let candidate = trimmed;
  if (candidate.startsWith("//")) {
    candidate = `https:${candidate}`;
  } else if (/^[a-z][a-z0-9+.-]*:/i.test(candidate)) {
    // Andere protocollen dan http(s) afwijzen (zoals mailto:, javascript:, ftp:)
    if (!/^https?:\/\//i.test(candidate)) {
      return { valid: false };
    }
  } else {
    candidate = `https://${candidate}`;
  }

  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return { valid: false };
    }

    const hostname = parsed.hostname.toLowerCase();
    if (!hostname || !hostname.includes(".") || hostname.startsWith(".") || hostname.endsWith(".")) {
      return { valid: false };
    }

    const labels = hostname.split(".");
    const tld = labels[labels.length - 1];
    if (!TLD_REGEX.test(tld)) {
      return { valid: false };
    }

    if (!labels.every((label) => DOMAIN_LABEL_REGEX.test(label))) {
      return { valid: false };
    }

    return { valid: true, url: candidate };
  } catch {
    return { valid: false };
  }
}
