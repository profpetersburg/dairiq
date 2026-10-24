import Link from 'next/link';
import { FAQAccordion } from './faq-accordion';

export function FAQ() {
  return (
    <section id="faq" className="py-20 lg:py-28">
      <div className="mx-auto max-w-3xl px-4 sm:px-6 lg:px-8">
        <div className="mb-12 text-center">
          <p className="text-sm font-semibold uppercase tracking-wide text-primary">FAQ</p>
          <h2 className="mt-3 font-display text-3xl font-bold tracking-tight text-balance sm:text-4xl">
            Questions? We have answers.
          </h2>
        </div>

        <FAQAccordion />

        <p className="mt-8 text-center text-sm text-muted-foreground">
          Still have questions?{' '}
          <Link href="/contact" className="font-medium text-primary hover:underline">
            Talk to our team
          </Link>
        </p>
      </div>
    </section>
  );
}
