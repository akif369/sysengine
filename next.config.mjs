export default {
  devIndicators: false,
  poweredByHeader: false,
  output: process.env.NODE_ENV === "production" ? "standalone" : undefined,
  // Next stops proxied API calls after 30 seconds. Hosted models can take
  // longer and the API already applies its own limits.
  experimental: { proxyTimeout: 120000 },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "no-referrer" },
          {
            key: "Content-Security-Policy",
            value: "frame-ancestors 'none'; base-uri 'self'; object-src 'none'",
          },
        ],
      },
    ];
  },
  async rewrites() {
    return [{ source: "/api/:path*", destination: "http://api:4000/:path*" }];
  },
};
