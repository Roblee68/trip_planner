import { getAuth } from 'firebase-admin/auth';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import { initialSocialCities, socialAudienceAllows, socialCityAllowed, socialEntitlementAllows, socialLaunchAllows, socialMessageAllowed, socialPlaceKey, socialRequestPushCopy, socialRetentionCutoff, socialTravelAllows, validCanadianSocialCity, validSocialEventDate, validSocialPlace, type SocialAudience as Audience, type SocialGender as Gender } from './socialRules.js';

const db = () => getFirestore();
const tokenPattern = /^(?:Expo|Exponent)PushToken\[[A-Za-z0-9_-]+\]$/;
type Profile = { name: string; gender: Gender; travelPlaces: string[]; travelKeys?: string[]; adultConfirmed: true; rulesAcceptedAt: string; notifications: boolean; pushToken: string; blocked: string[]; updatedAt: string };
type Message = { uid: string; name: string; text: string; at: string };
type Request = { ownerUid: string; ownerName: string; title: string; eventDate: string; sourceUrl: string; place: string; placeKey: string; audience: Audience; capacity: number; joined: string[]; pending: string[]; status: 'open' | 'closed'; messages: Message[]; messageAuthors: string[]; createdAt: string };
const clean = (value: unknown, max: number) => typeof value === 'string' ? value.trim().replace(/\s+/g, ' ').slice(0, max) : '';
const travelKeys = (person: Profile) => person.travelKeys?.length ? person.travelKeys : (person.travelPlaces || []).map(socialPlaceKey);
function configuredCities(data: unknown): string[] {
  if (data === undefined) return initialSocialCities;
  const cities = data && typeof data === 'object' && 'cities' in data ? (data as { cities: unknown }).cities : undefined;
  if (!Array.isArray(cities) || cities.length < 1 || cities.length > 100
    || cities.some(city => typeof city !== 'string' || !validCanadianSocialCity(city))
    || new Set(cities.map(socialPlaceKey)).size !== cities.length) {
    throw new HttpsError('failed-precondition', 'Social city settings need operator review.');
  }
  return cities as string[];
}

const safeUrl = (value: unknown) => {
  const url = clean(value, 500);
  try { const parsed = new URL(url); return parsed.protocol === 'https:' && !parsed.username && !parsed.password ? url : ''; }
  catch { return ''; }
};
function verified(uid: string) { return getAuth().getUser(uid).then(user => {
  if (!user.email || !user.emailVerified || user.disabled) throw new HttpsError('permission-denied', 'Use a verified account for PB&B Social.');
}); }
async function profile(uid: string): Promise<Profile> {
  const snap = await db().collection('socialProfiles').doc(uid).get();
  if (!snap.exists) throw new HttpsError('failed-precondition', 'Turn on PB&B Social in Settings first.');
  return snap.data() as Profile;
}
function visible(request: Request, uid: string, viewer: Profile, owner?: Profile): boolean {
  return request.ownerUid !== uid && request.status === 'open' && request.eventDate >= new Date().toISOString().slice(0, 10) && socialTravelAllows(travelKeys(viewer), request.placeKey) && socialAudienceAllows(request.audience, viewer.gender) && !viewer.blocked.includes(request.ownerUid) && !owner?.blocked.includes(uid) && request.joined.length < request.capacity;
}
async function push(token: string, title: string, body: string, requestId: string) {
  if (!tokenPattern.test(token)) return;
  try {
    const response = await fetch('https://exp.host/--/api/v2/push/send', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ to: token, title, body, sound: 'default', channelId: 'pbb-social', priority: 'high', ttl: 21600, data: { pbbSocialRequestId: requestId } }) });
    if (!response.ok) console.error('Social push HTTP', response.status);
  } catch (error) { console.error('Social push failed', error); }
}
function publicRequest(id: string, item: Request, uid: string, nameByUid: Map<string, string>) {
  const mine = item.ownerUid === uid;
  const joined = item.joined.includes(uid);
  return { id, ownerName: item.ownerName, title: item.title, eventDate: item.eventDate, sourceUrl: item.sourceUrl, place: item.place, audience: item.audience, capacity: item.capacity, joinedCount: item.joined.length, status: item.status, mine, joined, pending: item.pending.includes(uid), candidates: mine ? item.pending.map(candidateUid => ({ uid: candidateUid, name: nameByUid.get(candidateUid) || 'Member' })) : [], members: mine || joined ? item.joined.map(memberUid => ({ uid: memberUid, name: nameByUid.get(memberUid) || 'Member' })) : [], messages: mine || joined ? item.messages : [] };
}

