// Which music a game plays: the host's pick, else the admin's default, else the built-in loop.
import { BUILT_IN_MUSIC, MUSIC, customMusicId, type MusicDefaults, type MusicId, type SoundtrackSlot } from '../shared/types.js';

/** Returns the slot of an uploaded soundtrack, or undefined if there is no such soundtrack. */
export type SlotOf = (soundtrackId: string) => SoundtrackSlot | undefined;

/** Keeps a pick only if it is built in, or an uploaded soundtrack that exists and fits the slot. */
function playable(value: unknown, slot: SoundtrackSlot, slotOf: SlotOf): string | undefined {
  if (typeof value !== 'string') return undefined;
  if (slot === 'lobby' ? MUSIC.includes(value as MusicId) : value === 'builtin') return value;
  const id = customMusicId(value);
  return id && slotOf(id) === slot ? value : undefined;
}

/** The admin's defaults. A deleted or moved soundtrack falls back to the built-in music. */
export function resolveDefaults(saved: Partial<MusicDefaults> | undefined, slotOf: SlotOf): MusicDefaults {
  const pick = (slot: SoundtrackSlot) => playable(saved?.[slot], slot, slotOf) ?? BUILT_IN_MUSIC[slot];
  return { lobby: pick('lobby'), question: pick('question'), podium: pick('podium') };
}

/** The music for one part of a game. 'default' and anything unusable follow the admin's default. */
export const resolveMusic = (value: unknown, slot: SoundtrackSlot, defaults: MusicDefaults, slotOf: SlotOf): string =>
  playable(value, slot, slotOf) ?? defaults[slot];
