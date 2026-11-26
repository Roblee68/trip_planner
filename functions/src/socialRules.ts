export type SocialGender = 'woman' | 'man' | 'another' | 'unspecified';
export type SocialAudience = 'everyone' | 'women' | 'men';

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

export function socialTravelAllows(travelKeys: string[], requestPlaceKey: string): boolean {
  return !!requestPlaceKey && travelKeys.includes(requestPlaceKey);
}

export function socialRequestPushCopy(): { title: string; body: string } {
  return { title: 'PB&B Social update', body: 'A new group request matches one of your selected cities. Open PB&B to see details.' };
}

export function socialEntitlementAllows(launchEnabled: boolean, status: unknown, validUntil: unknown, now = new Date()): boolean {
  return launchEnabled && status === 'active' && typeof validUntil === 'string'
    && Number.isFinite(Date.parse(validUntil)) && Date.parse(validUntil) > now.getTime();
}

export function socialLaunchAllows(launchEnabled: boolean, reviewEnabled: boolean, entitlementKind: unknown): boolean {
  return launchEnabled || reviewEnabled && entitlementKind === 'review';
}

export function socialAudienceAllows(audience: SocialAudience, gender: SocialGender): boolean {
  return audience === 'everyone' || audience === 'women' && gender === 'woman' || audience === 'men' && gender === 'man';
}

export function validSocialEventDate(value: string, now = new Date()): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) return false;
  const today = now.toISOString().slice(0, 10);
  const latest = new Date(now.getTime() + 90 * 86400000).toISOString().slice(0, 10);
  return value >= today && value <= latest;
}

export function socialMessageAllowed(value: string): boolean {
  return value.trim().length > 0 && value.length <= 500 && !/(?:https?:\/\/|[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}|(?:\+?\d[\d .()-]{7,}\d))/.test(value);
}

export function socialRetentionCutoff(now = new Date(), days = 30): string {
  return new Date(now.getTime() - days * 86400000).toISOString().slice(0, 10);
}
