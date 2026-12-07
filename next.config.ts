import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  images: {
    // Beperk varianten: 640/828 voor kaarten & mobiel, 1200 voor grote desktop-banners (geen 1920/2048/3840 meer)
    deviceSizes: [640, 828, 1200],
    imageSizes: [128, 384],
    // Cache geoptimaliseerde afbeeldingen 31 dagen op Vercel
    minimumCacheTTL: 2678400,
    remotePatterns: [
      { protocol: "https", hostname: "**" },
      { protocol: "http", hostname: "**" },
    ],
  },
};

export default nextConfig;
