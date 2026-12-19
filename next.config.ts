import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  // The hidden browser ships its own files; don't bundle it.
  // The alerts inbox (src/lib/alert-inbox.ts) reads Gmail over IMAP with these; plain Node packages.
  // Chromium itself isn't shipped: @sparticuz/chromium-min downloads it at run time (src/lib/trackers.ts).
  serverExternalPackages: ["@sparticuz/chromium-min", "puppeteer-core", "imapflow", "mailparser"],
  async redirects() {
    return [{ source: "/", destination: "/loads", permanent: false }];
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
