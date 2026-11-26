import assert from 'node:assert/strict';
import test from 'node:test';
import { addDaysToDateKey, eventStillUpcoming, visibleWeeklyLocalEvents } from '../src/weeklyLocal.ts';

test('the weekly list slides through the next seven calendar days', () => {
  const event = (id, eventDate) => ({ id, title: id, eventDate, eventTime: '', category: 'other', place: 'Hamilton, Canada', sourceUrl: `https://example.org/${id}`, sourceName: 'example.org' });
  const events = visibleWeeklyLocalEvents([
    event('next-week', '2026-11-15'), event('today', '2026-11-08'), event('last-day', '2026-11-14'),
    event('past', '2026-11-07'), event('today', '2026-11-08'), { ...event('unsafe', '2026-11-09'), sourceUrl: 'http://example.org/unsafe' },
  ], '2026-11-08', new Date('2026-11-08T12:00:00Z'), 'America/Toronto');
  assert.deepEqual(events.map(item => item.id), ['today', 'last-day']);
  assert.equal(addDaysToDateKey('2026-12-29', 6), '2027-01-04');
});

test('a timed event disappears exactly 30 minutes before start unless saved', () => {
  const now = new Date('2026-11-11T15:00:00Z'); // 10:00 in Toronto
  const event = { id: 'dance', eventDate: '2026-11-11', eventTime: '10:30', sourceUrl: 'https://example.org/dance' };
  assert.equal(eventStillUpcoming(event, now, 'America/Toronto'), false);
  assert.equal(eventStillUpcoming({ ...event, eventTime: '10:31' }, now, 'America/Toronto'), true);
  assert.equal(eventStillUpcoming({ ...event, startsAt: '2026-11-11T15:30:00Z' }, now), false);
  const weekly = [{ ...event, title: 'Dance', category: 'other', place: 'Toronto, Canada', sourceName: 'example.org' }];
  assert.equal(visibleWeeklyLocalEvents(weekly, '2026-11-11', now, 'America/Toronto').length, 0);
  assert.equal(visibleWeeklyLocalEvents(weekly, '2026-11-11', now, 'America/Toronto', [event.sourceUrl]).length, 1);
});
