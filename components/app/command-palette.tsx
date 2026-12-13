'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Search } from 'lucide-react';
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command';
import { navGroups, isNavItemVisible } from '@/lib/app-nav';
import { useFarm } from '@/lib/farm-context';
import { usePreferences } from '@/lib/preferences-context';

export function CommandPalette({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const router = useRouter();
  const { isAdmin, canAccessFinance, isPlatformAdmin, isSuperAdmin, isMarketplaceAdmin, isInsuranceAdmin, isOrgOwner, isSupplier, isDriver, hasDriverProfile, isDriverVerified, isVeterinarian, farm, farms } = useFarm();
  const { t } = usePreferences();
  const isFarmMember = farms.length > 0 || !!farm;

  const go = (href: string) => {
    onOpenChange(false);
    router.push(href);
  };

  return (
    <CommandDialog open={open} onOpenChange={onOpenChange}>
      <CommandInput placeholder={t('shell.searchPages')} />
      <CommandList>
        <CommandEmpty>{t('shell.noResults')}</CommandEmpty>
        {navGroups.map((group) => {
          const items = group.items.filter((item) =>
            isNavItemVisible(item, { isAdmin, canAccessFinance, isPlatformAdmin, isSuperAdmin, isMarketplaceAdmin, isInsuranceAdmin, isOrgOwner, isSupplier, isDriver, hasDriverProfile, isDriverVerified, isFarmMember, isVeterinarian })
          );
          if (items.length === 0) return null;
          return (
            <CommandGroup key={group.labelKey} heading={t(group.labelKey)}>
              {items.map((item) => {
                const label = t(item.labelKey);
                const description = t(item.descriptionKey);
                return (
                  <CommandItem
                    key={item.href}
                    value={`${label} ${description}`}
                    onSelect={() => go(item.href)}
                    className="gap-3"
                  >
                    <item.icon className="h-4 w-4 shrink-0 text-muted-foreground" />
                    <span className="font-medium">{label}</span>
                    <span className="ml-auto hidden text-xs text-muted-foreground sm:block">
                      {description}
                    </span>
                  </CommandItem>
                );
              })}
            </CommandGroup>
          );
        })}
      </CommandList>
    </CommandDialog>
  );
}

export function CommandPaletteTrigger({ onOpen }: { onOpen: () => void }) {
  const [isMac, setIsMac] = useState(false);
  const { t } = usePreferences();

  useEffect(() => {
    setIsMac(/Mac|iPhone|iPad/.test(navigator.platform));
  }, []);

  return (
    <button
      id="tour-search"
      onClick={onOpen}
      className="hidden items-center gap-2 rounded-full border border-border bg-muted/40 px-3 py-1.5 text-sm text-muted-foreground transition-colors hover:border-primary/30 hover:text-foreground md:flex lg:w-64"
    >
      <Search className="h-3.5 w-3.5 shrink-0" />
      <span className="flex-1 text-left">{t('shell.search')}</span>
      <kbd className="hidden items-center gap-0.5 rounded border border-border bg-background px-1.5 py-0.5 font-mono text-[10px] font-medium lg:inline-flex">
        {isMac ? '⌘' : 'Ctrl'} K
      </kbd>
    </button>
  );
}
