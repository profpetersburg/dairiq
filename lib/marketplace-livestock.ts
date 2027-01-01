/** Canonical categories for live farm animals. A head is one animal, not a freight unit. */
export const LIVESTOCK_CATEGORIES = ["Heifers","Dairy Cows","Bulls","Calves","Goats & Sheep","Pigs","Poultry","Other Farm Animals"] as const;

export function isLivestockCategory(category: string | null | undefined): boolean {
  return LIVESTOCK_CATEGORIES.some(value => value === category);
}

export function isLivestockUnit(unit: string | null | undefined): boolean {
  return unit?.trim().toLowerCase() === 'head';
}

export function isWholeAnimalCount(value: string | number): boolean {
  const count = Number(value);
  return Number.isSafeInteger(count) && count >= 0 && count <= 2147483647;
}
