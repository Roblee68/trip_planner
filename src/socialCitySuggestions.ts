import municipalities from './data/canadianMunicipalities.json';
import { socialPlaceKey } from './socialPlaces';

// Source: Statistics Canada, Standard Geographical Classification 2021, census subdivisions.
// https://www.statcan.gc.ca/en/subjects/standard/sgc/2021/index
const fold = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase().trim();
const entries = municipalities.map(label => ({ label, name: fold(label.split(',')[0]), full: fold(label) }));

export function socialCitySearchMatches(label: string, query: string): boolean {
  return fold(label).includes(fold(query));
}

export function suggestCanadianSocialCities(query: string, openCities: string[] = [], limit = 8): string[] {
  const term = fold(query);
  if (term.length < 2) return [];
  const open = new Set(openCities.map(socialPlaceKey));
  return entries
    .filter(entry => !open.has(socialPlaceKey(entry.label)) && entry.full.includes(term))
    .sort((a, b) => {
      const rank = (entry: typeof a) => entry.name === term ? 0 : entry.name.startsWith(term) ? 1 : entry.name.includes(term) ? 2 : 3;
      const difference = rank(a) - rank(b);
      if (difference) return difference;
      const ontario = (entry: typeof a) => entry.label.endsWith(', Ontario, Canada') ? 0 : 1;
      return ontario(a) - ontario(b) || a.label.localeCompare(b.label);
    })
    .slice(0, Math.max(0, limit))
    .map(entry => entry.label);
}
