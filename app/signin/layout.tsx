import type { Metadata } from 'next';
import { AuthProviders } from '@/components/providers';

export const metadata: Metadata = {
  title: 'Sign In — DairiQ',
  description: 'Sign in to your DairiQ dairy farm management dashboard.',
  alternates: { canonical: '/signin' },
  robots: { index: false, follow: true },
};

export default function SignInLayout({ children }: { children: React.ReactNode }) {
  return <AuthProviders>{children}</AuthProviders>;
}
