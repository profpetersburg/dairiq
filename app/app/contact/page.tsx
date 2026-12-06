import { redirect } from 'next/navigation';

/** Keep legacy in-app contact links working while using the public contact page. */
export default function AppContactRedirect() {
  redirect('/contact');
}
