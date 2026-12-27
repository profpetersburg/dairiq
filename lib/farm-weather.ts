// Structured farm location takes precedence. Kenya never uses optional legacy free text.
export type FarmWeatherLocation = { town?: string | null; county?: string | null; country: string; location?: string | null };
export type WeatherPlace = { name?: string; country?: string; country_code?: string; admin1?: string; admin2?: string; admin3?: string; admin4?: string; latitude: number; longitude: number };
const normalize = (s?: string | null) => (s ?? '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const region = (s?: string | null) => normalize(s).replace(/\s+county$/, '');
export function weatherSearchInput(farm: FarmWeatherLocation) {
  const kenya = normalize(farm.country) === 'kenya';
  const town = farm.town?.trim() || (!kenya ? farm.location?.split(',')[0].trim() : '') || '';
  const county = farm.county?.trim() || '';
  if (!town || !farm.country?.trim() || (kenya && !county)) return null;
  return { town, county, country: farm.country.trim(), kenya };
}
export function chooseWeatherPlace(matches: WeatherPlace[], input: NonNullable<ReturnType<typeof weatherSearchInput>>): WeatherPlace | null {
  const country = normalize(input.country);
  const valid = matches.filter(place => Number.isFinite(place.latitude) && Number.isFinite(place.longitude) &&
    (input.kenya ? (place.country_code ? place.country_code.toUpperCase() === 'KE' : normalize(place.country) === 'kenya') : normalize(place.country) === country));
  const exact = valid.filter(place => normalize(place.name) === normalize(input.town));
  const inCounty = (place: WeatherPlace) => [place.admin1, place.admin2, place.admin3, place.admin4].some(value => region(value) === region(input.county));
  if (input.kenya) return exact.find(inCounty) ?? null;
  return exact[0] ?? null;
}
