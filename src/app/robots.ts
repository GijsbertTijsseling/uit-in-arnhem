import type { MetadataRoute } from 'next';

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      // Blokkeer agressieve AI- en SEO-scrapers die CDN/Image Optimization-limieten leegtrekken
      // (facebookexternalhit voor link-previews op Facebook/Instagram/WhatsApp blijft toegestaan)
      {
        userAgent: [
          'meta-externalagent',
          'meta-webindexer',
          'GPTBot',
          'ClaudeBot',
          'Bytespider',
          'CCBot',
          'SemrushBot',
          'AhrefsBot',
          'PetalBot',
          'Amazonbot',
        ],
        disallow: '/',
      },
      // Standaard zoekmachines (Googlebot, Bingbot, etc.) en social preview bots
      {
        userAgent: '*',
        allow: '/',
        disallow: ['/admin/', '/api/'],
      },
    ],
  };
}

