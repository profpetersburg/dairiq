import type { Metadata } from 'next';
import { StaffSignIn } from './staff-sign-in';

export const metadata: Metadata = {
  title: 'Staff sign-in',
  robots: { index: false, follow: false },
};

export default function StaffLoginPage() {
  return <StaffSignIn />;
}
