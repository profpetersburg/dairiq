import {
  LayoutDashboard, Beef, Droplets, Heart, Stethoscope, Calculator, Bot,
  Settings, ShieldCheck, Shield, Globe, Building2, Wheat, Bell,
  type LucideIcon,
} from 'lucide-react';

export type NavItem = {
  href: string;
  label: string;
  icon: LucideIcon;
  description: string;
  adminOnly?: boolean;
  financeOnly?: boolean;
  ownerOrPlatform?: boolean;
  platformOnly?: boolean;
};

export type NavGroup = {
  label: string;
  items: NavItem[];
};

export const navGroups: NavGroup[] = [
  {
    label: 'Overview',
    items: [
      {
        href: '/app/dashboard',
        label: 'Dashboard',
        icon: LayoutDashboard,
        description: 'Today at a glance',
      },
      {
        href: '/app/ai',
        label: 'AI Assistant',
        icon: Bot,
        description: 'Ask about your farm',
      },
    ],
  },
  {
    label: 'Herd operations',
    items: [
      { href: '/app/herd', label: 'Herd', icon: Beef, description: 'Animals and lineage' },
      { href: '/app/milk', label: 'Milk', icon: Droplets, description: 'Sessions and yields' },
      { href: '/app/breeding', label: 'Breeding', icon: Heart, description: 'Heat, AI and calving' },
      { href: '/app/health', label: 'Health', icon: Stethoscope, description: 'Treatments and withdrawals' },
      { href: '/app/food', label: 'Feed', icon: Wheat, description: 'Rations and inventory' },
    ],
  },
  {
    label: 'Business',
    items: [
      {
        href: '/app/finance',
        label: 'Finance',
        icon: Calculator,
        description: 'Revenue, costs and margin',
        financeOnly: true,
      },
      {
        href: '/app/data-quality',
        label: 'Data Quality',
        icon: ShieldCheck,
        description: 'Completeness checks',
        adminOnly: true,
      },
      {
        href: '/app/alerts',
        label: 'Alerts',
        icon: Bell,
        description: 'Thresholds and notifications',
        adminOnly: true,
      },
    ],
  },
  {
    label: 'Administration',
    items: [
      { href: '/app/admin', label: 'Farm Admin', icon: Shield, description: 'Team and permissions', adminOnly: true },
      {
        href: '/app/organisation',
        label: 'Organisation',
        icon: Building2,
        description: 'Farms and billing',
        ownerOrPlatform: true,
      },
      { href: '/app/platform', label: 'Platform', icon: Globe, description: 'Platform control', platformOnly: true },
      { href: '/app/settings', label: 'Settings', icon: Settings, description: 'Profile and account' },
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
