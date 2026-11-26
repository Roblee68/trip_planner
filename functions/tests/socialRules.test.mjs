import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { initialSocialCities, socialAudienceAllows, socialCityAllowed, socialEntitlementAllows, socialLaunchAllows, socialMessageAllowed, socialPlaceKey, socialRequestPushCopy, socialRetentionCutoff, socialTravelAllows, validCanadianSocialCity, validSocialEventDate, validSocialPlace } from '../lib/socialRules.js';

test('chosen cities control visibility and notification eligibility', () => {
  const cities = ['Hamilton, Canada', 'Burlington, Ontario, Canada'].map(socialPlaceKey);
  assert.equal(socialTravelAllows(cities, socialPlaceKey('Burlington, Ontario, Canada')), true);
  assert.equal(socialTravelAllows(cities, socialPlaceKey('Toronto, Canada')), false);
  assert.equal(socialTravelAllows(cities, socialPlaceKey('Burlington, Vermont, United States')), false);
  assert.equal(socialPlaceKey(' Burlington , Ontario,  Canada '), socialPlaceKey('Burlington, Ontario, Canada'));
  assert.equal(validSocialPlace('Burlington, Ontario, Canada'), true);
  assert.equal(validSocialPlace('Burlington'), false);
});

test('launch cities accept Canadian additions without admitting other places', () => {
  assert.equal(initialSocialCities.length, 4);
  assert.equal(socialCityAllowed(initialSocialCities, 'Toronto, Ontario, Canada'), true);
  assert.equal(socialCityAllowed(initialSocialCities, 'Ottawa, Ontario, Canada'), false);
  assert.equal(validCanadianSocialCity('Ottawa, Ontario, Canada'), true);
  assert.equal(validCanadianSocialCity('Burlington, Vermont, United States'), false);
  assert.equal(validCanadianSocialCity('Ottawa, Ontario'), false);
});

test('new request alerts do not reveal a person, event, or exact city', () => {
  assert.deepEqual(socialRequestPushCopy(), {
    title: 'PB&B Social update',
    body: 'A new group request matches one of your selected cities. Open PB&B to see details.',
  });
});

test('Social stays closed without both launch approval and active server membership', () => {
  const now = new Date('2026-11-11T12:00:00Z');
  assert.equal(socialEntitlementAllows(false, 'active', '2026-12-01T00:00:00Z', now), false);
  assert.equal(socialEntitlementAllows(true, 'inactive', '2026-12-01T00:00:00Z', now), false);
  assert.equal(socialEntitlementAllows(true, 'active', '2026-11-01T00:00:00Z', now), false);
  assert.equal(socialEntitlementAllows(true, 'active', '2026-12-01T00:00:00Z', now), true);
});

test('review access requires a separate operator switch and reviewer entitlement', () => {
  assert.equal(socialLaunchAllows(false, false, 'review'), false);
  assert.equal(socialLaunchAllows(false, true, 'member'), false);
  assert.equal(socialLaunchAllows(false, true, 'review'), true);
  assert.equal(socialLaunchAllows(true, false, 'member'), true);
});

test('audience uses self-reported gender without treating unspecified as a match', () => {
  assert.equal(socialAudienceAllows('women', 'woman'), true);
  assert.equal(socialAudienceAllows('women', 'man'), false);
  assert.equal(socialAudienceAllows('men', 'unspecified'), false);
  assert.equal(socialAudienceAllows('everyone', 'another'), true);
});

test('group requests require a real upcoming day within ninety days', () => {
  const now = new Date('2026-11-11T12:00:00Z');
  assert.equal(validSocialEventDate('2026-11-11', now), true);
  assert.equal(validSocialEventDate('2026-02-30', now), false);
  assert.equal(validSocialEventDate('2026-11-10', now), false);
  assert.equal(validSocialEventDate('2027-05-01', now), false);
});

test('group chat does not accept links or personal contact details', () => {
  assert.equal(socialMessageAllowed('Meet at the venue entrance at 7.'), true);
  assert.equal(socialMessageAllowed('Text me at 416-555-1234'), false);
  assert.equal(socialMessageAllowed('Email me at friend@example.com'), false);
  assert.equal(socialMessageAllowed('https://example.com'), false);
});

test('Social groups expire thirty days after their event day', () => {
  assert.equal(socialRetentionCutoff(new Date('2026-12-11T12:00:00Z')), '2026-11-11');
});
