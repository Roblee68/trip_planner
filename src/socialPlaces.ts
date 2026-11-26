export function socialPlaceKey(value: string): string {
  return value.normalize('NFKC').trim().toLocaleLowerCase().replace(/\s*,\s*/g, ', ').replace(/\s+/g, ' ');
}

export function validSocialPlace(value: string): boolean {
  const parts = value.split(',').map(part => part.trim());
  return value.length <= 120 && parts.length >= 2 && parts.length <= 3 && parts.every(part => part.length >= 2 && !/[<>\n\r]/.test(part));
}

export const initialSocialCities = [
  'Toronto, Ontario, Canada',
  'Hamilton, Ontario, Canada',
  'Burlington, Ontario, Canada',
  'Oakville, Ontario, Canada',
];

const canadianRegions = new Set([
  'alberta', 'british columbia', 'manitoba', 'new brunswick',
  'newfoundland and labrador', 'northwest territories', 'nova scotia',
  'nunavut', 'ontario', 'prince edward island', 'quebec', 'québec',
  'saskatchewan', 'yukon',
]);

export function validCanadianSocialCity(value: string): boolean {
  const parts = value.split(',').map(part => part.trim());
  return validSocialPlace(value) && parts.length === 3
    && canadianRegions.has(parts[1].toLocaleLowerCase())
    && parts[2].toLocaleLowerCase() === 'canada';
}

export function socialCityAllowed(cities: string[], value: string): boolean {
  const key = socialPlaceKey(value);
  return cities.some(city => socialPlaceKey(city) === key);
}
