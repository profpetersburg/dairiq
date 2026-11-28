'use client';

import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Cookie } from 'lucide-react';
import { useCookieConsent } from '@/lib/cookie-consent';

export default function CookiesPage() {
  const { openSettings } = useCookieConsent();

  return (
    <div className="min-h-screen bg-gradient-to-b from-background to-muted/20">
      <div className="mx-auto max-w-3xl px-4 sm:px-6 lg:px-8 py-12 lg:py-20">
        <Link href="/" className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground transition-colors mb-8">
          <ArrowLeft className="h-4 w-4" />
          Back to home
        </Link>

        <h1 className="font-display text-4xl font-bold tracking-tight mb-2">Cookie Policy</h1>
        <p className="text-sm text-muted-foreground mb-10">Last updated: 28 November 2026</p>

        <Card className="p-6 lg:p-10 space-y-8 text-sm leading-relaxed text-muted-foreground">
          <section>
            <h2 className="font-display text-lg font-semibold text-foreground mb-3">1. What Are Cookies</h2>
            <p>
              Cookies are small text files stored on your device when you visit a website. They allow the website
              to remember your actions and preferences over a period of time, so you don't have to re-enter them
              every time you visit. DairiQ uses cookies to keep the website working, remember your preferences,
              and understand how visitors use our platform.
            </p>
          </section>

          <section>
            <h2 className="font-display text-lg font-semibold text-foreground mb-3">2. Why DairiQ Uses Cookies</h2>
            <p>
              We use cookies to provide essential functionality (such as keeping you signed in), to remember your
              language and display preferences, to measure how our website is used so we can improve it, and — only
              with your consent — to deliver relevant content and advertising. You have full control over which
              optional cookies are set on your device.
            </p>
          </section>

          <section>
            <h2 className="font-display text-lg font-semibold text-foreground mb-3">3. Cookie Categories</h2>

            <h3 className="font-medium text-foreground mt-4 mb-2">Strictly Necessary</h3>
            <p className="mb-4">
              These cookies are essential for the website to function. They enable authentication, security,
              session management, and core features. Without them, parts of the website will not work. These
              cookies cannot be disabled.
            </p>

            <h3 className="font-medium text-foreground mt-4 mb-2">Functional / Preferences</h3>
            <p className="mb-4">
              These cookies remember your preferences, such as language selection and display settings, so we can
              provide a more personalised experience. They are only set with your consent.
            </p>

            <h3 className="font-medium text-foreground mt-4 mb-2">Analytics</h3>
            <p className="mb-4">
              These cookies collect anonymous, aggregated information about how visitors use our website — which
              pages are most popular, how long visitors stay, and whether error messages appear. We use this data
              to improve the website. They are only set with your consent.
            </p>

            <h3 className="font-medium text-foreground mt-4 mb-2">Marketing / Advertising</h3>
            <p>
              These cookies are used to deliver advertisements that are relevant to your interests and to measure
              the effectiveness of advertising campaigns. They are only set with your consent.
            </p>
          </section>

          <section>
            <h2 className="font-display text-lg font-semibold text-foreground mb-3">4. Third-Party Cookies and Services</h2>
            <p className="mb-3">
              DairiQ may use the following third-party services that set cookies:
            </p>
            <ul className="space-y-2 pl-5 list-disc">
              <li><span className="font-medium text-foreground">Supabase:</span> Authentication and session management (strictly necessary).</li>
              <li><span className="font-medium text-foreground">Analytics providers:</span> If analytics consent is granted, an analytics provider may set cookies to measure website usage.</li>
              <li><span className="font-medium text-foreground">Payment providers (Stripe, M-Pesa, Paystack):</span> These may set cookies on their own domains during the checkout process. DairiQ does not control these cookies — see each provider's own cookie policy.</li>
            </ul>
          </section>

          <section>
            <h2 className="font-display text-lg font-semibold text-foreground mb-3">5. Cookie Retention Periods</h2>
            <ul className="space-y-2 pl-5 list-disc">
              <li><span className="font-medium text-foreground">Strictly necessary:</span> Session cookies expire when you close your browser. Persistent essential cookies last up to 1 year.</li>
              <li><span className="font-medium text-foreground">Functional:</span> Up to 1 year.</li>
              <li><span className="font-medium text-foreground">Analytics:</span> Up to 2 years, depending on the provider.</li>
              <li><span className="font-medium text-foreground">Marketing:</span> Up to 2 years, depending on the provider.</li>
              <li><span className="font-medium text-foreground">Consent record:</span> Your consent preference is stored for 6 months, after which we will ask for your consent again.</li>
            </ul>
          </section>

          <section>
            <h2 className="font-display text-lg font-semibold text-foreground mb-3">6. How to Change or Withdraw Consent</h2>
            <p className="mb-4">
              You can change your cookie preferences at any time. Click the button below to open the cookie settings
              panel, or use the "Cookie settings" link in the website footer.
            </p>
            <Button variant="outline" size="sm" onClick={openSettings} className="mb-4">
              <Cookie className="mr-1.5 h-4 w-4" aria-hidden="true" />
              Open cookie settings
            </Button>
            <p>
              If you withdraw consent, we will stop setting optional cookies on your device. Existing optional
              cookies will be cleared from your browser. Essential cookies will remain as they are required for
              the website to function.
            </p>
            <p className="mt-3">
              You can also clear cookies directly in your browser settings. Most browsers allow you to refuse
              cookies or alert you when cookies are being sent. Refer to your browser's help documentation for
              instructions.
            </p>
          </section>

          <section>
            <h2 className="font-display text-lg font-semibold text-foreground mb-3">7. Consent Expiry</h2>
            <p>
              Your consent is stored on your device and persists across visits for 6 months. After this period,
              or if we materially change our cookie policy, we will ask for your consent again. You will not see
              the consent banner repeatedly as long as you have a valid, unexpired consent record.
            </p>
          </section>

          <section>
            <h2 className="font-display text-lg font-semibold text-foreground mb-3">8. Contact</h2>
            <p>
              Questions about our use of cookies? Contact us at{' '}
              <a href="mailto:support@dairiq.com" className="text-primary hover:underline">support@dairiq.com</a>{' '}
              or write to us at Ngong Lane Plaza, Ngong Road, Nairobi, Kenya.
            </p>
          </section>
        </Card>
      </div>
    </div>
  );
}
