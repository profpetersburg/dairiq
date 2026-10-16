import type { Metadata } from 'next';
import { AppShell } from './app-shell';

export const metadata: Metadata = {
  title: {
    default: 'Dashboard — DairiQ',
    template: '%s — DairiQ',
  },
  description: 'Your dairy farm management dashboard.',
  robots: { index: false, follow: false },
};

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return <AppShell>{children}</AppShell>;
}
