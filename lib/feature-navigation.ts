// Only customer feature destinations are controlled here, not administration.
export function filterFeatureNavigation<T extends { href: string }, G extends { items: T[] }>(
 groups: G[],
 { aiAvailable, insuranceAvailable }: { aiAvailable: boolean; insuranceAvailable: boolean },
): G[] {
 return groups.map(group => ({
  ...group,
  items: group.items.filter(({href}) =>
   (aiAvailable || (href !== '/app/ai' && !href.startsWith('/app/ai/'))) &&
   (insuranceAvailable || (href !== '/app/insurance' && !href.startsWith('/app/insurance/')))
  ),
 })).filter(group => group.items.length > 0);
}
