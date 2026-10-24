import type { Metadata } from 'next';
import { JoinSections } from '@/components/landing/join';

export const revalidate = 3600;

const TITLE = 'Join DairiQ — Farm, Sell or Deliver';
const DESCRIPTION =
  'Three ways to join DairiQ: run a dairy farm, sell farm inputs as a verified supplier, or take delivery jobs as a driver. See exactly what each one needs before you start.';

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: {
    canonical: '/join',
    languages: {
      en: '/join',
      sw: '/sw/join',
      'x-default': '/join',
    },
  },
  openGraph: {
    type: 'website',
    siteName: 'DairiQ',
    title: TITLE,
    description: DESCRIPTION,
    url: 'https://dairiq.com/join',
  },
};

export default function JoinPage() {
  return <JoinSections lang="en" />;
}
