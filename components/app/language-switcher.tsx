'use client';

import { useState } from 'react';
import { Check, Globe, Loader2 } from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { usePreferences } from '@/lib/preferences-context';
import { LANGUAGES, type Language } from '@/lib/i18n/dictionary';
import { cn } from '@/lib/utils';

export function LanguageSwitcher({ variant = 'icon' }: { variant?: 'icon' | 'full' }) {
  const { language, setLanguage, t } = usePreferences();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(false);

  const change = async (code: Language) => {
    if (code === language) return;
    setError(false);
    setSaving(true);
    try {
      await setLanguage(code);
    } catch {
      setError(true);
    } finally {
      setSaving(false);
    }
  };

  const menu = (
    <DropdownMenuContent align={variant === 'icon' ? 'end' : 'start'} className="w-48">
      <DropdownMenuLabel>{t('lang.change')}</DropdownMenuLabel>
      {LANGUAGES.map((option) => (
        <DropdownMenuItem key={option.code} onClick={() => change(option.code)} className="gap-2">
          <span className="flex-1">{option.native}</span>
          {option.code === language && <Check className="h-4 w-4 text-primary" />}
        </DropdownMenuItem>
      ))}
    </DropdownMenuContent>
  );

  if (variant === 'full') {
    return (
      <div className="flex items-center justify-between gap-4">
        <div className="min-w-0">
          <p className="text-sm font-medium">{t('prefs.language')}</p>
          <p className="text-sm text-muted-foreground">{t('prefs.languageHint')}</p>
          {error && <p className="mt-1 text-xs text-destructive">{t('lang.saveFailed')}</p>}
        </div>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button className="flex shrink-0 items-center gap-2 rounded-lg border border-border bg-background px-3 py-2 text-sm font-medium transition-colors hover:border-primary/30 hover:bg-muted">
              <Globe className="h-4 w-4 text-muted-foreground" />
              {LANGUAGES.find((l) => l.code === language)?.native ?? 'English'}
              {saving && <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" />}
            </button>
          </DropdownMenuTrigger>
          {menu}
        </DropdownMenu>
      </div>
    );
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          className="flex h-9 items-center gap-1.5 rounded-full border border-border px-2.5 text-xs font-semibold uppercase text-muted-foreground transition-colors hover:border-primary/30 hover:text-foreground"
          aria-label={t('lang.change')}
        >
          {saving ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Globe className="h-3.5 w-3.5" />
          )}
          <span className={cn(language === 'sw' && 'text-primary')}>{language}</span>
        </button>
      </DropdownMenuTrigger>
      {menu}
    </DropdownMenu>
  );
}
