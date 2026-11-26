import type { WeeklyLocalEvent } from './remoteScout';

export function localDateKey(date = new Date(), timeZone?: string): string {
  if (timeZone) {
    try {
      const parts = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(date);
      const value = (type: string) => parts.find(part => part.type === type)?.value ?? '';
      return `${value('year')}-${value('month')}-${value('day')}`;
    } catch { /* Older stored feeds use the device calendar until refreshed. */ }
  }
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

export function addDaysToDateKey(key: string, days: number): string {
  const [year, month, day] = key.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day + days, 12)).toISOString().slice(0, 10);
}

type TimedEvent = { startsAt?: string | null; eventDate?: string; eventTime?: string; timeZone?: string };

export function eventStillUpcoming(event: TimedEvent, now = new Date(), fallbackTimeZone?: string): boolean {
  const cutoff = new Date(now.getTime() + 30 * 60_000);
  if (event.startsAt && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(event.startsAt)) {
    const start = Date.parse(event.startsAt);
    if (Number.isFinite(start)) return start > cutoff.getTime();
  }
  if (!event.eventDate) return true;
  const timeZone = event.timeZone || fallbackTimeZone;
  const cutoffDay = localDateKey(cutoff, timeZone);
  if (event.eventDate !== cutoffDay) return event.eventDate > cutoffDay;
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(event.eventTime || '')) return true;
  let parts: Intl.DateTimeFormatPart[];
  try { parts = new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(cutoff); }
  catch { parts = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(cutoff); }
  const part = (type: string) => parts.find(value => value.type === type)?.value || '';
  return event.eventTime! > `${part('hour')}:${part('minute')}`;
}

export function visibleWeeklyLocalEvents(events: WeeklyLocalEvent[], today = localDateKey(), now = new Date(), timeZone?: string, savedSourceUrls: string[] = []): WeeklyLocalEvent[] {
  const last = addDaysToDateKey(today, 6);
  const seen = new Set<string>();
  return events.filter(event => {
    if (!event || event.eventDate < today || event.eventDate > last || !/^https:\/\/[^\s]+$/i.test(event.sourceUrl) || seen.has(event.id) || !savedSourceUrls.includes(event.sourceUrl) && !eventStillUpcoming(event, now, timeZone)) return false;
    seen.add(event.id);
    return true;
  }).sort((a, b) => a.eventDate.localeCompare(b.eventDate) || (a.eventTime || '99:99').localeCompare(b.eventTime || '99:99') || a.title.localeCompare(b.title));
}
