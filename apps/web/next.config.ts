import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Kontener na AWS albo serwer Node: jeden katalog z serwerem i zależnościami (miejsce działania: ADR-0088)
  output: "standalone",
  // Biblioteki z połączeniami sieciowymi i WebAssembly zostają w node_modules, poza paczką serwera
  serverExternalPackages: ["@electric-sql/pglite", "imapflow", "mailparser", "nodemailer", "postgres"],
  experimental: {
    globalNotFound: true,
    // Next.js po cichu ucina żądania przechodzące przez `src/proxy.ts` powyżej tej wielkości (domyślnie 10 MB), a
    // wiadomość z plikami ma do `SEND_BODY_LIMIT` z `src/server/attachments.ts`
    proxyClientMaxBodySize: "31mb",
  },
  poweredByHeader: false,
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
        ],
      },
    ];
  },
};

export default nextConfig;