export const socialAction = onCall({ region: 'northamerica-northeast2', invoker: 'public', timeoutSeconds: 60 }, async call => {
  const uid = call.auth?.uid;
  if (!uid) throw new HttpsError('unauthenticated', 'Sign in for PB&B Social.');
  await verified(uid);
  const data = call.data && typeof call.data === 'object' ? call.data as Record<string, unknown> : {};
  const action = clean(data.action, 30);
  const profiles = db().collection('socialProfiles');
  const requests = db().collection('socialRequests');
  const cityConfig = db().collection('socialConfig').doc('cities');
  if (action === 'cities') {
    const snap = await cityConfig.get();
    return { cities: configuredCities(snap.data()), canManageCities: call.auth?.token.pbbSocialAdmin === true };
  }
  if (action === 'addCity') {
    if (call.auth?.token.pbbSocialAdmin !== true) throw new HttpsError('permission-denied', 'Only a PB&B Social operator can add cities.');
    const city = clean(data.city, 120);
    if (!validCanadianSocialCity(city)) throw new HttpsError('invalid-argument', 'Enter a Canadian city as City, Province, Canada.');
    const auditRef = db().collection('socialCityChanges').doc();
    const cities = await db().runTransaction(async tx => {
      const snap = await tx.get(cityConfig);
      const current = configuredCities(snap.data());
      if (socialCityAllowed(current, city)) throw new HttpsError('already-exists', 'This Social city is already open.');
      if (current.length >= 100) throw new HttpsError('resource-exhausted', 'Social has reached its current city limit.');
      const next = [...current, city];
      tx.set(cityConfig, { cities: next, updatedBy: uid, updatedAt: FieldValue.serverTimestamp() });
      tx.create(auditRef, { action: 'add', city, by: uid, at: FieldValue.serverTimestamp() });
      return next;
    });
    return { cities, canManageCities: true };
  }
  if (action === 'profile') {
    if (data.enabled === false) {
      await deleteSocialAccount(uid);
      return { enabled: false };
    }
  }
  const [launch, entitlement] = await Promise.all([db().collection('socialConfig').doc('launch').get(), db().collection('socialEntitlements').doc(uid).get()]);
  const launchAllowed = socialLaunchAllows(launch.get('enabled') === true, launch.get('reviewEnabled') === true, entitlement.get('kind'));
  const accessAllowed = socialEntitlementAllows(launchAllowed, entitlement.get('status'), entitlement.get('validUntil'));
  if (action === 'access') return { allowed: accessAllowed };
  if (!accessAllowed) throw new HttpsError('permission-denied', 'PB&B Social is not open for this membership.');
  if (action === 'profile') {
    const name = clean(data.name, 30);
    const gender = data.gender as Gender;
    const rawTravelPlaces = Array.isArray(data.travelPlaces) ? data.travelPlaces : [];
    if (rawTravelPlaces.length < 1 || rawTravelPlaces.length > 8) throw new HttpsError('invalid-argument', 'Choose one to eight cities for Social.');
    const travelPlaces = rawTravelPlaces.map(value => clean(value, 120));
    const selectedKeys = travelPlaces.map(socialPlaceKey);
    if (data.adultConfirmed !== true || data.rulesAccepted !== true || name.length < 2 || !['woman', 'man', 'another', 'unspecified'].includes(gender) || travelPlaces.some(value => !validSocialPlace(value)) || new Set(selectedKeys).size !== selectedKeys.length) throw new HttpsError('invalid-argument', 'Confirm your age and choose up to eight cities, each with a province or country.');
    const openCities = configuredCities((await cityConfig.get()).data());
    if (travelPlaces.some(city => !socialCityAllowed(openCities, city))) throw new HttpsError('invalid-argument', 'Choose cities currently open for PB&B Social.');
    const old = await profiles.doc(uid).get();
    const notifications = data.notifications === true;
    if (notifications && !tokenPattern.test(clean(data.pushToken, 150))) throw new HttpsError('failed-precondition', 'Phone notifications are not ready on this device. Turn off alerts or try again later.');
    const pushToken = notifications && tokenPattern.test(clean(data.pushToken, 150)) ? clean(data.pushToken, 150) : '';
    const next: Profile = { name, gender, travelPlaces, travelKeys: selectedKeys, adultConfirmed: true, rulesAcceptedAt: old.exists && typeof old.get('rulesAcceptedAt') === 'string' ? old.get('rulesAcceptedAt') : new Date().toISOString(), notifications, pushToken, blocked: old.exists && Array.isArray(old.get('blocked')) ? old.get('blocked') : [], updatedAt: new Date().toISOString() };
    await profiles.doc(uid).set(next);
    return { enabled: true };
  }
  const me = await profile(uid);
  if (action === 'list') {
    const [areas, own, joined, pending] = await Promise.all([
      Promise.all(travelKeys(me).map(key => requests.where('placeKey', '==', key).where('eventDate', '>=', new Date().toISOString().slice(0, 10)).orderBy('eventDate').limit(100).get())),
      requests.where('ownerUid', '==', uid).limit(50).get(),
      requests.where('joined', 'array-contains', uid).limit(50).get(),
      requests.where('pending', 'array-contains', uid).limit(50).get(),
    ]);
    const all = new Map([...areas.flatMap(area => area.docs), ...own.docs, ...joined.docs, ...pending.docs].map(doc => [doc.id, doc]));
    const ownerIds = [...new Set([...all.values()].map(doc => doc.get('ownerUid') as string).filter(Boolean))];
    const memberIds = [...new Set([...all.values()].flatMap(doc => [...(doc.get('pending') || []), ...(doc.get('joined') || [])] as string[]))];
    const people = await Promise.all([...new Set([...ownerIds, ...memberIds])].map(id => profiles.doc(id).get()));
    const peopleById = new Map(people.filter(snap => snap.exists).map(snap => [snap.id, snap.data() as Profile]));
    const names = new Map([...peopleById].map(([id, person]) => [id, person.name]));
    const result = [...all.values()].filter(doc => { const item = doc.data() as Request; return item.ownerUid === uid || item.joined.includes(uid) || item.pending.includes(uid) || visible(item, uid, me, peopleById.get(item.ownerUid)); }).map(doc => publicRequest(doc.id, doc.data() as Request, uid, names));
    return { profile: { name: me.name, gender: me.gender, travelPlaces: me.travelPlaces, notifications: me.notifications }, requests: result.sort((a, b) => a.eventDate.localeCompare(b.eventDate)).slice(0, 100) };
  }
  if (action === 'create') {
    const title = clean(data.title, 100);
    const eventDate = clean(data.eventDate, 10);
    const sourceUrl = safeUrl(data.sourceUrl);
    const eventPlace = clean(data.eventPlace, 120);
    const audience = data.audience as Audience;
    const capacity = Number(data.capacity);
    const today = new Date().toISOString().slice(0, 10);
    if (title.length < 5 || !validSocialEventDate(eventDate) || !sourceUrl || !validSocialPlace(eventPlace) || !['everyone', 'women', 'men'].includes(audience) || !Number.isInteger(capacity) || capacity < 2 || capacity > 6) throw new HttpsError('invalid-argument', 'Add the event city, public link, future date, audience, and group size of 2–6.');
    const openCities = configuredCities((await cityConfig.get()).data());
    if (!socialCityAllowed(openCities, eventPlace)) throw new HttpsError('invalid-argument', 'PB&B Social is not open in that event city yet.');
    if (!socialTravelAllows(travelKeys(me), socialPlaceKey(eventPlace))) throw new HttpsError('failed-precondition', 'Add this event city to the places you would travel to first.');
    const own = await requests.where('ownerUid', '==', uid).limit(20).get();
    if (own.docs.filter(doc => doc.get('status') === 'open' && doc.get('eventDate') >= today).length >= 3) throw new HttpsError('resource-exhausted', 'Close an open request before making another.');
    const ref = requests.doc();
    const quota = db().collection('socialQuota').doc(uid);
    const item: Request = { ownerUid: uid, ownerName: me.name, title, eventDate, sourceUrl, place: eventPlace, placeKey: socialPlaceKey(eventPlace), audience, capacity, joined: [uid], pending: [], status: 'open', messages: [], messageAuthors: [], createdAt: new Date().toISOString() };
    await db().runTransaction(async tx => {
      const snap = await tx.get(quota);
      const day = new Date().toISOString().slice(0, 10);
      const count = snap.get('day') === day ? Number(snap.get('count') || 0) : 0;
      if (count >= 3) throw new HttpsError('resource-exhausted', 'You can start up to three groups per day.');
      tx.set(quota, { day, count: count + 1 });
      tx.create(ref, item);
    });
    const chosen = await profiles.where('travelKeys', 'array-contains', item.placeKey).limit(200).get();
    const neighbors = new Map(chosen.docs.map(doc => [doc.id, doc]));
    const alert = socialRequestPushCopy();
    await Promise.allSettled([...neighbors.values()].filter(doc => { const person = doc.data() as Profile; return doc.id !== uid && person.notifications && socialTravelAllows(travelKeys(person), item.placeKey) && socialAudienceAllows(audience, person.gender) && !(person.blocked || []).includes(uid) && !me.blocked.includes(doc.id); }).map(doc => push(doc.get('pushToken') || '', alert.title, alert.body, ref.id)));
    return { id: ref.id };
  }
  const id = clean(data.id, 120);
  if (!id || id.includes('/')) throw new HttpsError('invalid-argument', 'Choose a Social request.');
  const ref = requests.doc(id);
  const snap = await ref.get();
  if (!snap.exists) throw new HttpsError('not-found', 'This request is no longer available.');
  const item = snap.data() as Request;
  const owner = item.ownerUid === uid;
  if (action === 'close') {
    if (!owner) throw new HttpsError('permission-denied', 'Only the requester can close this group.');
    await ref.update({ status: 'closed' });
    return { ok: true };
  }
  if (action === 'report' || action === 'block') {
    const subjectUid = clean(data.subjectUid, 128) || item.ownerUid;
    if (subjectUid === uid || ![item.ownerUid, ...item.joined, ...item.pending].includes(subjectUid)) throw new HttpsError('invalid-argument', 'Choose a member of this group.');
    if (!owner && !item.joined.includes(uid) && subjectUid !== item.ownerUid) throw new HttpsError('permission-denied', 'Join the group to report a member.');
    const reason = clean(data.reason, 200);
    if (action === 'report' && reason.length < 5) throw new HttpsError('invalid-argument', 'Tell us what happened.');
    if (action === 'report') await db().collection('socialReports').add({ reporterUid: uid, subjectUid, requestId: id, reason, createdAt: new Date().toISOString(), status: 'open' });
    await profiles.doc(uid).update({ blocked: FieldValue.arrayUnion(subjectUid) });
    const removedUid = owner ? subjectUid : uid;
    await ref.update({ pending: FieldValue.arrayRemove(removedUid), joined: FieldValue.arrayRemove(removedUid) });
    return { ok: true };
  }
  const otherProfile = await profile(item.ownerUid);
  if (me.blocked.includes(item.ownerUid) || otherProfile.blocked.includes(uid)) throw new HttpsError('permission-denied', 'This group is unavailable.');
  if (action === 'join') {
    if (owner || !visible(item, uid, me, otherProfile)) throw new HttpsError('permission-denied', 'This request is unavailable.');
    await db().runTransaction(async tx => {
      const current = await tx.get(ref);
      const request = current.data() as Request;
      if (request.status !== 'open' || request.pending.includes(uid) || request.joined.includes(uid) || request.joined.length >= request.capacity) return;
      tx.update(ref, { pending: FieldValue.arrayUnion(uid) });
    });
    if (otherProfile.notifications) await push(otherProfile.pushToken, 'PB&B Social update', 'Open PB&B to review a group request.', id);
    return { ok: true };
  }
  if (action === 'accept' || action === 'decline') {
    if (!owner) throw new HttpsError('permission-denied', 'Only the requester can choose members.');
    const memberUid = clean(data.memberUid, 128);
    if (!memberUid || memberUid === uid) throw new HttpsError('invalid-argument', 'Choose a member.');
    await db().runTransaction(async tx => {
      const current = await tx.get(ref);
      const member = await tx.get(profiles.doc(memberUid));
      const request = current.data() as Request;
      const candidate = member.data() as Profile | undefined;
      if (action === 'accept' && (!candidate || !socialTravelAllows(travelKeys(candidate), request.placeKey) || !socialAudienceAllows(request.audience, candidate.gender) || me.blocked.includes(memberUid) || candidate.blocked.includes(uid))) throw new HttpsError('failed-precondition', 'This person is no longer eligible for this group.');
      if (!request.pending.includes(memberUid)) throw new HttpsError('failed-precondition', 'This person is no longer waiting.');
      if (action === 'accept' && (request.status !== 'open' || request.joined.length >= request.capacity)) throw new HttpsError('failed-precondition', 'This group is full.');
      tx.update(ref, { pending: FieldValue.arrayRemove(memberUid), ...(action === 'accept' ? { joined: FieldValue.arrayUnion(memberUid) } : {}) });
    });
    if (action === 'accept') { const person = await profiles.doc(memberUid).get(); if (person.get('notifications')) await push(person.get('pushToken') || '', 'PB&B Social update', 'Open PB&B to see your group update.', id); }
    return { ok: true };
  }
  if (action === 'message') {
    const message = clean(data.text, 500);
    if (!socialMessageAllowed(message)) throw new HttpsError('invalid-argument', 'Write a message without links, email addresses, or phone numbers.');
    await db().runTransaction(async tx => {
      const current = await tx.get(ref);
      const request = current.data() as Request;
      if (!request.joined.includes(uid) || request.status !== 'open') throw new HttpsError('permission-denied', 'Join the open group before messaging.');
      const messages = (request.messages || []).slice(-49);
      const last = [...messages].reverse().find(entry => entry.uid === uid);
      if (last && Date.now() - Date.parse(last.at) < 5000) throw new HttpsError('resource-exhausted', 'Wait a moment before sending another message.');
      tx.update(ref, { messages: [...messages, { uid, name: me.name, text: message, at: new Date().toISOString() }], messageAuthors: FieldValue.arrayUnion(uid) });
    });
    return { ok: true };
  }
  throw new HttpsError('invalid-argument', 'Unknown Social action.');
});

