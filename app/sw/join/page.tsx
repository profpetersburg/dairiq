import type { Metadata } from 'next';
import { JoinSections } from '@/components/landing/join';

export const revalidate = 3600;

const TITLE = 'Jiunge na DairiQ — Fuga, Uza au Safirisha';
const DESCRIPTION =
  'Njia tatu za kujiunga na DairiQ: fuga ng\u2019ombe wa maziwa, uza pembejeo za shamba kama msambazaji aliyethibitishwa, au pokea kazi za usafirishaji kama dereva.';

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: {
    canonical: '/sw/join',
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
    url: 'https://dairiq.com/sw/join',
  },
};

export default function SwahiliJoinPage() {
  return <JoinSections lang="sw" />;
}
