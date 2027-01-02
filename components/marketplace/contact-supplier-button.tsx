'use client';
import Link from 'next/link';
import { MessageCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { usePreferences } from '@/lib/preferences-context';

export function ContactSupplierButton({productId, productName}:{productId:string;productName:string}) {
  const {t}=usePreferences();
  return <Button asChild size="sm" variant="outline" className="min-h-10 w-full gap-1.5">
    <Link href={`/app/marketplace/messages?product=${encodeURIComponent(productId)}`} aria-label={t('mp.enquiry.contact')+': '+productName}>
      <MessageCircle className="h-4 w-4" aria-hidden />{t('mp.enquiry.contact')}
    </Link>
  </Button>;
}
