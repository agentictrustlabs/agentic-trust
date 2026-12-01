'use client';

import { usePathname } from 'next/navigation';
import { useEffect, useState, type ReactNode } from 'react';
import { publicPages } from '@/lib/publicPages';

// Wallet tools depend on browser state. Public reading routes can render on the server.
export function PublicPageContent({ children }: { children: ReactNode }) {
  const path = usePathname();
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  return mounted || publicPages.some(page => page.path === path) ? children : null;
}
