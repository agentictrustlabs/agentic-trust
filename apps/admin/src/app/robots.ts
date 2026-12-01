import type { MetadataRoute } from 'next';
import { siteOrigin } from '@/lib/publicPages';

export default function robots(): MetadataRoute.Robots {
  return { rules: { userAgent: '*', allow: '/', disallow: ['/api/', '/admin-tools', '/messages'] }, sitemap: siteOrigin + '/sitemap.xml' };
}
