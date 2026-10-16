import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Reset Password — DairiQ',
  description: 'Set a new password for your DairiQ account.',
  robots: { index: false, follow: true },
};

export default function ResetPasswordLayout({ children }: { children: React.ReactNode }) {
  return children;
}
