import * as Notifications from 'expo-notifications';
import { Linking } from 'react-native';
import type { ReminderPlan } from './reminders.ts';
import type { ImportedFind } from './importedFinds.ts';

Notifications.setNotificationHandler({
  handleNotification: async notification => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: typeof notification.request.content.data?.pbbSocialRequestId === 'string' || notification.request.content.data?.pbbSocialPreview === true, shouldSetBadge: false }),
});

export async function phoneAlertsAllowed(): Promise<boolean> {
  const status = await Notifications.getPermissionsAsync();
  return status.granted || status.ios?.status === Notifications.IosAuthorizationStatus.PROVISIONAL;
}

export async function requestPhoneAlerts(): Promise<boolean> {
  if (await phoneAlertsAllowed()) return true;
  const status = await Notifications.requestPermissionsAsync();
  return status.granted || status.ios?.status === Notifications.IosAuthorizationStatus.PROVISIONAL;
}

let syncQueue = Promise.resolve();
export function syncPhoneReminders(plans: ReminderPlan[]): Promise<void> {
  const work = async () => {
    const existing = await Notifications.getAllScheduledNotificationsAsync();
    const own = existing.filter(request => typeof request.content.data?.pbbReminderKey === 'string');
    const desired = new Map(plans.map(plan => [plan.key, plan]));
    for (const request of own) {
      if (!desired.has(String(request.content.data?.pbbReminderKey))) await Notifications.cancelScheduledNotificationAsync(request.identifier);
    }
    const current = new Set(own.map(request => String(request.content.data?.pbbReminderKey)));
    for (const plan of plans) {
      if (current.has(plan.key)) continue;
      await Notifications.scheduleNotificationAsync({
        content: { title: plan.title, body: plan.body, data: { pbbReminderKey: plan.key, itemId: plan.itemId, sourceUrl: plan.sourceUrl } },
        trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: new Date(plan.at) },
      });
    }
  };
  syncQueue = syncQueue.then(work, work);
  return syncQueue;
}

export function syncImportedReminders(finds: ImportedFind[]): Promise<void> {
  const work = async () => {
    const existing = await Notifications.getAllScheduledNotificationsAsync();
    const own = existing.filter(request => typeof request.content.data?.pbbImportedId === 'string');
    const desired = new Map(finds.filter(find => find.reminderAt && Date.parse(find.reminderAt) > Date.now()).map(find => [find.id, find]));
    for (const request of own) {
      const id = String(request.content.data?.pbbImportedId);
      if (!desired.has(id) || request.content.data?.reminderAt !== desired.get(id)?.reminderAt) await Notifications.cancelScheduledNotificationAsync(request.identifier);
    }
    const current = new Set(own.filter(request => request.content.data?.reminderAt === desired.get(String(request.content.data?.pbbImportedId))?.reminderAt).map(request => String(request.content.data?.pbbImportedId)));
    for (const find of desired.values()) {
      if (current.has(find.id)) continue;
      await Notifications.scheduleNotificationAsync({
        content: { title: `A find you saved: ${find.title}`, body: 'Check the organizer source, date and availability before making plans.', data: { pbbImportedId: find.id, reminderAt: find.reminderAt, sourceUrl: find.sourceUrl } },
        trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: new Date(find.reminderAt!) },
      });
    }
  };
  syncQueue = syncQueue.then(work, work);
  return syncQueue;
}

export async function sendSampleAlert(): Promise<void> {
  await Notifications.scheduleNotificationAsync({
    content: { title: 'PB&B preview alert', body: 'A dance class that fits your interests could be starting soon. This is a sample, not a verified event.' },
    trigger: { type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL, seconds: 5 },
  });
}

export function listenForSourceTaps(): Notifications.EventSubscription {
  return Notifications.addNotificationResponseReceivedListener(response => {
    const sourceUrl = response.notification.request.content.data?.sourceUrl;
    if (typeof sourceUrl === 'string' && sourceUrl.startsWith('https://')) void Linking.openURL(sourceUrl);
  });
}
