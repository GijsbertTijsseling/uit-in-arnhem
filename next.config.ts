import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  images: {
    // Beperk varianten tot 2 breedtes (640 voor kaarten/mobiel, 1080 voor banners/heroes)
    // om Vercel Image Transformations ruim binnen de limieten te houden.
    // Kleine thumbnails (/admin/*) en /logo.png gebruiken `unoptimized`.
    deviceSizes: [640, 1080],
    imageSizes: [],
    // Cache geoptimaliseerde afbeeldingen 31 dagen op Vercel
    minimumCacheTTL: 2678400,
    // LET OP BIJ NIEUWE SCRAPERS:
    // Voeg het afbeeldingen-domein van elke nieuwe externe scraper hieronder toe,
    // anders weigert `/_next/image` de afbeelding met een 400-fout.
    remotePatterns: [
      // Eigen Supabase Storage (uploads, artikelen, locaties, editorial)
      {
        protocol: "https",
        hostname: "ldvclkymaiopytbkjulp.supabase.co",
        pathname: "/storage/v1/object/public/**",
      },
      // Externe agenda-scrapers
      { protocol: "https", hostname: "www.musisenstadstheater.nl" },
      { protocol: "https", hostname: "apps.ticketmatic.com" },
      { protocol: "https", hostname: "www.luxorlive.nl" },
      { protocol: "https", hostname: "backend.focusarnhem.nl" },
    ],
  },
};

export default nextConfig;
