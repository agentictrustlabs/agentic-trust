import type { MetadataRoute } from 'next';
import { publicPages, siteOrigin } from '@/lib/publicPages';

export default function sitemap(): MetadataRoute.Sitemap {
  return publicPages.map(page => ({ url: new URL(page.path, siteOrigin).href }));
}
