import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { StoreProvider } from '@/components/providers/StoreProvider';
import './globals.css';

export const metadata: Metadata = {
  title: 'Creatiq — AI Creator Studio',
  description: 'Multi-user AI Creator Studio Workspace',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen antialiased">
        <StoreProvider>{children}</StoreProvider>
      </body>
    </html>
  );
}
