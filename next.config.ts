import type { NextConfig } from "next";

// WebContainers need SharedArrayBuffer, which browsers only expose on
// cross-origin isolated pages. These two headers turn isolation on. They go
// on every route, not only /playground, because client-side navigation from
// the dashboard keeps the same document: if the first page loaded was not
// isolated, the editor would not be either.
const crossOriginIsolation = [
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  { key: "Cross-Origin-Embedder-Policy", value: "require-corp" },
];

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // A package-lock.json in the parent folder made Next guess the wrong
  // workspace root; pin it to this project.
  turbopack: { root: process.cwd() },
  outputFileTracingRoot: process.cwd(),
  async headers() {
    return [{ source: "/:path*", headers: crossOriginIsolation }];
  },
  images: {
    // Avatars come from the OAuth providers only.
    remotePatterns: [
      { protocol: "https", hostname: "avatars.githubusercontent.com" },
      { protocol: "https", hostname: "lh3.googleusercontent.com" },
    ],
  },
  // The template route reads starter folders from disk at runtime; make sure
  // they are shipped with the serverless function.
  outputFileTracingIncludes: {
    "/api/template/[id]": ["./starters/starters-main/**/*"],
  },
  outputFileTracingExcludes: {
    "/api/template/[id]": ["./starters/starters-main/**/node_modules/**"],
  },
};

export default nextConfig;
