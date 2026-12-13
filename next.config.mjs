/** @type {import('next').NextConfig} */
const nextConfig = {
  serverExternalPackages: ["@pm-amm/sdk", "@anchor-lang/core", "@solana/web3.js", "@solana/spl-token", "bigint-buffer", "bs58"],
  turbopack: {
    resolveAlias: {
      fs: { browser: "./app/_lib/empty.js" },
      path: { browser: "./app/_lib/empty.js" },
      os: { browser: "./app/_lib/empty.js" },
      crypto: { browser: "./app/_lib/empty.js" },
    },
  },
  poweredByHeader: false,
};
export default nextConfig;
