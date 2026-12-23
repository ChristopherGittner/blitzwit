import assert from 'node:assert/strict';
import { test } from 'node:test';
import { resolveDefaults, resolveMusic } from '../src/server/music.ts';
import type { SoundtrackSlot } from '../src/shared/types.ts';

const slots: Record<string, SoundtrackSlot> = { lobby123: 'lobby', quest123: 'question' };
const slotOf = (id: string) => slots[id];

test('music defaults fall back to the built-in music', () => {
  assert.deepEqual(resolveDefaults(undefined, slotOf), { lobby: 'bouncy', question: 'builtin', podium: 'builtin' });
  // Soundtrack deleted, or moved to another part.
  assert.deepEqual(resolveDefaults({ lobby: 'custom:gone1234', question: 'custom:quest123', podium: 'custom:quest123' }, slotOf), {
    lobby: 'bouncy',
    question: 'custom:quest123',
    podium: 'builtin',
  });
});

test('a game plays the pick of the host, else the default of the admin', () => {
  const d = resolveDefaults({ lobby: 'custom:lobby123', question: 'custom:quest123' }, slotOf);
  assert.equal(resolveMusic('default', 'lobby', d, slotOf), 'custom:lobby123');
  assert.equal(resolveMusic(undefined, 'question', d, slotOf), 'custom:quest123');
  assert.equal(resolveMusic('bouncy', 'lobby', d, slotOf), 'bouncy');
  assert.equal(resolveMusic('builtin', 'question', d, slotOf), 'builtin');
  assert.equal(resolveMusic('custom:gone1234', 'lobby', d, slotOf), 'custom:lobby123');
});
