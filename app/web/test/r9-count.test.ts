import { test } from 'node:test';
import assert from 'node:assert/strict';
import { channels, rooms } from '../src/lib/count.ts';

test('R9 D3: Arabic counting (1 قناة, 2 قناتين, 3-10 قنوات, 11+ قناة) and English plurals', () => {
  assert.equal(channels(1, 'ar'), '1 قناة');
  assert.equal(channels(2, 'ar'), '2 قناتين');
  assert.equal(channels(3, 'ar'), '3 قنوات');
  assert.equal(channels(10, 'ar'), '10 قنوات');
  assert.equal(channels(11, 'ar'), '11 قناة');
  assert.equal(channels(16, 'ar'), '16 قناة');
  assert.equal(rooms(2, 'ar'), '2 أوضتين');
  assert.equal(rooms(6, 'ar'), '6 أوض');
  assert.equal(rooms(12, 'ar'), '12 أوضة');
  assert.equal(channels(1, 'en'), '1 channel');
  assert.equal(channels(16, 'en'), '16 channels');
  assert.equal(rooms(1, 'en'), '1 room');
});