export async function deleteSocialAccount(uid: string, deleteEntitlement = false): Promise<void> {
  const store = db();
  const requests = store.collection('socialRequests');
  const reports = store.collection('socialReports');
  await Promise.all([store.collection('socialProfiles').doc(uid).delete(), store.collection('socialQuota').doc(uid).delete(), ...(deleteEntitlement ? [store.collection('socialEntitlements').doc(uid).delete()] : [])]);
  for (const query of [reports.where('reporterUid', '==', uid), reports.where('subjectUid', '==', uid)]) {
    const found = await query.get();
    for (const doc of found.docs) await doc.ref.delete();
  }
  const mine = await requests.where('ownerUid', '==', uid).get();
  for (const doc of mine.docs) await doc.ref.delete();
  const others = new Map<string, FirebaseFirestore.QueryDocumentSnapshot>();
  for (const field of ['joined', 'pending', 'messageAuthors']) {
    const found = await requests.where(field, 'array-contains', uid).get();
    for (const doc of found.docs) others.set(doc.id, doc);
  }
  for (const doc of others.values()) {
    const item = doc.data() as Request;
    await doc.ref.update({ joined: FieldValue.arrayRemove(uid), pending: FieldValue.arrayRemove(uid), messageAuthors: FieldValue.arrayRemove(uid), messages: (item.messages || []).filter(message => message.uid !== uid) });
  }
}

export const purgeOldSocialGroups = onSchedule({ schedule: 'every day 04:00', timeZone: 'America/Toronto', region: 'northamerica-northeast2', timeoutSeconds: 540 }, async () => {
  const cutoff = socialRetentionCutoff();
  for (const [collection, dateField] of [['socialRequests', 'eventDate'], ['socialQuota', 'day']] as const) {
    while (true) {
      const expired = await db().collection(collection).where(dateField, '<', cutoff).limit(400).get();
      if (expired.empty) break;
      const batch = db().batch();
      for (const doc of expired.docs) batch.delete(doc.ref);
      await batch.commit();
    }
  }
});
