import {
  LayoutDashboard, Beef, Droplets, Heart, Stethoscope, Calculator, Bot,
  Settings, ShieldCheck, Shield, Globe, Building2, Wheat, Bell,
  Store, ShoppingBasket, PackageSearch, Truck, Wallet,
  BadgeCheck, SlidersHorizontal, MapPin, Bike, Tag, Star, Umbrella, FileText,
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
  superAdminOnly?: boolean;
  marketplaceAdminOnly?: boolean;
  insuranceAdminOnly?: boolean;
  supplierOnly?: boolean;
  driverOnly?: boolean;
  driverVerificationOnly?: boolean;
  driverVerifiedOnly?: boolean;
  farmOnly?: boolean;
  buyerOnly?: boolean;
  vetOnly?: boolean;
  vetOnboardingOnly?: boolean;
  hideForVet?: boolean;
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
        farmOnly: true,
      },
      {
        href: '/app/ai',
        labelKey: 'nav.ai',
        icon: Bot,
        descriptionKey: 'desc.ai',
        farmOnly: true,
      },
    ],
  },
  {
    labelKey: 'nav.group.herd',
    items: [
      { href: '/app/herd', labelKey: 'nav.herd', icon: Beef, descriptionKey: 'desc.herd', farmOnly: true },
      { href: '/app/milk', labelKey: 'nav.milk', icon: Droplets, descriptionKey: 'desc.milk', farmOnly: true },
      { href: '/app/breeding', labelKey: 'nav.breeding', icon: Heart, descriptionKey: 'desc.breeding', farmOnly: true },
      { href: '/app/health', labelKey: 'nav.health', icon: Stethoscope, descriptionKey: 'desc.health', farmOnly: true },
      { href: '/app/food', labelKey: 'nav.feed', icon: Wheat, descriptionKey: 'desc.feed', farmOnly: true },
      {
        href: '/app/insurance',
        labelKey: 'nav.insurance',
        icon: Umbrella,
        descriptionKey: 'desc.insurance',
        farmOnly: true,
      },
    ],
  },
  {
    labelKey: 'nav.group.marketplace',
    items: [
      {
        href: '/app/marketplace',
        labelKey: 'nav.marketplace',
        icon: Store,
        descriptionKey: 'desc.marketplace',
        buyerOnly: true,
      },
      {
        href: '/app/marketplace/basket',
        labelKey: 'nav.basket',
        icon: ShoppingBasket,
        descriptionKey: 'desc.basket',
        buyerOnly: true,
      },
      {
        href: '/app/marketplace/orders',
        labelKey: 'nav.myOrders',
        icon: PackageSearch,
        descriptionKey: 'desc.myOrders',
        buyerOnly: true,
      },
      {
        href: '/app/marketplace/wallet',
        labelKey: 'nav.wallet',
        icon: Wallet,
        descriptionKey: 'desc.wallet',
        buyerOnly: true,
      },
      {
        href: '/app/supplier',
        labelKey: 'nav.supplierPortal',
        icon: Store,
        descriptionKey: 'desc.supplierPortal',
        supplierOnly: true,
      },
      {
        href: '/app/supplier/onboarding',
        labelKey: 'nav.supplierKyc',
        icon: BadgeCheck,
        descriptionKey: 'desc.supplierKyc',
        supplierOnly: true,
      },
      {
        href: '/app/supplier/products',
        labelKey: 'nav.supplierProducts',
        icon: PackageSearch,
        descriptionKey: 'desc.supplierProducts',
        supplierOnly: true,
      },
      {
        href: '/app/supplier/orders',
        labelKey: 'nav.supplierOrders',
        icon: Truck,
        descriptionKey: 'desc.supplierOrders',
        supplierOnly: true,
      },
      {
        href: '/app/supplier/promotions',
        labelKey: 'nav.supplierPromotions',
        icon: Tag,
        descriptionKey: 'desc.supplierPromotions',
        supplierOnly: true,
      },
      {
        href: '/app/supplier/reviews',
        labelKey: 'nav.supplierReviews',
        icon: Star,
        descriptionKey: 'desc.supplierReviews',
        supplierOnly: true,
      },
      {
        href: '/app/supplier/payouts',
        labelKey: 'nav.supplierPayouts',
        icon: Wallet,
        descriptionKey: 'desc.supplierPayouts',
        supplierOnly: true,
      },
      {
        href: '/app/supplier/delivery',
        labelKey: 'nav.supplierDelivery',
        icon: MapPin,
        descriptionKey: 'desc.supplierDelivery',
        supplierOnly: true,
      },
      {
        href: '/app/supplier/drivers',
        labelKey: 'nav.supplierDrivers',
        icon: Bike,
        descriptionKey: 'desc.supplierDrivers',
        supplierOnly: true,
      },
      {
        href: '/app/supplier/alerts',
        labelKey: 'nav.supplierAlerts',
        icon: Bell,
        descriptionKey: 'desc.supplierAlerts',
        supplierOnly: true,
      },
      {
        href: '/app/marketplace/deliveries',
        labelKey: 'nav.myDeliveries',
        icon: Truck,
        descriptionKey: 'desc.myDeliveries',
        hideForVet: true,
      },
      {
        href: '/app/driver/verification',
        labelKey: 'nav.driverVerification',
        icon: BadgeCheck,
        descriptionKey: 'desc.driverVerification',
        driverVerificationOnly: true,
      },
      {
        href: '/app/driver',
        labelKey: 'nav.driverPortal',
        icon: Bike,
        descriptionKey: 'desc.driverPortal',
        driverOnly: true,
        driverVerifiedOnly: true,
      },
      {
        href: '/app/platform/marketplace',
        labelKey: 'nav.marketplaceAdmin',
        icon: SlidersHorizontal,
        descriptionKey: 'desc.marketplaceAdmin',
        marketplaceAdminOnly: true,
      },
      {
        href: '/app/platform/vet-verification',
        labelKey: 'nav.vetVerification',
        icon: ShieldCheck,
        descriptionKey: 'desc.vetVerification',
        platformOnly: true,
      },
      {
        href: '/app/vet/onboarding',
        labelKey: 'nav.vetOnboarding',
        icon: BadgeCheck,
        descriptionKey: 'desc.vetOnboarding',
        vetOnboardingOnly: true,
      },
    ],
  },
  {
    labelKey: 'nav.group.vet',
    items: [
      {
        href: '/app/vet',
        labelKey: 'nav.vetPortal',
        icon: Stethoscope,
        descriptionKey: 'desc.vetPortal',
        vetOnly: true,
      },
      {
        href: '/app/vet/onboarding',
        labelKey: 'nav.vetOnboarding',
        icon: BadgeCheck,
        descriptionKey: 'desc.vetOnboarding',
        vetOnboardingOnly: true,
      },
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
        href: '/app/platform/insurance',
        labelKey: 'nav.insuranceAdmin',
        icon: Umbrella,
        descriptionKey: 'desc.insuranceAdmin',
        insuranceAdminOnly: true,
      },
      {
        href: '/app/platform/insurance/logs',
        labelKey: 'nav.insuranceLogs',
        icon: FileText,
        descriptionKey: 'desc.insuranceLogs',
        insuranceAdminOnly: true,
      },
      {
        href: '/app/platform/vet-admin',
        labelKey: 'nav.vetAdmin',
        icon: Stethoscope,
        descriptionKey: 'desc.vetAdmin',
        platformOnly: true,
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

export type NavAccess = {
  isAdmin: boolean;
  canAccessFinance: boolean;
  isPlatformAdmin: boolean;
  isSuperAdmin: boolean;
  isMarketplaceAdmin: boolean;
  isInsuranceAdmin: boolean;
  isOrgOwner: boolean;
  isSupplier: boolean;
  isDriver: boolean;
  hasDriverProfile: boolean;
  isDriverVerified: boolean;
  isFarmMember: boolean;
  isVeterinarian: boolean;
};

export function isNavItemVisible(item: NavItem, access: NavAccess): boolean {
  if (item.financeOnly && !access.canAccessFinance) return false;
  if (item.adminOnly && !access.isAdmin) return false;
  if (item.ownerOrPlatform && !access.isOrgOwner && !access.isPlatformAdmin) return false;
  if (item.platformOnly && !access.isPlatformAdmin) return false;
  if (item.superAdminOnly && !access.isSuperAdmin) return false;
  if (item.marketplaceAdminOnly && !access.isMarketplaceAdmin) return false;
  if (item.insuranceAdminOnly && !access.isInsuranceAdmin) return false;
  if (item.supplierOnly && !access.isSupplier) return false;
  if (item.driverOnly && !access.isDriver) return false;
  if (item.driverVerificationOnly && !access.hasDriverProfile) return false;
  if (item.driverVerifiedOnly && !access.isDriverVerified) return false;
  if (item.farmOnly && !access.isFarmMember) return false;
  if (item.buyerOnly && access.isSupplier && !access.isFarmMember) return false;
  // Veterinarians are scoped to the vet portal, onboarding and settings only:
  // no marketplace buying, supplier verification or delivery tracking.
  if (access.isVeterinarian && (item.buyerOnly || item.hideForVet)) return false;
  if (item.vetOnly && !access.isVeterinarian) return false;
  if (item.vetOnboardingOnly && !access.isVeterinarian) return false;
  return true;
}
