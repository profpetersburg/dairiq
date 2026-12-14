import { redirect } from 'next/navigation';

export default function LegacyDriverVerificationRedirect() {
  redirect('/app/settings/driver-profile');
}
