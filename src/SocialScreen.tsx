import React, { useCallback, useEffect, useState } from 'react';
import { Alert, Linking, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { onAuthStateChanged, reload, sendEmailVerification, type User } from 'firebase/auth';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import { getScoutAuth } from './remoteScout';
import { prepareSocialAlerts, socialCall, socialDemoConfigured, socialPushToken, type SocialAudience, type SocialGender, type SocialList, type SocialRequest, type SocialCities } from './social';
import { initialSocialCities, socialCityAllowed, socialPlaceKey, validCanadianSocialCity } from './socialPlaces';
import { socialCitySearchMatches, suggestCanadianSocialCities } from './socialCitySuggestions';
import { requestPhoneAlerts } from './phoneAlerts';

type Seed = { title: string; eventDate: string; sourceUrl: string; eventPlace: string } | null;
const audienceOptions: { label: string; value: SocialAudience }[] = [{ label: 'Everyone', value: 'everyone' }, { label: 'Women', value: 'women' }, { label: 'Men', value: 'men' }];
const genderOptions: { label: string; value: SocialGender }[] = [{ label: 'Woman', value: 'woman' }, { label: 'Man', value: 'man' }, { label: 'Another gender', value: 'another' }, { label: 'Prefer not to say', value: 'unspecified' }];
const safeLink = (url: string) => { try { const parsed = new URL(url); return parsed.protocol === 'https:' ? url : null; } catch { return null; } };

export function SocialScreen({ place, seed, onAccount, onSeedUsed }: { place: string; seed: Seed; onAccount: () => void; onSeedUsed: () => void }) {
  const [memberAccess, setMemberAccess] = useState(false);
  const [user, setUser] = useState<User | null>(() => getScoutAuth().currentUser);
  useEffect(() => onAuthStateChanged(getScoutAuth(), setUser), []);
  useEffect(() => {
    if (socialDemoConfigured) void AsyncStorage.getItem('pbb-social-member-preview-v1').then(value => setMemberAccess(value === 'yes'));
  }, []);
  useEffect(() => {
    if (socialDemoConfigured) return;
    if (!user || user.isAnonymous || !user.emailVerified) { setMemberAccess(false); return; }
    let active = true;
    setMemberAccess(false);
    void socialCall<{ allowed: boolean }>('access').then(result => {
      if (active) setMemberAccess(result.allowed);
    }).catch(error => { if (active) { setMemberAccess(false); setNotice(error instanceof Error ? error.message : 'Social access could not be checked.'); } });
    return () => { active = false; };
  }, [user?.uid, user?.emailVerified]);
  const [list, setList] = useState<SocialList | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [name, setName] = useState('');
  const [gender, setGender] = useState<SocialGender>('unspecified');
  const [adult, setAdult] = useState(false);
  const [rulesAccepted, setRulesAccepted] = useState(false);
  const [notify, setNotify] = useState(false);
  const [travelPlaces, setTravelPlaces] = useState<string[]>(initialSocialCities.filter(city => socialPlaceKey(city) === socialPlaceKey(place)));
  const [travelPlaceDraft, setTravelPlaceDraft] = useState('');
  const [cityCatalog, setCityCatalog] = useState<SocialCities | null>(null);
  const [newCity, setNewCity] = useState('');
  const newCitySuggestions = suggestCanadianSocialCities(newCity, cityCatalog?.cities || []);
  const [title, setTitle] = useState('');
  const [eventDate, setEventDate] = useState('');
  const [eventPlace, setEventPlace] = useState('');
  const [sourceUrl, setSourceUrl] = useState('');
  const [audience, setAudience] = useState<SocialAudience>('everyone');
  const [capacity, setCapacity] = useState(4);
  const [draft, setDraft] = useState('');
  const [expanded, setExpanded] = useState<string | null>(null);
  const [reportingId, setReportingId] = useState<string | null>(null);
  const [reportReason, setReportReason] = useState('');
  const [reportSubjectUid, setReportSubjectUid] = useState('');
  const [verificationTick, setVerificationTick] = useState(0);
  const accountReady = socialDemoConfigured || !!user && !user.isAnonymous;
  const verified = socialDemoConfigured || !!user?.emailVerified;
  void verificationTick;

  const refreshCities = useCallback(async () => {
    if (!accountReady || !verified) return;
    try {
      const result = await socialCall<SocialCities>('cities');
      setCityCatalog(result);
      setTravelPlaces(current => current.filter(city => socialCityAllowed(result.cities, city)));
    } catch (error) {
      if (memberAccess) setNotice(error instanceof Error ? error.message : 'Social cities could not load.');
    }
  }, [accountReady, verified, memberAccess]);
  useEffect(() => { void refreshCities(); }, [refreshCities]);

  const refresh = useCallback(async () => {
    if ((!memberAccess && (!cityCatalog?.canManageCities || socialDemoConfigured)) || !accountReady || !verified) return;
    setLoading(true);
    try {
      const result = await socialCall<SocialList>('list');
      setList(result); setName(result.profile.name); setGender(result.profile.gender); setNotify(result.profile.notifications); setTravelPlaces(result.profile.travelPlaces || []);
    } catch (error) {
      if ((error as { code?: string }).code !== 'functions/failed-precondition') setNotice(error instanceof Error ? error.message : 'Social could not load.');
    } finally { setLoading(false); }
  }, [memberAccess, accountReady, verified, cityCatalog?.canManageCities]);
  useEffect(() => { void refresh(); }, [refresh]);
  useEffect(() => { if (seed) { setTitle(seed.title); setEventDate(seed.eventDate); setSourceUrl(seed.sourceUrl); setEventPlace(seed.eventPlace); onSeedUsed(); } }, [seed, onSeedUsed]);
  const toggleTravelPlace = (city: string) => {
    const selected = travelPlaces.some(value => socialPlaceKey(value) === socialPlaceKey(city));
    if (!selected && travelPlaces.length >= 8) { setNotice('Choose up to eight cities.'); return; }
    setTravelPlaces(current => selected ? current.filter(value => socialPlaceKey(value) !== socialPlaceKey(city)) : [...current, city]);
    setNotice('');
  };
  const addCity = async () => {
    const city = newCity.trim();
    if (!validCanadianSocialCity(city)) { setNotice('Enter a Canadian city as City, Province, Canada.'); return; }
    setBusy(true); setNotice('');
    try {
      const result = await socialCall<SocialCities>('addCity', { city });
      setCityCatalog(result); setNewCity(''); setNotice(`${city} is now open for Social.`);
    } catch (error) { setNotice(error instanceof Error ? error.message : 'Could not add this city.'); }
    finally { setBusy(false); }
  };
  const run = async (action: string, fields: Record<string, unknown> = {}, success = '') => {
    setBusy(true); setNotice('');
    try { await socialCall(action, fields); if (success) setNotice(success); await refresh(); return true; }
    catch (error) { setNotice(error instanceof Error ? error.message : 'Please try again.'); return false; }
    finally { setBusy(false); }
  };
  const saveProfile = async () => {
    if (!list && (!adult || !rulesAccepted)) { setNotice('Confirm your age and accept the Social community rules.'); return; }
    if (!travelPlaces.length || !cityCatalog || travelPlaces.some(city => !socialCityAllowed(cityCatalog.cities, city))) { setNotice('Choose at least one open city where you would go to an event.'); return; }
    setBusy(true); setNotice('');
    try {
      const token = notify && !socialDemoConfigured ? await socialPushToken() : '';
      await socialCall('profile', { enabled: true, name, gender, travelPlaces, adultConfirmed: true, rulesAccepted: rulesAccepted || !!list, notifications: notify, pushToken: token });
      setNotice('Social settings saved.'); await refresh();
    } catch (error) { setNotice(error instanceof Error ? error.message : 'Could not save Social settings.'); }
    finally { setBusy(false); }
  };
  const create = async () => {
    if (!cityCatalog || !socialCityAllowed(cityCatalog.cities, eventPlace)) { setNotice('Choose a city currently open for PB&B Social.'); return; }
    if (!socialCityAllowed(travelPlaces, eventPlace)) { setNotice('Add this event city to your travel cities in Social settings first.'); return; }
    if (await run('create', { title, eventDate, eventPlace, sourceUrl, audience, capacity }, `Your request is open to members who chose ${eventPlace}.`)) {
      setTitle(''); setEventDate(''); setEventPlace(''); setSourceUrl('');
    }
  };
  const previewAlert = async () => {
    try {
      await prepareSocialAlerts();
      if (!await requestPhoneAlerts()) { setNotice('Allow PB&B notifications in your phone settings to hear this preview.'); return; }
      await Notifications.scheduleNotificationAsync({
        content: { title: 'PB&B Social preview', body: 'A new group request matches one of your selected cities. Open PB&B to see details. This is a preview.', sound: 'default', data: { pbbSocialPreview: true } },
        trigger: Platform.OS === 'android' ? { type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL, seconds: 5, channelId: 'pbb-social' } : { type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL, seconds: 5 },
      });
      setNotice('A sample Social alert will arrive in about five seconds.');
    } catch (error) { setNotice(error instanceof Error ? error.message : 'Could not show a sample alert.'); }
  };
  const report = (request: SocialRequest, subjectUid = '') => { setReportingId(request.id); setReportSubjectUid(subjectUid); setReportReason(''); };

  if (!accountReady) return <View><Text style={styles.title}>PB&B Social</Text><Text style={styles.body}>Find people to join you at a real event. Social is for adults with an account.</Text><Button label="Create an account or sign in" onPress={onAccount} /></View>;
  if (!verified) return <View><Text style={styles.title}>Verify your email</Text><Text style={styles.body}>PB&B Social requires a verified email. Your email is not shown to other members.</Text><Button label="Send verification email" onPress={() => { if (user) void sendEmailVerification(user).then(() => setNotice('Check your inbox, then return here.')).catch(error => setNotice(error.message)); }} /><Button label="I verified my email" onPress={() => { if (user) void reload(user).then(() => { setNotice(user.emailVerified ? 'Email verified.' : 'Verification is still pending.'); setVerificationTick(value => value + 1); if (user.emailVerified) void refresh(); }); }} />{notice ? <Text style={styles.notice}>{notice}</Text> : null}</View>;
  if (!memberAccess && (!cityCatalog?.canManageCities || socialDemoConfigured)) return <View><Text style={styles.title}>Go together with PB&B Social</Text><Text style={styles.body}>See an event you would enjoy but do not want to go alone? Social helps adults find a small group nearby. Start a request from an outing in PB&B or bring your own public event link, choose who can join, and coordinate in the app without sharing phone numbers.</Text><Text style={styles.body}>Starting in Toronto, Hamilton, Burlington, and Oakville. You can live elsewhere and choose any open city you would travel to.</Text><Text style={styles.body}>A Social subscription will be required to create or join groups. The rest of PB&B remains available without a subscription.</Text>{title && <Text style={styles.notice}>Interested in {title}? Your outing is ready to use when Social is available.</Text>}<Button label={socialDemoConfigured ? 'Preview subscription (no charge)' : 'Subscribe to PB&B Social'} onPress={() => { void AsyncStorage.setItem('pbb-social-member-preview-v1', 'yes').then(() => setMemberAccess(true)); }} disabled={!socialDemoConfigured} /><Text style={styles.body}>{socialDemoConfigured ? 'This preview is local to this phone. No payment or subscription is created.' : 'Subscriptions are coming soon. Pricing and purchase are not available yet.'}</Text></View>;
  return <View>{socialDemoConfigured && <Text style={styles.notice}>ON DEVICE DEMO · Requests and messages stay on this phone. Any test alert is a sample.</Text>}<Text style={styles.title}>PB&B Social</Text><Text style={styles.body}>Make a small group around an event you want to attend. PB&B does not organize or book the event.</Text>
    {cityCatalog?.canManageCities && <View style={styles.panel}>
      <Text style={styles.heading}>Social launch cities · operator</Text>
      <Text style={styles.body}>Open cities: {cityCatalog.cities.join(' · ')}. Members choose new cities themselves before receiving alerts.</Text>
      <Text style={styles.label}>Add a Canadian city</Text>
      <Text style={styles.body}>Start typing its name, then tap a suggestion to select the city and province.</Text>
      <TextInput style={styles.input} placeholderTextColor="#6B8588" value={newCity} onChangeText={setNewCity} maxLength={120} placeholder="Search city, e.g. Ottawa" autoCapitalize="words" />
      {newCitySuggestions.map(city => <Pressable key={socialPlaceKey(city)} onPress={() => setNewCity(city)} style={styles.chip} accessibilityRole="button" accessibilityLabel={`Select ${city}`}><Text style={styles.chipText}>{city}</Text></Pressable>)}
      {newCity.trim().length >= 2 && !newCitySuggestions.length && !validCanadianSocialCity(newCity.trim()) && <Text style={styles.body}>No matching municipality. You can enter its full City, Province, Canada name.</Text>}
      {validCanadianSocialCity(newCity.trim()) && <Text style={styles.notice}>Selected: {newCity.trim()}</Text>}
      <Button label={socialDemoConfigured ? 'Add city to this phone preview' : 'Open city for Social'} onPress={() => { void addCity(); }} disabled={busy || !validCanadianSocialCity(newCity.trim())} />
      <Pressable onPress={() => { void Linking.openURL('https://www.statcan.gc.ca/en/subjects/standard/sgc/2021/index'); }}><Text style={styles.link}>City suggestions: Statistics Canada, SGC 2021 ↗</Text></Pressable>
    </View>}
    {notice ? <Text style={styles.notice} accessibilityRole="alert">{notice}</Text> : null}
    {loading && <Text style={styles.body}>Loading local groups…</Text>}
    {!list ? <View style={styles.panel}>
      <Text style={styles.heading}>Join Social</Text><Text style={styles.body}>Adults only. Choose a first name or nickname. Your gender is self-reported and used only to match audience choices.</Text>
      <TextInput style={styles.input} placeholderTextColor="#6B8588" value={name} onChangeText={setName} maxLength={30} placeholder="First name or nickname" autoComplete="nickname" />
      <Text style={styles.label}>I identify as</Text><View style={styles.row}>{genderOptions.map(option => <Chip key={option.value} label={option.label} active={gender === option.value} onPress={() => setGender(option.value)} />)}</View>
      <Chip label="I confirm I am 18 or older" active={adult} onPress={() => setAdult(!adult)} />
      <Text style={styles.body}>Community rules: Be respectful. No harassment, sexual pressure, scams, threats, or sharing contact details. Meet at public venues and verify event details with the organizer. Reports may be reviewed and unsafe accounts may be removed.</Text>
      <Chip label="I agree to the Social community rules" active={rulesAccepted} onPress={() => setRulesAccepted(!rulesAccepted)} />
      <TravelCityEditor cities={travelPlaces} available={cityCatalog?.cities || []} canManageCities={cityCatalog?.canManageCities || false} draft={travelPlaceDraft} onDraft={setTravelPlaceDraft} onToggle={toggleTravelPlace} />
      <Chip label="Notify me about new requests in these cities" active={notify} onPress={() => setNotify(!notify)} />
      <Button label="Turn on PB&B Social" onPress={() => { void saveProfile(); }} disabled={busy} />
    </View> : <>
      <View style={styles.panel}>
        <Text style={styles.heading}>Your Social settings</Text>
        <Text style={styles.body}>{list.profile.name} · Your PB&B place stays in app settings and is not stored in Social.</Text>
        <Text style={styles.label}>I identify as</Text>
        <View style={styles.row}>{genderOptions.map(option => <Chip key={option.value} label={option.label} active={gender === option.value} onPress={() => setGender(option.value)} />)}</View>
        <TravelCityEditor cities={travelPlaces} available={cityCatalog?.cities || []} canManageCities={cityCatalog?.canManageCities || false} draft={travelPlaceDraft} onDraft={setTravelPlaceDraft} onToggle={toggleTravelPlace} />
        <Chip label="Notify me about new requests in these cities" active={notify} onPress={() => setNotify(!notify)} />
        <Text style={styles.body}>When enabled, a matching new group request can send a phone notification. You can turn this off at any time.</Text>
        <Button label="Save Social settings" onPress={() => { void saveProfile(); }} disabled={busy} />
        {socialDemoConfigured && <Button label="Preview a matching alert" onPress={() => { void previewAlert(); }} disabled={!notify || !list.profile.notifications} />}
        <Pressable onPress={() => Alert.alert('Turn off Social?', 'Your Social requests, group messages, and membership will be removed. Other members may lose access to a group you started.', [{ text: 'Cancel', style: 'cancel' }, { text: 'Turn off', style: 'destructive', onPress: () => { setList(null); void run('profile', { enabled: false }, 'PB&B Social is off.'); } }])}><Text style={styles.link}>Turn off PB&B Social</Text></Pressable>
      </View>
      <View style={styles.panel}>
        <Text style={styles.heading}>Looking for company?</Text>
        <Text style={styles.body}>Choose an outing anywhere in PB&B, or add a public event link. Confirm the event city, date and link before inviting people. The event does not become a PB&B listing.</Text>
        <TextInput style={styles.input} placeholderTextColor="#6B8588" value={title} onChangeText={setTitle} maxLength={100} placeholder="Event name" />
        <TextInput style={styles.input} placeholderTextColor="#6B8588" value={eventDate} onChangeText={setEventDate} placeholder="Date: YYYY-MM-DD" autoCapitalize="none" />
        <Text style={styles.label}>Where is the event?</Text>
        <TextInput style={styles.input} placeholderTextColor="#6B8588" value={eventPlace} onChangeText={setEventPlace} maxLength={120} placeholder="Find an open city" autoCapitalize="words" /><View style={styles.row}>{(cityCatalog?.cities || []).filter(city => !eventPlace.trim() || socialCitySearchMatches(city, eventPlace.trim()) || socialCitySearchMatches(city.split(',')[0], eventPlace.split(',')[0].trim())).slice(0, 8).map(city => <Chip key={socialPlaceKey(city)} label={city} active={socialPlaceKey(eventPlace) === socialPlaceKey(city)} onPress={() => setEventPlace(city)} />)}</View>
        <Text style={styles.body}>Choose a city you selected above. The request is shown only to members who selected that city in their Social settings.</Text>
        <TextInput style={styles.input} placeholderTextColor="#6B8588" value={sourceUrl} onChangeText={setSourceUrl} placeholder="Public event link (https://…)" autoCapitalize="none" keyboardType="url" />
        <Text style={styles.label}>Who can join?</Text>
        <View style={styles.row}>{audienceOptions.map(option => <Chip key={option.value} label={option.label} active={audience === option.value} onPress={() => setAudience(option.value)} />)}</View>
        <Text style={styles.body}>Gender is self-reported. PB&B does not verify identity.</Text>
        <Text style={styles.label}>Group size, including you</Text>
        <View style={styles.row}>{[2, 3, 4, 5, 6].map(size => <Chip key={size} label={String(size)} active={capacity === size} onPress={() => setCapacity(size)} />)}</View>
        <Button label="Look for people to go with" onPress={() => { void create(); }} disabled={busy || title.trim().length < 5 || !eventDate || !cityCatalog || !socialCityAllowed(cityCatalog.cities, eventPlace) || !socialCityAllowed(travelPlaces, eventPlace) || !safeLink(sourceUrl)} />
      </View>
      <Text style={styles.heading}>Groups in your selected cities</Text>
      {!list.requests.length && <Text style={styles.body}>No local group requests yet. Start one for an event you found.</Text>}
      {list.requests.map(request => <View key={request.id} style={styles.panel}><Text style={styles.kicker}>{request.mine ? 'YOUR GROUP' : request.joined ? 'YOU JOINED' : request.pending ? 'AWAITING REPLY' : request.status === 'closed' ? 'CLOSED' : 'LOOKING FOR PEOPLE'}</Text><Text style={styles.heading}>{request.title}</Text><Text style={styles.body}>{request.eventDate} · {request.place} · {request.joinedCount}/{request.capacity} people</Text><Text style={styles.body}>Started by {request.ownerName} · {request.audience === 'everyone' ? 'Open to everyone' : request.audience === 'women' ? 'Looking for women' : 'Looking for men'}</Text>{!socialDemoConfigured || request.id !== 'sample-ballroom' ? <Pressable onPress={() => { const url = safeLink(request.sourceUrl); if (url) void Linking.openURL(url); }}><Text style={styles.link}>Check organizer details ↗</Text></Pressable> : <Text style={styles.body}>Illustrative group, not a real listing.</Text>}{request.status === 'open' && !request.mine && !request.joined && !request.pending && <Button label="Ask to join" onPress={() => { void run('join', { id: request.id }, 'Request sent. The group starter can accept it.'); }} disabled={busy} />}{request.mine && request.candidates.map(person => <View key={person.uid} style={styles.row}><Text style={styles.body}>{person.name} wants to join</Text><Button label="Accept" onPress={() => { void run('accept', { id: request.id, memberUid: person.uid }); }} disabled={busy} /><Button label="Decline" onPress={() => { void run('decline', { id: request.id, memberUid: person.uid }); }} disabled={busy} /></View>)}{request.mine && request.status === 'open' && <Pressable onPress={() => { void run('close', { id: request.id }, 'Group request closed.'); }}><Text style={styles.link}>Close request</Text></Pressable>}{reportingId === request.id && <View><TextInput style={styles.input} placeholderTextColor="#6B8588" value={reportReason} onChangeText={setReportReason} maxLength={200} placeholder="What happened?" multiline /><Button label="Send report and block" onPress={() => { if (reportReason.trim().length >= 5) { void run('report', { id: request.id, subjectUid: reportSubjectUid, reason: reportReason.trim() }, 'Report sent. This person is blocked.'); setReportingId(null); } }} disabled={reportReason.trim().length < 5 || busy} /></View>}{!request.mine && <View style={styles.row}><Pressable onPress={() => report(request)}><Text style={styles.link}>Report</Text></Pressable><Pressable onPress={() => Alert.alert('Block this person?', 'You will no longer see each other in Social.', [{ text: 'Cancel', style: 'cancel' }, { text: 'Block', style: 'destructive', onPress: () => { void run('block', { id: request.id }, 'Person blocked.'); } }])}><Text style={styles.link}>Block</Text></Pressable></View>}{request.joined && <><Pressable onPress={() => setExpanded(expanded === request.id ? null : request.id)}><Text style={styles.link}>{expanded === request.id ? 'Hide' : 'Open'} group conversation</Text></Pressable>{expanded === request.id && <View><Text style={styles.body}>Members: {request.members.map(person => person.name).join(', ')}</Text>{request.members.filter(person => person.uid !== (socialDemoConfigured ? 'demo-you' : user?.uid)).map(person => <View key={person.uid} style={styles.row}><Text style={styles.body}>{person.name}</Text><Pressable onPress={() => report(request, person.uid)}><Text style={styles.link}>Report</Text></Pressable><Pressable onPress={() => Alert.alert('Block this member?', 'You will not share this group after blocking.', [{ text: 'Cancel', style: 'cancel' }, { text: 'Block', style: 'destructive', onPress: () => { void run('block', { id: request.id, subjectUid: person.uid }, 'Member blocked.'); } }])}><Text style={styles.link}>Block</Text></Pressable></View>)}{request.messages.map((message, index) => <Text key={`${message.at}-${index}`} style={styles.message}><Text style={styles.label}>{message.name}: </Text>{message.text}</Text>)}{request.status === 'open' && <><TextInput style={styles.input} placeholderTextColor="#6B8588" value={draft} onChangeText={setDraft} maxLength={500} placeholder="Message your group" multiline /><Button label="Send" onPress={() => { const text = draft.trim(); if (text) { setDraft(''); void run('message', { id: request.id, text }); } }} disabled={busy || !draft.trim()} /></>}</View>}</>}</View>)}
      <Button label="Refresh groups" onPress={() => { void refresh(); }} disabled={loading} />
      <Text style={styles.body}>Meet at public places. Check the organizer's date, price, and availability. PB&B does not verify members' identities. Report or block anyone who makes you uncomfortable. Contact hello@myomesh.ca for support.</Text>
    </>}
  </View>;
}
function TravelCityEditor({ cities, available, canManageCities, draft, onDraft, onToggle }: { cities: string[]; available: string[]; canManageCities: boolean; draft: string; onDraft: (value: string) => void; onToggle: (city: string) => void }) {
  const suggestions = available.filter(city => !cities.some(selected => socialPlaceKey(selected) === socialPlaceKey(city)) && (!draft.trim() || socialCitySearchMatches(city, draft.trim()))).slice(0, 8);
  return <View>
    <Text style={styles.label}>Cities I would go to</Text>
    <Text style={styles.body}>Choose up to eight open cities. Your home can be elsewhere. New requests and alerts come only from the cities you select.</Text>
    <View style={styles.row}>{cities.map(city => <Pressable key={socialPlaceKey(city)} onPress={() => onToggle(city)} style={[styles.chip, styles.chipActive]} accessibilityRole="button" accessibilityLabel={`Remove ${city}`}><Text style={styles.chipText}>{city} ×</Text></Pressable>)}</View>
    <TextInput style={styles.input} placeholderTextColor="#6B8588" value={draft} onChangeText={onDraft} maxLength={120} placeholder="Find an open city" autoCapitalize="words" />
    <View style={styles.row}>{suggestions.map(city => <Chip key={socialPlaceKey(city)} label={city} active={false} onPress={() => { onToggle(city); onDraft(''); }} />)}</View>
    {draft.trim().length >= 2 && !suggestions.length && available.length > 0 && <Text style={styles.body}>{cities.some(city => socialCitySearchMatches(city, draft)) ? 'That city is already selected.' : canManageCities ? 'This city is not open yet. Use Add a Canadian city in the operator section above, then select it here.' : 'PB&B Social is not open in that city yet.'}</Text>}
    {!available.length && <Text style={styles.body}>Loading open cities…</Text>}
  </View>;
}
function Button({ label, onPress, disabled }: { label: string; onPress: () => void; disabled?: boolean }) { return <Pressable style={[styles.button, disabled && styles.disabled]} onPress={onPress} disabled={disabled} accessibilityRole="button"><Text style={styles.buttonText}>{label}</Text></Pressable>; }
function Chip({ label, active, onPress }: { label: string; active: boolean; onPress: () => void }) { return <Pressable style={[styles.chip, active && styles.chipActive]} onPress={onPress} accessibilityRole="button" accessibilityState={{ selected: active }}><Text style={styles.chipText}>{label}</Text></Pressable>; }
const styles = StyleSheet.create({ title: { color: '#103D46', fontSize: 32, fontWeight: '900', marginBottom: 10 }, heading: { color: '#103D46', fontSize: 20, fontWeight: '800', marginBottom: 10 }, kicker: { color: '#0A837F', fontSize: 10, fontWeight: '900', letterSpacing: 1.2, marginBottom: 7 }, body: { color: '#45656B', fontSize: 13, lineHeight: 19, marginBottom: 10 }, label: { color: '#103D46', fontSize: 13, fontWeight: '800', marginBottom: 8 }, notice: { color: '#103D46', backgroundColor: '#E6F7F3', padding: 12, marginBottom: 16 }, panel: { backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#C9E7E0', padding: 18, marginBottom: 16 }, input: { backgroundColor: '#F5F8F7', borderWidth: 1, borderColor: '#C9DCDA', padding: 12, color: '#103D46', marginBottom: 12 }, button: { backgroundColor: '#B9ED5C', borderWidth: 1, borderColor: '#103D46', padding: 12, alignItems: 'center', marginVertical: 5 }, buttonText: { color: '#103D46', fontSize: 13, fontWeight: '800' }, disabled: { opacity: 0.5 }, chip: { borderWidth: 1, borderColor: '#C9DCDA', paddingHorizontal: 12, paddingVertical: 8, marginRight: 6, marginBottom: 8 }, chipActive: { backgroundColor: '#B9ED5C', borderColor: '#103D46' }, chipText: { color: '#103D46', fontSize: 12, fontWeight: '700' }, row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6, marginBottom: 10 }, link: { color: '#087D79', fontSize: 12, fontWeight: '800', marginVertical: 8 }, message: { color: '#103D46', backgroundColor: '#E6F7F3', padding: 10, marginBottom: 6 } });
