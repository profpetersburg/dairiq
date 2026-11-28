'use client';

import { useState } from 'react';
import { Cookie, Check, X, Settings as SettingsIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { Label } from '@/components/ui/label';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useCookieConsent } from '@/lib/cookie-consent';

const CATEGORIES = [
  {
    key: 'essential' as const,
    title: 'Strictly Necessary',
    description: 'These cookies are essential for the website to function and cannot be switched off. They support authentication, security, and core features.',
    alwaysOn: true,
  },
  {
    key: 'functional' as const,
    title: 'Functional / Preferences',
    description: 'These cookies remember your preferences, such as language and region, to provide a more personalised experience.',
    alwaysOn: false,
  },
  {
    key: 'analytics' as const,
    title: 'Analytics',
    description: 'These cookies help us understand how visitors use our website so we can improve the experience. All data is aggregated and anonymous.',
    alwaysOn: false,
  },
  {
    key: 'marketing' as const,
    title: 'Marketing / Advertising',
    description: 'These cookies are used to deliver relevant advertisements and track the effectiveness of advertising campaigns.',
    alwaysOn: false,
  },
];

export function CookieBanner() {
  const { bannerVisible, settingsOpen, acceptAll, rejectOptional, openSettings, closeSettings, savePreferences, consent } = useCookieConsent();

  if (!bannerVisible && !settingsOpen) return null;

  return (
    <>
      {bannerVisible && (
        <div className="fixed inset-x-0 bottom-0 z-[100] animate-fade-up">
          <div className="mx-auto max-w-7xl px-4 pb-4 sm:px-6 lg:px-8">
            <div className="rounded-2xl border border-border bg-card shadow-float">
              <div className="flex flex-col gap-4 p-5 sm:flex-row sm:items-start sm:gap-6 lg:p-6">
                <div className="flex shrink-0 items-center justify-center">
                  <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-primary/10">
                    <Cookie className="h-5 w-5 text-primary" aria-hidden="true" />
                  </div>
                </div>
                <div className="flex-1">
                  <h2 className="font-display text-base font-semibold">We value your privacy</h2>
                  <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
                    DairiQ uses essential cookies to keep the website working. With your permission, we also use analytics and other optional cookies to understand how visitors use our website and improve your experience. You can accept all cookies, reject optional cookies or customise your preferences.
                  </p>
                </div>
                <div className="flex flex-col gap-2 sm:flex-row sm:shrink-0 sm:flex-wrap sm:items-center sm:justify-end">
                  <Button size="sm" variant="outline" onClick={openSettings}>
                    <SettingsIcon className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                    Cookie settings
                  </Button>
                  <Button size="sm" variant="ghost" onClick={rejectOptional}>
                    Reject optional
                  </Button>
                  <Button size="sm" onClick={acceptAll}>
                    Accept all
                  </Button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      <CookieSettingsDialog
        open={settingsOpen}
        onOpenChange={closeSettings}
        currentConsent={consent}
        onSave={savePreferences}
        onAcceptAll={acceptAll}
      />
    </>
  );
}

function CookieSettingsDialog({
  open,
  onOpenChange,
  currentConsent,
  onSave,
  onAcceptAll,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  currentConsent: { essential: boolean; functional: boolean; analytics: boolean; marketing: boolean } | null;
  onSave: (prefs: { essential: boolean; functional: boolean; analytics: boolean; marketing: boolean }) => void;
  onAcceptAll: () => void;
}) {
  const [prefs, setPrefs] = useState({
    essential: true,
    functional: currentConsent?.functional ?? false,
    analytics: currentConsent?.analytics ?? false,
    marketing: currentConsent?.marketing ?? false,
  });

  const handleSave = () => {
    onSave(prefs);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Cookie className="h-5 w-5 text-primary" aria-hidden="true" />
            Cookie preferences
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-4">
          <p className="text-sm text-muted-foreground">
            Manage how DairiQ uses cookies on your device. Strictly necessary cookies cannot be disabled as they are required for the website to function.
          </p>

          <div className="space-y-3">
            {CATEGORIES.map((cat) => (
              <div
                key={cat.key}
                className="flex items-start justify-between gap-4 rounded-lg border border-border p-4"
              >
                <div className="flex-1">
                  <Label className="text-sm font-semibold">{cat.title}</Label>
                  <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                    {cat.description}
                  </p>
                  {cat.alwaysOn && (
                    <span className="mt-1.5 inline-flex items-center gap-1 text-xs font-medium text-leaf-700">
                      <Check className="h-3 w-3" aria-hidden="true" />
                      Always active
                    </span>
                  )}
                </div>
                <Switch
                  checked={cat.alwaysOn ? true : prefs[cat.key]}
                  disabled={cat.alwaysOn}
                  onCheckedChange={(checked) =>
                    setPrefs((prev) => ({ ...prev, [cat.key]: checked }))
                  }
                  aria-label={`Toggle ${cat.title} cookies`}
                />
              </div>
            ))}
          </div>

          <div className="flex flex-col gap-2 sm:flex-row sm:justify-between">
            <Button variant="ghost" size="sm" onClick={onAcceptAll}>
              Accept all
            </Button>
            <div className="flex gap-2">
              <Button variant="outline" size="sm" onClick={() => onOpenChange(false)}>
                Cancel
              </Button>
              <Button size="sm" onClick={handleSave}>
                Save preferences
              </Button>
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
