import AsyncStorage from '@react-native-async-storage/async-storage';
import type { SocialList, SocialProfile, SocialRequest } from './social';
import { initialSocialCities, socialCityAllowed, socialPlaceKey, validCanadianSocialCity } from './socialPlaces';

const key = 'pbb-social-device-demo-v1';
const previewKey = 'pbb-social-member-preview-v1';
const retentionDays = 30;
export async function clearSocialDemoData(): Promise<void> { await AsyncStorage.multiRemove([key, previewKey]); }
type DemoState = { profile: SocialProfile | null; requests: SocialRequest[]; cities?: string[] };
const daysFromNow = (days: number) => new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);
const sample = (place = 'Your area'): SocialRequest => ({ id: 'sample-ballroom', ownerName: 'Casey', title: 'Sample ballroom dance class', eventDate: daysFromNow(5), sourceUrl: 'https://example.com', place, audience: 'everyone', capacity: 4, joinedCount: 1, status: 'open', mine: false, joined: false, pending: false, candidates: [], members: [{ uid: 'demo-casey', name: 'Casey' }], messages: [] });
async function load(): Promise<DemoState> {
  const raw = await AsyncStorage.getItem(key);
  if (!raw) return { profile: null, requests: [sample()] };
  try {
    const state = JSON.parse(raw) as DemoState;
    let migrated = false;
    if (state.profile && 'place' in state.profile) { const { place: _oldHomePlace, ...withoutHomePlace } = state.profile as SocialProfile & { place?: string }; state.profile = withoutHomePlace; migrated = true; }
    const requests = Array.isArray(state.requests) ? state.requests : [sample()];
    const cutoff = daysFromNow(-retentionDays);
    const kept = requests.filter(request => request.id === 'sample-ballroom' || request.eventDate >= cutoff);
    const example = kept.find(request => request.id === 'sample-ballroom');
    if (example && state.profile && example.place === 'Your area') example.place = state.profile.travelPlaces[0] || initialSocialCities[0];
    if (migrated || kept.length !== requests.length) await AsyncStorage.setItem(key, JSON.stringify({ ...state, requests: kept }));
    return { ...state, requests: kept };
  }
  catch { return { profile: null, requests: [sample()] }; }
}
const save = (state: DemoState) => AsyncStorage.setItem(key, JSON.stringify(state));

export async function socialDemoCall<T>(action: string, fields: Record<string, unknown>): Promise<T> {
  const state = await load();
  const cities = state.cities?.length ? state.cities : initialSocialCities;
  if (action === 'cities') return { cities, canManageCities: true } as T;
  if (action === 'addCity') {
    const city = String(fields.city || '').trim();
    if (!validCanadianSocialCity(city)) throw new Error('Enter a Canadian city as City, Province, Canada.');
    if (socialCityAllowed(cities, city)) throw new Error('This Social city is already open.');
    state.cities = [...cities, city];
    await save(state);
    return { cities: state.cities, canManageCities: true } as T;
  }
  if (action === 'profile') {
    if (fields.enabled === false) { state.profile = null; state.requests = [sample()]; }
    else {
      const travelPlaces = Array.isArray(fields.travelPlaces) ? fields.travelPlaces.map(value => String(value).trim()) : [];
      if (!travelPlaces.length || travelPlaces.length > 8 || travelPlaces.some(value => !socialCityAllowed(cities, value)) || new Set(travelPlaces.map(socialPlaceKey)).size !== travelPlaces.length) throw new Error('Choose one to eight open Social cities.');
      state.profile = { name: String(fields.name || 'You').slice(0, 30), gender: fields.gender as SocialProfile['gender'], travelPlaces, notifications: fields.notifications === true };
      const example = state.requests.find(request => request.id === 'sample-ballroom');
      if (example) example.place = travelPlaces[0];
    }
    await save(state); return { enabled: !!state.profile } as T;
  }
  if (!state.profile) throw Object.assign(new Error('Turn on PB&B Social in this demo first.'), { code: 'functions/failed-precondition' });
  if (action === 'list') return { profile: state.profile, requests: state.requests.filter(request => request.mine || request.joined || request.pending || state.profile!.travelPlaces.some(place => socialPlaceKey(place) === socialPlaceKey(request.place)) && (request.audience === 'everyone' || request.audience === 'women' && state.profile!.gender === 'woman' || request.audience === 'men' && state.profile!.gender === 'man')) } as T;
  if (action === 'create') {
    const eventPlace = String(fields.eventPlace || '').trim();
    if (!socialCityAllowed(cities, eventPlace)) throw new Error('Choose a city currently open for PB&B Social.');
    if (!state.profile.travelPlaces.some(place => socialPlaceKey(place) === socialPlaceKey(eventPlace))) throw new Error('Add this event city to the places you would travel to first.');
    const id = `demo-${Date.now()}`;
    state.requests.unshift({ id, ownerName: state.profile.name, title: String(fields.title), eventDate: String(fields.eventDate), sourceUrl: String(fields.sourceUrl), place: eventPlace, audience: fields.audience as SocialRequest['audience'], capacity: Number(fields.capacity), joinedCount: 1, status: 'open', mine: true, joined: true, pending: false, candidates: [{ uid: 'demo-avery', name: 'Avery' }], members: [{ uid: 'demo-you', name: state.profile.name }], messages: [] });
    await save(state); return { id } as T;
  }
  const request = state.requests.find(item => item.id === fields.id);
  if (!request) throw new Error('This demo request is no longer available.');
  if (action === 'join') {
    if (!state.profile.travelPlaces.some(place => socialPlaceKey(place) === socialPlaceKey(request.place))) throw new Error('This event is outside your selected travel cities.');
    if (request.audience === 'women' && state.profile.gender !== 'woman' || request.audience === 'men' && state.profile.gender !== 'man') throw new Error('This group is not open to your selected audience.');
    request.pending = true;
  }
  else if (action === 'accept') { request.candidates = request.candidates.filter(person => person.uid !== fields.memberUid); request.members.push({ uid: String(fields.memberUid), name: 'Avery' }); request.joinedCount += 1; }
  else if (action === 'decline') request.candidates = request.candidates.filter(person => person.uid !== fields.memberUid);
  else if (action === 'close') request.status = 'closed';
  else if (action === 'message') request.messages.push({ uid: 'demo-you', name: state.profile.name, text: String(fields.text), at: new Date().toISOString() });
  else if (action === 'block' || action === 'report') state.requests = state.requests.filter(item => item.id !== request.id);
  await save(state); return { ok: true } as T;
}
