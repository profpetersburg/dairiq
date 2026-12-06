import type { Metadata } from 'next';
import { VeterinariansLandingPage } from '@/components/landing/veterinarians-landing-page';

export const metadata: Metadata = {
  title: 'DairiQ kwa Madaktari wa Mifugo — Simamia Huduma Zako',
  description: 'Sehemu maalum ya kusimamia wateja wa mashamba, miadi, mashauriano, rekodi za afya ya wanyama, ankara na mapato yanayostahili.',
  alternates: {
    canonical: '/sw/veterinarians',
    languages: {
      en: '/veterinarians',
      sw: '/sw/veterinarians',
    },
  },
  openGraph: {
    type: 'website',
    locale: 'sw_KE',
    siteName: 'DairiQ',
    title: 'DairiQ kwa Madaktari wa Mifugo',
    description: 'Simamia wateja, mashauriano na shughuli za kliniki katika sehemu moja iliyounganishwa.',
    url: 'https://dairiq.com/sw/veterinarians',
  },
};

export default function SwahiliVeterinariansPage() {
  return <VeterinariansLandingPage lang="sw" />;
}
