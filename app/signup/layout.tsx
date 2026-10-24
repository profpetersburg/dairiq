import type { Metadata } from 'next';
import { AuthProviders } from '@/components/providers';

export const metadata: Metadata = {
  title: 'Start Free — DairiQ',
  description:
    'Create your free DairiQ account. Set up your dairy farm in under 2 minutes. Free for up to 10 animals, no credit card needed.',
  alternates: { canonical: '/signup' },
  robots: { index: false, follow: true },
};

export default function SignUpLayout({ children }: { children: React.ReactNode }) {
  return <AuthProviders>{children}</AuthProviders>;
}
