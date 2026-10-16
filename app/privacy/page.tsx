'use client';

import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { Card } from '@/components/ui/card';

export default function PrivacyPage() {
  return (
    <div className="min-h-screen bg-gradient-to-b from-background to-muted/20">
      <div className="mx-auto max-w-3xl px-4 sm:px-6 lg:px-8 py-12 lg:py-20">
        <Link href="/" className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground transition-colors mb-8">
          <ArrowLeft className="h-4 w-4" />
          Back to home
        </Link>

        <h1 className="font-display text-4xl font-bold tracking-tight mb-2">Privacy Policy</h1>
        <p className="text-sm text-muted-foreground mb-10">Last updated: 28 September 2026</p>

        <Card className="p-6 lg:p-10 space-y-8 text-sm leading-relaxed text-muted-foreground">
          <section>
            <h2 className="font-display text-lg font-semibold text-foreground mb-3">1. Introduction</h2>
            <p>
              DairiQ ("we", "us", "our") operates the DairiQ dairy farm management platform. This Privacy Policy
              explains how we collect, use, store, and protect your personal data when you use our service.
              By creating an account and using DairiQ, you agree to the practices described in this policy.
            </p>
          </section>

          <section>
            <h2 className="font-display text-lg font-semibold text-foreground mb-3">2. Data We Collect</h2>
            <p className="mb-3">We collect the following types of data:</p>
            <ul className="space-y-2 pl-5 list-disc">
              <li><span className="font-medium text-foreground">Account data:</span> Your name, email address, and password (encrypted). Used for authentication and communication.</li>
              <li><span className="font-medium text-foreground">Farm data:</span> Information you enter about your farm, animals, milk production, health records, breeding records, and finances. This is your data — you own it.</li>
              <li><span className="font-medium text-foreground">Usage data:</span> How you interact with the app (pages visited, features used, session duration). Used to improve the product.</li>
              <li><span className="font-medium text-foreground">Payment data:</span> Transaction records for subscription payments. We do not store full card numbers — payment processing is handled by our payment providers (Stripe, M-Pesa/Safaricom).</li>
              <li><span className="font-medium text-foreground">Device data:</span> Device type, browser, and approximate location (country-level). Used for security and compatibility.</li>
            </ul>
          </section>

          <section>
            <h2 className="font-display text-lg font-semibold text-foreground mb-3">3. How We Use Your Data</h2>
            <ul className="space-y-2 pl-5 list-disc">
              <li>To provide and maintain the DairiQ service — storing your farm records and making them accessible across devices.</li>
              <li>To provide AI-powered insights and daily briefings based on your farm data.</li>
              <li>To process subscription payments and manage your plan.</li>
              <li>To send you important notifications about your account, such as trial expiry or payment receipts.</li>
              <li>To improve our features, fix bugs, and develop new capabilities based on aggregate usage patterns.</li>
              <li>To detect and prevent fraud, abuse, and unauthorised access.</li>
            </ul>
          </section>

          <section>
            <h2 className="font-display text-lg font-semibold text-foreground mb-3">4. Data Sharing</h2>
            <p className="mb-3">We do not sell your personal data or farm data to anyone. We share data only in these circumstances:</p>
            <ul className="space-y-2 pl-5 list-disc">
              <li><span className="font-medium text-foreground">Service providers:</span> We use Supabase (database hosting), and payment providers (Stripe, Safaricom M-Pesa). These providers process data on our behalf under strict data processing agreements.</li>
              <li><span className="font-medium text-foreground">Organisation members:</span> If you invite team members to your organisation, they can access farm data based on their assigned role.</li>
              <li><span className="font-medium text-foreground">Legal compliance:</span> If required by law, court order, or government regulation, we may disclose data to authorities. We will notify you unless legally prohibited.</li>
            </ul>
          </section>

          <section>
            <h2 className="font-display text-lg font-semibold text-foreground mb-3">5. Data Security</h2>
            <p>
              All data is encrypted in transit (TLS 1.2+) and at rest (AES-256). Access to production data is
              restricted to authorised engineers and is logged. We use row-level security in our database to
              ensure each organisation can only access its own data. Passwords are hashed using bcrypt. We
              undergo regular security reviews and never store full card numbers or M-Pesa PINs.
            </p>
          </section>

          <section>
            <h2 className="font-display text-lg font-semibold text-foreground mb-3">6. Data Retention</h2>
            <p>
              We retain your farm data for as long as your account is active. If you cancel your subscription,
              your data is preserved for 90 days in case you return. After 90 days of inactivity on a cancelled
              account, all farm data is permanently deleted. You can request immediate deletion at any time by
              contacting hello@dairiq.com. Audit logs are retained for 2 years for security and compliance.
            </p>
          </section>

          <section>
            <h2 className="font-display text-lg font-semibold text-foreground mb-3">7. Your Rights</h2>
            <ul className="space-y-2 pl-5 list-disc">
              <li><span className="font-medium text-foreground">Access:</span> You can view all your data through the app at any time.</li>
              <li><span className="font-medium text-foreground">Export:</span> You can export your farm data in CSV format from the Settings page.</li>
              <li><span className="font-medium text-foreground">Correction:</span> You can edit any of your farm data at any time.</li>
              <li><span className="font-medium text-foreground">Deletion:</span> You can delete individual records or your entire account. Account deletion is irreversible.</li>
              <li><span className="font-medium text-foreground">Opt-out:</span> You can opt out of non-essential communications (e.g. product updates) from Settings.</li>
            </ul>
          </section>

          <section>
            <h2 className="font-display text-lg font-semibold text-foreground mb-3">8. Offline Data</h2>
            <p>
              When you use DairiQ offline, data is stored locally on your device in an encrypted local database.
              This data is synced to our servers when you reconnect. If you uninstall the app before syncing,
              unsynced local data may be lost. We are not responsible for data loss on devices that was never
              synced to the cloud.
            </p>
          </section>

          <section>
            <h2 className="font-display text-lg font-semibold text-foreground mb-3">9. Children's Privacy</h2>
            <p>
              DairiQ is not intended for use by children under 16. We do not knowingly collect data from anyone
              under 16. If you believe a minor has created an account, please contact us and we will delete it.
            </p>
          </section>

          <section>
            <h2 className="font-display text-lg font-semibold text-foreground mb-3">10. Changes to This Policy</h2>
            <p>
              We may update this Privacy Policy from time to time. We will notify you of material changes via
              email or an in-app notification at least 30 days before they take effect. Continued use of DairiQ
              after the effective date constitutes acceptance of the updated policy.
            </p>
          </section>

          <section>
            <h2 className="font-display text-lg font-semibold text-foreground mb-3">11. Contact</h2>
            <p>
              Questions about this Privacy Policy? Contact us at <a href="mailto:privacy@dairiq.com" className="text-primary hover:underline">privacy@dairiq.com</a> or write to us at Ngong Lane Plaza, Ngong Road, Nairobi, Kenya.
            </p>
          </section>
        </Card>
      </div>
    </div>
  );
}
