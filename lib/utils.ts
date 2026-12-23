import { clsx, type ClassValue } from "clsx"
import { twMerge } from "tailwind-merge"

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

/**
 * Routes a remote avatar through Next's image optimizer so it is served from
 * our own origin. Under COEP: require-corp a plain <img> pointing at another
 * origin is blocked unless that origin sends a CORP header.
 */
export function avatarSrc(url?: string | null, size = 64) {
  if (!url) return undefined
  if (url.startsWith("/")) return url
  return `/_next/image?url=${encodeURIComponent(url)}&w=${size}&q=75`
}
