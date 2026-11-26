import { getApp, getApps, initializeApp } from 'firebase/app';
import { getFunctions, httpsCallable } from 'firebase/functions';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import { firebaseConfig, getScoutAuth } from './remoteScout';
import { socialDemoCall } from './socialDemo';

export const socialDemoConfigured = process.env.EXPO_PUBLIC_PBB_SOCIAL_DEMO === '1';
export const socialConfigured = socialDemoConfigured || process.env.EXPO_PUBLIC_PBB_SOCIAL === '1' && Object.values(firebaseConfig).every(Boolean);
export type SocialGender = 'woman' | 'man' | 'another' | 'unspecified';
export type SocialAudience = 'everyone' | 'women' | 'men';
export type SocialProfile = { name: string; gender: SocialGender; travelPlaces: string[]; notifications: boolean };
export type SocialMember = { uid: string; name: string };
export type SocialMessage = { uid: string; name: string; text: string; at: string };
export type SocialRequest = { id: string; ownerName: string; title: string; eventDate: string; sourceUrl: string; place: string; audience: SocialAudience; capacity: number; joinedCount: number; status: 'open' | 'closed'; mine: boolean; joined: boolean; pending: boolean; candidates: SocialMember[]; members: SocialMember[]; messages: SocialMessage[] };
export type SocialList = { profile: SocialProfile; requests: SocialRequest[] };
export type SocialCities = { cities: string[]; canManageCities: boolean };

export async function socialCall<T>(action: string, fields: Record<string, unknown> = {}): Promise<T> {
  if (!socialConfigured) throw new Error('PB&B Social is not connected in this build.');
  if (socialDemoConfigured) return socialDemoCall<T>(action, fields);
  const auth = getScoutAuth();
  if (!auth.currentUser || auth.currentUser.isAnonymous) throw new Error('Create an account or sign in for PB&B Social.');
  await auth.currentUser.getIdToken(true);
  const app = getApps().length ? getApp() : initializeApp(firebaseConfig);
  const call = httpsCallable<Record<string, unknown>, T>(getFunctions(app, 'northamerica-northeast2'), 'socialAction', { timeout: 70_000 });
  return (await call({ action, ...fields })).data;
}

export async function socialPushToken(): Promise<string> {
  const projectId = process.env.EXPO_PUBLIC_EXPO_PROJECT_ID;
  if (!projectId) throw new Error('Push notifications are not configured in this build.');
  await prepareSocialAlerts();
  const permission = await Notifications.requestPermissionsAsync();
  if (!permission.granted && permission.ios?.status !== Notifications.IosAuthorizationStatus.PROVISIONAL) throw new Error('Allow PB&B notifications in your phone settings.');
  return (await Notifications.getExpoPushTokenAsync({ projectId })).data;
}

export async function prepareSocialAlerts(): Promise<void> {
  if (Platform.OS === 'android') await Notifications.setNotificationChannelAsync('pbb-social', { name: 'PB&B Social', importance: Notifications.AndroidImportance.HIGH, sound: 'default' });
}
