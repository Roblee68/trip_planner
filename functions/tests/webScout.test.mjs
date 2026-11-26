import assert from 'node:assert/strict';
import test from 'node:test';
import { eligibleWebIdeas, sourceCitations } from '../lib/webScout.js';

test('retains only valid HTTPS citations within the response text', () => {
  const text = 'See this event [1].';
  const links = sourceCitations(text, [
    { type: 'url_citation', start_index: 15, end_index: 18, url: 'https://organizer.example/event', title: 'Organizer' },
    { type: 'url_citation', start_index: 2, end_index: 5, url: 'http://unsafe.example', title: 'Unsafe' },
    { type: 'url_citation', start_index: 100, end_index: 104, url: 'https://other.example', title: 'Out of bounds' },
  ]);
  assert.deepEqual(links, [{ startIndex: 15, endIndex: 18, url: 'https://organizer.example/event', title: 'Organizer' }]);
});

test('builds idea cards only from URLs returned by web search', () => {
  const request = { place: 'Hamilton, Canada' };
  const idea = { title: 'Pottery workshop', summary: 'Try a wheel class.', reason: 'Matches pottery.',
    dateText: 'November 14 ([Organizer](https://organizer.example/workshop))', priceText: '$45 CAD', venue: 'Clay Studio', address: '1 Main Street',
    sourceUrl: 'https://organizer.example/workshop/' };
  const sources = new Set(['https://organizer.example/workshop']);
  const result = eligibleWebIdeas({ ideas: [idea, idea, { ...idea, sourceUrl: 'https://invented.example/workshop' }] }, sources, request, new Date('2026-11-07T20:00:00Z'));
  assert.equal(result.length, 1);
  assert.equal(result[0].title, 'Pottery workshop');
  assert.equal(result[0].place, 'Hamilton, Canada');
  assert.equal(result[0].sourceUrl, idea.sourceUrl);
  assert.equal(result[0].dateText, 'November 14');
  assert.match(result[0].id, /^web-/);
});

test('today cards require a source-linked date matching the device day', () => {
  const request = { place: 'Hamilton, Canada', occasion: 'today', localDate: '2026-11-07', timeAvailableHours: 2 };
  const base = { title: 'Evening market', summary: 'Browse local makers.', reason: 'Matches markets.', dateText: 'November 7', eventDate: '2026-11-07', priceText: '', venue: 'Town Hall', address: null, sourceUrl: 'https://organizer.example/market' };
  const result = eligibleWebIdeas({ ideas: [
    { ...base, title: 'Next week', eventDate: '2026-11-14' },
    { ...base, title: 'Undated', eventDate: '' },
    base,
  ] }, new Set([base.sourceUrl]), request, new Date('2026-11-07T20:00:00Z'));
  assert.deepEqual(result.map(idea => idea.title), ['Evening market']);
});

test('a route search for today also excludes stops dated for another day', () => {
  const request = { place: 'Hamilton, Canada', occasion: 'route', routeTiming: 'today', localDate: '2026-11-07' };
  const base = { title: 'Farm tour', summary: 'Meet farm animals.', reason: 'Along the way.', dateText: 'Today, November 7', eventDate: '2026-11-07', priceText: '$10', venue: 'Farm', address: 'Niagara, Canada', sourceUrl: 'https://farm.example/tour' };
  const result = eligibleWebIdeas({ ideas: [{ ...base, title: 'Tomorrow', eventDate: '2026-11-08' }, base] }, new Set([base.sourceUrl]), request);
  assert.deepEqual(result.map(idea => idea.title), ['Farm tour']);
});

test('Discover keeps five distinct verified ideas while focused searches keep three', () => {
  const base = { summary: 'A public activity.', reason: 'Fits interests.', dateText: '', eventDate: '', priceText: '', venue: 'Local venue', address: null };
  const items = Array.from({ length: 7 }, (_, index) => ({ ...base, title: `Activity ${index + 1}`, sourceUrl: `https://organizer.example/activity-${index + 1}` }));
  const sources = new Set(items.map(item => item.sourceUrl));
  assert.equal(eligibleWebIdeas({ ideas: items }, sources, { place: 'Toronto, Canada', occasion: 'discover' }).length, 5);
  assert.equal(eligibleWebIdeas({ ideas: items }, sources, { place: 'Toronto, Canada', occasion: 'any' }).length, 3);
});

test('Week web ideas require source-linked dates within seven days', () => {
  const request = { place: 'Hamilton, Canada', occasion: 'week', localDate: '2026-11-26' };
  const base = { title: 'Farmers market', summary: 'Browse local farms.', reason: 'Matches markets.', dateText: 'November 28', eventDate: '2026-11-28', priceText: '', venue: 'Market hall', address: null, sourceUrl: 'https://market.example/events' };
  const events = [base, {...base,title:'Undated',eventDate:''}, {...base,title:'Next month',eventDate:'2026-12-12'}, {...base,title:'Yesterday',eventDate:'2026-11-25'}];
  assert.deepEqual(eligibleWebIdeas({ideas:events},new Set([base.sourceUrl]),request).map(idea=>idea.title),['Farmers market']);
});

test('Week web ideas cap holiday events when Holiday events is off', () => {
  const request = {place:'Hamilton, Canada',occasion:'week',localDate:'2026-11-26',topics:['Hiking','Markets']};
  const base = {summary:'Community event.',reason:'Local activity.',dateText:'November 28',eventDate:'2026-11-28',priceText:'',venue:'Town hall',address:null};
  const items = [{...base,title:'Christmas lights',sourceUrl:'https://events.example/lights'}, {...base,title:'Tree lighting',sourceUrl:'https://events.example/tree'}, {...base,title:'Forest hike',sourceUrl:'https://events.example/hike'}];
  const result=eligibleWebIdeas({ideas:items},new Set(items.map(item=>item.sourceUrl)),request);
  assert.deepEqual(result.map(item=>item.title),['Christmas lights','Forest hike']);
});

test('fresh Discover filters passed titles and past events', () => {
  const request={place:'Hamilton, Canada',occasion:'webDiscover',localDate:'2026-11-26',topics:[],excludedTitles:['Light Up Westdale 2026']};
  const base={summary:'A local outing.',reason:'Matches interests.',dateText:'November 28',eventDate:'2026-11-28',priceText:'',venue:'Local venue',address:null};
  const items=[{...base,title:'Light Up Westdale 2026',sourceUrl:'https://venue.example/light'}, {...base,title:'Past event',eventDate:'2026-11-20',sourceUrl:'https://venue.example/past'}, {...base,title:'Forest walk',sourceUrl:'https://venue.example/forest'}];
  assert.deepEqual(eligibleWebIdeas({ideas:items},new Set(items.map(item=>item.sourceUrl)),request).map(item=>item.title),['Forest walk']);
});
