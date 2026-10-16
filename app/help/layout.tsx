import type { Metadata } from 'next';

const SITE_URL = 'https://dairiq.com';

const breadcrumbJsonLd = {
  '@context': 'https://schema.org',
  '@type': 'BreadcrumbList',
  itemListElement: [
    { '@type': 'ListItem', position: 1, name: 'Home', item: SITE_URL },
    { '@type': 'ListItem', position: 2, name: 'Help Centre', item: `${SITE_URL}/help` },
  ],
};

const helpPageJsonLd = {
  '@context': 'https://schema.org',
  '@type': 'FAQPage',
  url: `${SITE_URL}/help`,
  isPartOf: { '@type': 'WebSite', name: 'DairiQ', url: SITE_URL },
  publisher: { '@type': 'Organization', name: 'DairiQ', url: SITE_URL },
  mainEntity: [
    {
      '@type': 'Question',
      name: 'How do I create an account?',
      acceptedAnswer: {
        '@type': 'Answer',
        text: 'Click "Start Free" on the homepage, enter your email and a password, and you will be guided through creating your first farm. The whole process takes under 2 minutes.',
      },
    },
    {
      '@type': 'Question',
      name: 'How do I add my first cow?',
      acceptedAnswer: {
        '@type': 'Answer',
        text: 'Once you have created a farm, go to the Herd page and click "Add Animal". Enter the tag number, name, breed, sex, birth date, and other details. Your first 10 animals are free.',
      },
    },
    {
      '@type': 'Question',
      name: 'Does DairiQ work without internet?',
      acceptedAnswer: {
        '@type': 'Answer',
        text: 'Yes. The app is designed to work fully offline. You can add animals, record milk, log health events, and more — all without a connection. Data syncs automatically when you reconnect.',
      },
    },
    {
      '@type': 'Question',
      name: 'What payment methods do you accept?',
      acceptedAnswer: {
        '@type': 'Answer',
        text: 'We support M-Pesa and card payments (Visa/Mastercard). M-Pesa is available for Kenyan customers; card payments work internationally.',
      },
    },
    {
      '@type': 'Question',
      name: 'How much does DairiQ cost?',
      acceptedAnswer: {
        '@type': 'Answer',
        text: 'We have three plans: Starter (free for up to 10 animals), Professional (for growing herds), and Enterprise (for large operations). See our pricing page for current rates.',
      },
    },
    {
      '@type': 'Question',
      name: 'Can multiple people access the same farm?',
      acceptedAnswer: {
        '@type': 'Answer',
        text: 'Yes. Farm admins can invite team members from the Organisation page. Each person gets their own login with a role (admin, manager, or viewer).',
      },
    },
    {
      '@type': 'Question',
      name: 'Is my data secure?',
      acceptedAnswer: {
        '@type': 'Answer',
        text: 'Yes. All data is encrypted in transit and at rest. Access is controlled by role-based permissions, and every change is logged in an audit trail. Only people you invite can see your farm data.',
      },
    },
  ],
};

export const metadata: Metadata = {
  title: 'Help Centre — DairiQ Support & FAQs',
  description:
    'Find answers to common questions about DairiQ dairy farm management. Browse guides on getting started, herd management, offline sync, billing and payments, the AI assistant, account security, and more.',
  alternates: { canonical: '/help' },
  openGraph: {
    title: 'Help Centre — DairiQ Support & FAQs',
    description:
      'Find answers to common questions about DairiQ dairy farm management. Getting started, herd management, offline sync, billing, AI assistant, and more.',
    type: 'website',
  },
};

export default function HelpLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumbJsonLd) }}
      />
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(helpPageJsonLd) }}
      />
      {children}
    </>
  );
}
