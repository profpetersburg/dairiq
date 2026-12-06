import type { Metadata } from 'next';
import { VeterinariansLandingPage } from '@/components/landing/veterinarians-landing-page';

export const metadata: Metadata = {
  title: 'DairiQ for Veterinarians — Manage Your Veterinary Practice',
  description: 'A dedicated veterinary workspace to manage farm clients, appointments, consultations, animal health records, invoices and eligible earnings.',
  alternates: {
    canonical: '/veterinarians',
    languages: {
      en: '/veterinarians',
      sw: '/sw/veterinarians',
    },
  },
  openGraph: {
    type: 'website',
    locale: 'en_KE',
    siteName: 'DairiQ',
    title: 'DairiQ for Veterinarians',
    description: 'Manage veterinary clients, consultations and practice activity in one connected workspace.',
    url: 'https://dairiq.com/veterinarians',
  },
};

export default function VeterinariansPage() {
  return <VeterinariansLandingPage lang="en" />;
}
