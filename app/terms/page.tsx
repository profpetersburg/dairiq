'use client';

import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { Card } from '@/components/ui/card';

export default function TermsPage() {
  return (
    <div className="min-h-screen bg-gradient-to-b from-background to-muted/20">
      <div className="mx-auto max-w-3xl px-4 sm:px-6 lg:px-8 py-12 lg:py-20">
        <Link href="/" className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground transition-colors mb-8">
          <ArrowLeft className="h-4 w-4" />
          Back to home
        </Link>

        <h1 className="font-display text-4xl font-bold tracking-tight mb-2">Terms of Service</h1>
        <p className="text-sm text-muted-foreground mb-10">Last updated: 28 September 2026</p>

        <Card className="p-6 lg:p-10 space-y-8 text-sm leading-relaxed text-muted-foreground">
          <section>
            <h2 className="font-display text-lg font-semibold text-foreground mb-3">1. Agreement to Terms</h2>
            <p>
              These Terms of Service ("Terms") govern your use of DairiQ, the dairy farm management platform
              operated by DairiQ ("we", "us", "our"). By creating an account or using the service, you agree
              to be bound by these Terms. If you do not agree, do not use DairiQ.
            </p>
          </section>

          <section>
            <h2 className="font-display text-lg font-semibold text-foreground mb-3">2. Eligibility</h2>
            <p>
              You must be at least 16 years old to create an account. By using DairiQ, you represent that you
              have the legal capacity to enter into this agreement and that the information you provide is
              accurate.
            </p>
          </section>

          <section>
            <h2 className="font-display text-lg font-semibold text-foreground mb-3">3. Your Account</h2>
            <ul className="space-y-2 pl-5 list-disc">
              <li>You are responsible for maintaining the security of your account credentials.</li>
              <li>You must provide accurate and complete information when creating your account.</li>
              <li>You are responsible for all activity that occurs under your account.</li>
              <li>Notify us immediately of any unauthorised use of your account.</li>
              <li>Organisation owners can invite members and assign roles. Members act on behalf of the organisation.</li>
            </ul>
          </section>

          <section>
            <h2 className="font-display text-lg font-semibold text-foreground mb-3">4. Acceptable Use</h2>
            <p className="mb-3">You agree not to:</p>
            <ul className="space-y-2 pl-5 list-disc">
              <li>Use DairiQ for any illegal or unauthorised purpose.</li>
              <li>Upload or transmit viruses, malware, or harmful code.</li>
              <li>Attempt to access data belonging to other organisations or users.</li>
              <li>Reverse engineer, decompile, or disassemble any part of the service.</li>
              <li>Use the service to store data that is not related to dairy farm management.</li>
              <li>Scrape, crawl, or automated-extract data from the service without permission.</li>
              <li>Interfere with or disrupt the service or servers.</li>
            </ul>
          </section>

          <section>
            <h2 className="font-display text-lg font-semibold text-foreground mb-3">5. Your Data</h2>
            <p>
              You retain ownership of all farm data you enter into DairiQ. You grant us a limited licence to
              process your data solely to provide and improve the service. You are responsible for the
              accuracy of data you enter. We are not liable for decisions made based on AI recommendations —
              the AI assistant provides suggestions, but you remain responsible for all farm management
              decisions.
            </p>
          </section>

          <section>
            <h2 className="font-display text-lg font-semibold text-foreground mb-3">6. Subscriptions and Billing</h2>
            <ul className="space-y-2 pl-5 list-disc">
              <li>DairiQ offers a 14-day free trial with full access. No payment is required during the trial.</li>
              <li>After the trial, you must select a subscription plan to continue using the service.</li>
              <li>Plans are billed monthly or annually, payable via M-Pesa or card.</li>
              <li>Payments are processed at the start of each billing cycle. You can upgrade, downgrade, or cancel at any time from Settings.</li>
              <li>Upgrades take effect immediately. Downgrades take effect at the next billing cycle.</li>
              <li>Cancellations stop future billing. Your data is retained for 90 days after cancellation.</li>
              <li>All fees are non-refundable except where required by law.</li>
              <li>Prices may change with 30 days' notice. Existing subscribers keep their current rate until the next renewal.</li>
            </ul>
          </section>

          <section>
            <h2 className="font-display text-lg font-semibold text-foreground mb-3">7. Offline Functionality</h2>
            <p>
              DairiQ is designed to work offline. Data entered offline is stored on your device and synced
              when connectivity returns. We are not responsible for data loss caused by device failure,
              app uninstallation, or other circumstances that prevent syncing of offline data. We recommend
              syncing regularly to protect your data.
            </p>
          </section>

          <section>
            <h2 className="font-display text-lg font-semibold text-foreground mb-3">8. Intellectual Property</h2>
            <p>
              DairiQ, including its software, design, branding, and content, is our intellectual property.
              You may not copy, modify, distribute, or create derivative works without our written consent.
              Your farm data remains your property.
            </p>
          </section>

          <section>
            <h2 className="font-display text-lg font-semibold text-foreground mb-3">9. Service Availability</h2>
            <p>
              We strive for 99.5% uptime but do not guarantee uninterrupted service. We are not liable for
              downtime caused by maintenance, infrastructure failures, internet connectivity issues, or
              events beyond our control. We will notify users of scheduled maintenance at least 24 hours
              in advance when possible.
            </p>
          </section>

          <section>
            <h2 className="font-display text-lg font-semibold text-foreground mb-3">10. Disclaimers</h2>
            <p>
              DairiQ is provided "as is" without warranties of any kind. AI-generated insights are
              recommendations only and do not constitute veterinary, agricultural, or financial advice.
              Always consult qualified professionals for animal health, breeding, and business decisions.
              We are not responsible for losses resulting from actions taken based on AI recommendations.
            </p>
          </section>

          <section>
            <h2 className="font-display text-lg font-semibold text-foreground mb-3">11. Limitation of Liability</h2>
            <p>
              To the maximum extent permitted by law, DairiQ shall not be liable for any indirect, incidental,
              special, or consequential damages, including loss of profits, data, or livestock. Our total
              liability for any claim shall not exceed the amount you paid us in the 12 months preceding the
              claim.
            </p>
          </section>

          <section>
            <h2 className="font-display text-lg font-semibold text-foreground mb-3">12. Termination</h2>
            <p>
              You can cancel your account at any time from Settings. We may suspend or terminate your account
              if you violate these Terms, if your account is inactive for more than 12 months, or if required
              by law. Upon termination, your data is deleted after 90 days unless legally required otherwise.
            </p>
          </section>

          <section>
            <h2 className="font-display text-lg font-semibold text-foreground mb-3">13. Governing Law</h2>
            <p>
              These Terms are governed by the laws of the Republic of Kenya. Any disputes shall be resolved
              in the courts of Nairobi, Kenya, unless you are a consumer with mandatory rights in your
              jurisdiction.
            </p>
          </section>

          <section>
            <h2 className="font-display text-lg font-semibold text-foreground mb-3">14. Changes to Terms</h2>
            <p>
              We may update these Terms from time to time. We will notify you of material changes via email
              or in-app notification at least 30 days before they take effect. Continued use of DairiQ after
              the effective date constitutes acceptance of the updated Terms.
            </p>
          </section>

          <section>
            <h2 className="font-display text-lg font-semibold text-foreground mb-3">15. Contact</h2>
            <p>
              Questions about these Terms? Contact us at <a href="mailto:legal@dairiq.com" className="text-primary hover:underline">legal@dairiq.com</a> or write to us at Ngong Lane Plaza, Ngong Road, Nairobi, Kenya.
            </p>
          </section>
        </Card>
      </div>
    </div>
  );
}
