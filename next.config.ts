import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";

const withNextIntl = createNextIntlPlugin("./src/i18n/request.ts");

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  // Native / worker-based packages used to render PDF plans: loaded from node_modules at runtime.
  serverExternalPackages: ["pdfjs-dist", "@napi-rs/canvas"],
  async headers() {
    // Only public tours (/{locale}/t/{slug}) may be shown inside other sites' iframes;
    // everything else refuses to be framed (clickjacking protection for the cabinet and sign-in).
    const deny = [
      { key: "X-Frame-Options", value: "DENY" },
      { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
    ];
    return [
      { source: "/", headers: deny },
      { source: "/:locale", headers: deny },
      { source: "/:locale/:rest((?!t/).*)", headers: deny },
      {
        source: "/:locale/t/:slug",
        headers: [{ key: "Content-Security-Policy", value: "frame-ancestors *" }],
      },
    ];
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

export default withNextIntl(nextConfig);
