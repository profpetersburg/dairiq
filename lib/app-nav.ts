import {
  LayoutDashboard, Beef, Droplets, Heart, Stethoscope, Calculator, Bot,
  Settings, ShieldCheck, Shield, Globe, Building2, Wheat, Bell,
  type LucideIcon,
} from 'lucide-react';

export type NavItem = {
  href: string;
  labelKey: string;
  icon: LucideIcon;
  descriptionKey: string;
  adminOnly?: boolean;
  financeOnly?: boolean;
  ownerOrPlatform?: boolean;
  platformOnly?: boolean;
};

export type NavGroup = {
  labelKey: string;
  items: NavItem[];
};

export const navGroups: NavGroup[] = [
  {
    labelKey: 'nav.group.overview',
    items: [
      {
        href: '/app/dashboard',
        labelKey: 'nav.dashboard',
        icon: LayoutDashboard,
        descriptionKey: 'desc.dashboard',
      },
      {
        href: '/app/ai',
        labelKey: 'nav.ai',
        icon: Bot,
        descriptionKey: 'desc.ai',
      },
    ],
  },
  {
    labelKey: 'nav.group.herd',
    items: [
      { href: '/app/herd', labelKey: 'nav.herd', icon: Beef, descriptionKey: 'desc.herd' },
      { href: '/app/milk', labelKey: 'nav.milk', icon: Droplets, descriptionKey: 'desc.milk' },
      { href: '/app/breeding', labelKey: 'nav.breeding', icon: Heart, descriptionKey: 'desc.breeding' },
      { href: '/app/health', labelKey: 'nav.health', icon: Stethoscope, descriptionKey: 'desc.health' },
      { href: '/app/food', labelKey: 'nav.feed', icon: Wheat, descriptionKey: 'desc.feed' },
    ],
  },
  {
    labelKey: 'nav.group.business',
    items: [
      {
        href: '/app/finance',
        labelKey: 'nav.finance',
        icon: Calculator,
        descriptionKey: 'desc.finance',
        financeOnly: true,
      },
      {
        href: '/app/data-quality',
        labelKey: 'nav.dataQuality',
        icon: ShieldCheck,
        descriptionKey: 'desc.dataQuality',
        adminOnly: true,
      },
      {
        href: '/app/alerts',
        labelKey: 'nav.alerts',
        icon: Bell,
        descriptionKey: 'desc.alerts',
        adminOnly: true,
      },
    ],
  },
  {
    labelKey: 'nav.group.admin',
    items: [
      {
        href: '/app/admin',
        labelKey: 'nav.admin',
        icon: Shield,
        descriptionKey: 'desc.admin',
        adminOnly: true,
      },
      {
        href: '/app/organisation',
        labelKey: 'nav.organisation',
        icon: Building2,
        descriptionKey: 'desc.organisation',
        ownerOrPlatform: true,
      },
      {
        href: '/app/platform',
        labelKey: 'nav.platform',
        icon: Globe,
        descriptionKey: 'desc.platform',
        platformOnly: true,
      },
      { href: '/app/settings', labelKey: 'nav.settings', icon: Settings, descriptionKey: 'desc.settings' },
    ],
  },
];

export function navItemForPath(pathname: string): NavItem | undefined {
  return navGroups.flatMap((group) => group.items).find((item) => item.href === pathname);
}

export function isNavItemVisible(
  item: NavItem,
  access: {
    isAdmin: boolean;
    canAccessFinance: boolean;
    isPlatformAdmin: boolean;
    isOrgOwner: boolean;
  }
): boolean {
  if (item.financeOnly && !access.canAccessFinance) return false;
  if (item.adminOnly && !access.isAdmin) return false;
  if (item.ownerOrPlatform && !access.isOrgOwner && !access.isPlatformAdmin) return false;
  if (item.platformOnly && !access.isPlatformAdmin) return false;
  return true;
}
