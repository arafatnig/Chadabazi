import type { Metadata } from 'next';
import './globals.css';
import { AppProvider } from '../lib/appStore';

export const metadata: Metadata = {
  title: 'Chadabazi — Anonymous Reporting Platform',
  description: 'Secure, anonymous, evidence-based extortion reporting and independent case oversight.',
  icons: {
    icon: '/logo.jpg',
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-[#F5F5F7] text-[#1D1D1F] antialiased">
        <AppProvider>{children}</AppProvider>
      </body>
    </html>
  );
}
