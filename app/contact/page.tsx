'use client';

import { useState, useEffect } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowLeft, Mail, MessageSquare, MapPin, Phone, Loader2, CheckCircle2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { Card } from '@/components/ui/card';
import { supabase } from '@/lib/supabase';

type SiteSettings = {
  contact_email: string;
  contact_phone: string;
  office_address: string;
  help_centre_url: string;
};

const defaultSettings: SiteSettings = {
  contact_email: 'hello@dairiq.com',
  contact_phone: '+254 700 000 000',
  office_address: 'Nairobi, Kenya\nNgong Lane Plaza\nNgong Road',
  help_centre_url: '/help',
};

export default function ContactPage() {
  const router = useRouter();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [loading, setLoading] = useState(false);
  const [sent, setSent] = useState(false);
  const [settings, setSettings] = useState<SiteSettings>(defaultSettings);
  const [settingsLoading, setSettingsLoading] = useState(true);

  useEffect(() => {
    (async () => {
      const { data } = await supabase
        .from('site_settings')
        .select('contact_email, contact_phone, office_address, help_centre_url')
        .eq('id', 1)
        .maybeSingle();
      if (data) setSettings(data);
      setSettingsLoading(false);
    })();
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    // In production this would POST to an edge function or email service
    await new Promise((r) => setTimeout(r, 1000));
    setLoading(false);
    setSent(true);
    setName(''); setEmail(''); setSubject(''); setMessage('');
  };

  const addressLines = settings.office_address.split('\n').filter(Boolean);

  return (
    <div className="min-h-screen bg-gradient-to-b from-background to-muted/20">
      <div className="mx-auto max-w-4xl px-4 sm:px-6 lg:px-8 py-12 lg:py-20">
        <button type="button" onClick={() => router.back()} className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground transition-colors mb-8">
          <ArrowLeft className="h-4 w-4" />
          Back
        </button>

        <div className="text-center mb-12">
          <h1 className="font-display text-4xl font-bold tracking-tight sm:text-5xl text-balance">
            Get in touch
          </h1>
          <p className="mt-4 text-lg text-muted-foreground text-pretty max-w-2xl mx-auto">
            Questions about DairiQ? Need help getting started? Want to partner with us? We'd love to hear from you.
          </p>
        </div>

        <div className="grid lg:grid-cols-3 gap-6">
          <div className="space-y-4">
            <Card className="p-5">
              <div className="flex items-center gap-3 mb-2">
                <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary/10 text-primary">
                  <Mail className="h-4.5 w-4.5" />
                </div>
                <h3 className="font-semibold">Email</h3>
              </div>
              <p className="text-sm text-muted-foreground">For general enquiries and support</p>
              <a href={`mailto:${settings.contact_email}`} className="text-sm font-medium text-primary hover:underline mt-1 block">
                {settingsLoading ? '—' : settings.contact_email}
              </a>
            </Card>

            <Card className="p-5">
              <div className="flex items-center gap-3 mb-2">
                <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary/10 text-primary">
                  <Phone className="h-4.5 w-4.5" />
                </div>
                <h3 className="font-semibold">Phone</h3>
              </div>
              <p className="text-sm text-muted-foreground">Mon–Fri, 8am–6pm EAT</p>
              <a href={`tel:${settings.contact_phone.replace(/\s/g, '')}`} className="text-sm font-medium text-primary hover:underline mt-1 block">
                {settingsLoading ? '—' : settings.contact_phone}
              </a>
            </Card>

            <Card className="p-5">
              <div className="flex items-center gap-3 mb-2">
                <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary/10 text-primary">
                  <MapPin className="h-4.5 w-4.5" />
                </div>
                <h3 className="font-semibold">Office</h3>
              </div>
              <p className="text-sm text-muted-foreground whitespace-pre-line">
                {settingsLoading ? '—' : addressLines.join('\n')}
              </p>
            </Card>

            <Card className="p-5">
              <div className="flex items-center gap-3 mb-2">
                <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary/10 text-primary">
                  <MessageSquare className="h-4.5 w-4.5" />
                </div>
                <h3 className="font-semibold">Help Centre</h3>
              </div>
              <p className="text-sm text-muted-foreground">Browse guides and FAQs</p>
              <Link href={settings.help_centre_url} className="text-sm font-medium text-primary hover:underline mt-1 block">
                Visit Help Centre
              </Link>
            </Card>
          </div>

          <div className="lg:col-span-2">
            <Card className="p-6 lg:p-8">
              {sent ? (
                <div className="flex flex-col items-center justify-center py-12 text-center">
                  <CheckCircle2 className="h-12 w-12 text-success mb-4" />
                  <h3 className="font-display text-xl font-semibold mb-2">Message sent!</h3>
                  <p className="text-muted-foreground mb-6">We'll get back to you within 24 hours.</p>
                  <Button variant="outline" onClick={() => setSent(false)}>Send another message</Button>
                </div>
              ) : (
                <form onSubmit={handleSubmit} className="space-y-4">
                  <h2 className="font-display text-xl font-semibold mb-2">Send us a message</h2>
                  <div className="grid sm:grid-cols-2 gap-4">
                    <div className="space-y-2">
                      <Label htmlFor="name">Name *</Label>
                      <Input id="name" value={name} onChange={(e) => setName(e.target.value)} required placeholder="Jane Farmer" />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="email">Email *</Label>
                      <Input id="email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required placeholder="jane@farm.com" />
                    </div>
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="subject">Subject *</Label>
                    <Input id="subject" value={subject} onChange={(e) => setSubject(e.target.value)} required placeholder="I'd like to know more about..." />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="message">Message *</Label>
                    <Textarea id="message" value={message} onChange={(e) => setMessage(e.target.value)} required rows={5} placeholder="Tell us how we can help..." />
                  </div>
                  <Button type="submit" disabled={loading} className="w-full">
                    {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Send Message'}
                  </Button>
                </form>
              )}
            </Card>
          </div>
        </div>
      </div>
    </div>
  );
}
