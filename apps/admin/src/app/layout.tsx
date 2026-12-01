import type { Metadata } from 'next';
import './globals.css';
import dynamic from 'next/dynamic';
import { PublicPageContent } from '@/components/PublicPageContent';
import { ThemeRegistry } from '@/lib/ThemeRegistry';

import { AuthProvider } from '@/components/AuthProvider';
import { AgentsProvider } from '@/context/AgentsContext';
import { OwnedAgentsProvider } from '@/context/OwnedAgentsContext';

import { Web3AuthProvider } from '@/components/Web3AuthProvider';
import { WalletProvider } from '@/components/WalletProvider';

export const metadata: Metadata = {
  metadataBase: new URL('https://www.agentictrust.io'),
  title: 'Agent Explorer',
  other: { 'agent:instructions': 'Search the public site for source passages about agent identity, delegation and provenance.', 'agent:search': 'https://www.agentictrust.io/.well-known/search?q={query}' },
  description: 'Agent Explorer - Create, Update, Delete, and Transfer Agents',
  icons: {
    icon: '/8004AgentTabIcon.png',
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body>
        <ThemeRegistry>
          <Web3AuthProvider>
            <WalletProvider>
              <AuthProvider>
                <OwnedAgentsProvider>
                  <AgentsProvider><PublicPageContent>{children}</PublicPageContent></AgentsProvider>
                </OwnedAgentsProvider>
              </AuthProvider>
            </WalletProvider>
          </Web3AuthProvider>
        </ThemeRegistry>
      </body>
    </html>
  );
}
