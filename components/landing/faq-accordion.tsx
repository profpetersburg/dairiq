'use client';

import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from '@/components/ui/accordion';
import type { Language } from '@/lib/i18n/dictionary';
import { landingT } from '@/lib/i18n/landing/dictionary';

const FAQ_IDS = ['1', '2', '3', '4', '5', '6', '7', '8'];

export function FAQAccordion({ lang }: { lang: Language }) {
  return (
    <Accordion type="single" collapsible className="space-y-3">
      {FAQ_IDS.map((id, i) => (
        <AccordionItem
          key={id}
          value={`item-${i}`}
          className="rounded-2xl border border-border bg-card px-5 transition-all data-[state=open]:border-primary/30 data-[state=open]:shadow-elevate"
        >
          <AccordionTrigger className="py-4 text-left font-medium hover:no-underline">
            {landingT(lang, `faq.q${id}`)}
          </AccordionTrigger>
          <AccordionContent className="pb-4 pt-0 leading-relaxed text-muted-foreground">
            {landingT(lang, `faq.a${id}`)}
          </AccordionContent>
        </AccordionItem>
      ))}
    </Accordion>
  );
}
