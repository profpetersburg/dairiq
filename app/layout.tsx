import './globals.css';
import type { Metadata } from 'next';
import { ServiceWorkerRegistration } from '@/components/offline/sw-registration';
import { InstallPrompt } from '@/components/offline/install-prompt';

const SITE_URL = 'https://dairiq.com';
const SITE_NAME = 'DairiQ';
const SITE_DESCRIPTION =
  "Track every cow, every litre and every shilling — even when you're offline. The complete dairy farm management platform with AI-powered insights, herd management, milk production tracking, breeding, health, and farm profitability analytics.";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: 'DairiQ — Run Your Dairy With Data',
    template: '%s | DairiQ',
  },
  description: SITE_DESCRIPTION,
  applicationName: SITE_NAME,
  authors: [{ name: 'DairiQ', url: SITE_URL }],
  creator: 'DairiQ',
  publisher: 'DairiQ',
  keywords: [
    'dairy farm management',
    'dairy management software',
    'cattle management',
    'milk production tracking',
    'dairy breeding software',
    'dairy herd health',
    'dairy farm accounting',
    'dairy AI assistant',
    'dairy farm management Kenya',
    'dairy farm management Africa',
    'offline dairy farm app',
    'herd management software',
    'cattle record keeping',
    'milk recording app',
    'dairy farm profitability',
    'livestock management system',
    'dairy farm software',
    'cow management app',
    'farm management platform',
    'dairy analytics',
  ],
  category: 'Agriculture',
  classification: 'Agriculture Software',
  icons: {
    icon: '/icon.svg',
    shortcut: '/icon.svg',
    apple: '/apple-touch-icon.png',
  },
  manifest: '/manifest.webmanifest',
  alternates: {
    canonical: '/',
    languages: {
      'en': '/',
    },
  },
  openGraph: {
    title: 'DairiQ — Run Your Dairy With Data',
    description: SITE_DESCRIPTION,
    url: SITE_URL,
    siteName: SITE_NAME,
    type: 'website',
    locale: 'en_US',
    images: [
      {
        url: '/og-image.webp',
        width: 1200,
        height: 630,
        alt: 'DairiQ — Dairy Farm Management Platform',
        type: 'image/webp',
      },
    ],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'DairiQ — Run Your Dairy With Data',
    description: SITE_DESCRIPTION,
    images: ['/og-image.webp'],
    creator: '@dairiq',
    site: '@dairiq',
  },
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      'max-image-preview': 'large',
      'max-snippet': -1,
      'max-video-preview': -1,
    },
  },
  other: {},
};

export const viewport = {
  themeColor: '#16a34a',
  width: 'device-width',
  initialScale: 1,
  maximumScale: 5,
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <link rel="alternate" hrefLang="en" href="https://dairiq.com/" />
        <link rel="alternate" hrefLang="sw" href="https://dairiq.com/sw" />
        <link rel="alternate" hrefLang="x-default" href="https://dairiq.com/" />
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,700;12..96,800&family=DM+Sans:wght@400;500;700&display=swap"
        />
      </head>
      <body className="font-sans antialiased">
        {children}
        <InstallPrompt />
        <ServiceWorkerRegistration />
      </body>
    </html>
  );
}
