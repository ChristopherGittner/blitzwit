import { useEffect, useRef, useState } from 'react';
import { MUSIC, customMusic, customMusicId, type Soundtrack, type SoundtrackList, type SoundtrackSlot } from '../shared/types';
import { audio } from './audio';
import { useI18n } from './i18n';

const ofSlot = (tracks: Soundtrack[], slot: SoundtrackSlot) => tracks.filter((x) => x.slot === slot);

/**
 * Plays music picks until the user stops them, picks another one or leaves the page or dialog.
 * A preview must never outlive that, or it would cut off the game's own music.
 */
export function useMusicPreview(music: SoundtrackList | undefined) {
  const [previewing, setPreviewing] = useState<SoundtrackSlot>();
  const active = useRef(false);
  const stop = () => {
    if (!active.current) return;
    active.current = false;
    setPreviewing(undefined);
    audio.play(null);
    audio.setCustom({});
  };
  useEffect(() => stop, []);
  const play = (picked: string, slot: SoundtrackSlot) => {
    const value = picked === 'default' && music ? music.defaults[slot] : picked;
    const url = music?.tracks.find((x) => customMusic(x.id) === value)?.url;
    audio.unlock();
    audio.play(null);
    audio.setCustom({ [slot]: url });
    if (slot === 'lobby' && !url) audio.setStyle(value);
    audio.play(slot);
    active.current = true;
    setPreviewing(slot);
  };
  return { previewing, play, stop };
}

/** Music choice for one part of the game, with a preview button. */
export function MusicSelect({
  slot,
  value,
  music,
  withDefault = false,
  preview,
  onChange,
}: {
  slot: SoundtrackSlot;
  value: string;
  music: SoundtrackList | undefined;
  /** Also offer "Default", which follows the admin's setting. */
  withDefault?: boolean;
  preview: ReturnType<typeof useMusicPreview>;
  onChange: (value: string) => void;
}) {
  const { t } = useI18n();
  const uploaded = ofSlot(music?.tracks ?? [], slot);
  const builtIn = slot === 'lobby' ? MUSIC.map((m) => ({ value: m as string, label: t(`music.${m}`) })) : [{ value: 'builtin', label: t('music.builtIn') }];
  const nameOf = (v: string) => builtIn.find((b) => b.value === v)?.label ?? uploaded.find((x) => x.id === customMusicId(v))?.name;
  const defaultName = music && nameOf(music.defaults[slot]);
  const playing = preview.previewing === slot;
  const label = t(playing ? 'host.musicStop' : 'host.musicPlay');
  return (
    <label className="field-inline">
      ♫ {t(slot === 'lobby' ? 'host.music' : `host.${slot}Music`)}
      <select
        className="select"
        value={value}
        onChange={(e) => {
          onChange(e.target.value);
          preview.play(e.target.value, slot);
        }}
      >
        {withDefault && <option value="default">{defaultName ? t('music.defaultNamed', { name: defaultName }) : t('music.default')}</option>}
        {builtIn.map((b) => (
          <option key={b.value} value={b.value}>
            {b.label}
          </option>
        ))}
        {uploaded.length > 0 && (
          <optgroup label={t('music.uploaded')}>
            {uploaded.map((x) => (
              <option key={x.id} value={customMusic(x.id)}>
                {x.name}
              </option>
            ))}
          </optgroup>
        )}
      </select>
      <button type="button" className="btn btn-icon" aria-label={label} title={label} onClick={() => (playing ? preview.stop() : preview.play(value, slot))}>
        {playing ? '■' : '▶'}
      </button>
    </label>
  );
}
