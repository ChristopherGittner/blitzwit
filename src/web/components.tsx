import { mediaSrc } from "./local";
import {
  AVATARS,
  type PinArea,
  type PublicQuestion,
  type SsoKind,
  type ThemeId,
} from "../shared/types";
import { youtubeId } from "../shared/quiz";
import { useEffect, useImperativeHandle, useRef, useState, type ReactNode, type Ref } from "react";
import { createPortal } from "react-dom";
import QRCode from "qrcode";
import { publicBaseUrl } from "./api";
import { audio } from "./audio";
import { LANGS, LANGUAGES, type Lang } from "../shared/langs";
import { browserLang, useI18n } from "./i18n";

/** Original Blitzwit mark: a lightning bolt bursting out of a speech bubble. */
export function Logo({
  size = 48,
  withText = true,
}: {
  size?: number;
  withText?: boolean;
}) {
  return (
    <span className="logo" style={{ fontSize: size * 0.62 }}>
      <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
        <path
          d="M10 8h44a6 6 0 0 1 6 6v28a6 6 0 0 1-6 6H30l-12 10v-10h-8a6 6 0 0 1-6-6V14a6 6 0 0 1 6-6z"
          fill="#FFD23F"
          stroke="#1B1D4D"
          strokeWidth="4"
          strokeLinejoin="round"
        />
        <path
          d="M36 12 20 32h10l-4 14 16-20H32l4-14z"
          fill="#FF5E5B"
          stroke="#1B1D4D"
          strokeWidth="3"
          strokeLinejoin="round"
        />
      </svg>
      {withText && (
        <span className="logo-text">
          Blitz<span>wit</span>
        </span>
      )}
    </span>
  );
}

/** Answer tiles: our own set of colors and shapes. */
export const TILE_COLORS = [
  "#FF5E5B",
  "#00A8A8",
  "#FFB400",
  "#7A5CFA",
  "#3DB54A",
  "#FF7BAC",
];

export function Shape({ index, size = 40 }: { index: number; size?: number }) {
  const s = index % 6;
  const common = { fill: "#fff", stroke: "rgba(0,0,0,.15)", strokeWidth: 2 };
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 40 40"
      aria-hidden="true"
      className="shape"
    >
      {s === 0 && (
        <path
          d="M20 3l5 11 12 1.5-9 8 2.5 12L20 29.5 9.5 35.5 12 23.5l-9-8L15 14z"
          {...common}
        />
      )}
      {s === 1 && <path d="M23 2 8 22h10l-3 16 17-22H21z" {...common} />}
      {s === 2 && (
        <path
          d="M20 36s-15-9-15-20a8 8 0 0 1 15-4 8 8 0 0 1 15 4c0 11-15 20-15 20z"
          {...common}
        />
      )}
      {s === 3 && (
        <path
          d="M20 3c6 9 12 15 12 22a12 12 0 0 1-24 0c0-7 6-13 12-22z"
          {...common}
        />
      )}
      {s === 4 && (
        <path
          d="M7 33C7 15 18 6 35 5c-1 17-10 28-28 28zm0 0 14-14"
          {...common}
        />
      )}
      {s === 5 && (
        <path d="M28 4a16 16 0 1 0 8 24A13 13 0 0 1 28 4z" {...common} />
      )}
    </svg>
  );
}

const FLAGS = import.meta.glob<string>("./flags/*.svg", {
  eager: true,
  import: "default",
  query: "?url",
});

/** Pictures instead of flag emoji, because Windows shows those as letters. */
function Flag({ lang }: { lang: Lang }) {
  return <img className="flag" src={FLAGS[`./flags/${lang}.svg`]} alt="" />;
}

export function LangSwitch() {
  const { t, lang } = useI18n();
  const [open, setOpen] = useState(false);
  const label = `${t("common.language")}: ${LANGUAGES[lang].name}`;
  return (
    <>
      <button
        className="lang-switch"
        aria-haspopup="dialog"
        aria-label={label}
        title={label}
        onClick={() => setOpen(true)}
      >
        <Flag lang={lang} />
        {lang.toUpperCase()}
      </button>
      {open &&
        createPortal(<LangDialog onClose={() => setOpen(false)} />, document.body)}
    </>
  );
}

function LangDialog({ onClose }: { onClose: () => void }) {
  const { t, choice, setLang } = useI18n();
  const ref = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const before = document.activeElement;
    ref.current?.querySelector<HTMLElement>("[aria-pressed=true]")?.focus();
    // Captured, so that the keys don't also control the game behind the dialog.
    const onKey = (e: KeyboardEvent) => {
      e.stopPropagation();
      if (e.key === "Escape") close.current();
    };
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      if (before instanceof HTMLElement) before.focus();
    };
  }, []);
  const pick = (l: Lang | null) => {
    setLang(l);
    onClose();
  };
  const auto = browserLang();
  return (
    <Modal onClose={onClose}>
      <div
        ref={ref}
        className="stack left lang-dialog"
        role="dialog"
        aria-modal="true"
        aria-label={t("lang.choose")}
      >
        <h2>{t("lang.choose")}</h2>
        <button
          className="lang-option"
          aria-pressed={choice === null}
          onClick={() => pick(null)}
        >
          <Flag lang={auto} />
          <span>
            {t("lang.auto")}
            <small lang={auto}>{LANGUAGES[auto].name}</small>
          </span>
        </button>
        <div className="lang-grid">
          {LANGS.map((l) => (
            <button
              key={l}
              lang={l}
              className="lang-option"
              aria-pressed={choice === l}
              onClick={() => pick(l)}
            >
              <Flag lang={l} />
              {LANGUAGES[l].name}
            </button>
          ))}
        </div>
        <button className="btn" onClick={onClose}>
          {t("common.close")}
        </button>
      </div>
    </Modal>
  );
}

export function useAudioState() {
  const [, force] = useState(0);
  useEffect(() => audio.subscribe(() => force((x) => x + 1)), []);
  return audio;
}

export function SoundToggles({ music = true }: { music?: boolean }) {
  const a = useAudioState();
  const { t } = useI18n();
  return (
    <div className="sound-toggles">
      {music && (
        <button
          className={`icon-btn ${a.musicOn ? "" : "off"}`}
          title={t("common.music")}
          onClick={() => {
            audio.unlock();
            a.setMusic(!a.musicOn);
          }}
        >
          ♫
        </button>
      )}
      <button
        className={`icon-btn ${a.sfxOn ? "" : "off"}`}
        title={t("common.sound")}
        onClick={() => {
          audio.unlock();
          a.setSfx(!a.sfxOn);
        }}
      >
        🔊
      </button>
    </div>
  );
}

/** Floating playful blobs behind everything. */
export function Backdrop() {
  return (
    <div className="backdrop" aria-hidden="true">
      {Array.from({ length: 9 }, (_, i) => (
        <span key={i} className={`blob b${i}`} />
      ))}
    </div>
  );
}

export function Countdown({
  remainingMs,
  total,
  tickSound = false,
  paused = false,
}: {
  remainingMs: number;
  total: number;
  tickSound?: boolean;
  paused?: boolean;
}) {
  const [now, setNow] = useState(() => Date.now());
  const endRef = useRef(Date.now() + remainingMs);
  useEffect(() => {
    endRef.current = Date.now() + remainingMs;
  }, [remainingMs]);
  const lastSec = useRef(-1);
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 100);
    return () => window.clearInterval(id);
  }, []);
  const left = paused ? remainingMs : Math.max(endRef.current - now, 0);
  const secs = Math.ceil(left / 1000);
  useEffect(() => {
    if (tickSound && !paused && secs !== lastSec.current && secs <= 5 && secs > 0)
      audio.sfx("tick");
    lastSec.current = secs;
  }, [secs, tickSound, paused]);
  const frac = total > 0 ? left / (total * 1000) : 0;
  const r = 34;
  const c = 2 * Math.PI * r;
  return (
    <div className={`countdown ${secs <= 5 ? "urgent" : ""}`}>
      <svg viewBox="0 0 80 80">
        <circle cx="40" cy="40" r={r} className="track" />
        <circle
          cx="40"
          cy="40"
          r={r}
          className="bar"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - frac)}
        />
      </svg>
      <span key={secs}>{secs}</span>
    </div>
  );
}

/** Lets a parent shoot extra confetti: from (x, y) in window pixels, up and to the right (1) or to the left (-1). */
export interface ConfettiHandle {
  shoot: (x: number, y: number, dir: 1 | -1) => void;
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** Falling speed it settles at. */
  fall: number;
  /** Seconds until it appears. */
  delay: number;
  r: number;
  vr: number;
  w: number;
  h: number;
  color: string;
}

const RAIN_SECONDS = 3;
/** Someone will hammer the cannons: past this, new confetti waits until old pieces have landed. */
const MAX_PARTICLES = 2000;

function particle(p: Pick<Particle, "x" | "y" | "vx" | "delay"> & { vy?: number }): Particle {
  const fall = 170 + Math.random() * 190;
  return {
    vy: fall,
    ...p,
    fall,
    r: Math.random() * Math.PI,
    vr: (Math.random() - 0.5) * 12,
    w: 6 + Math.random() * 8,
    h: 4 + Math.random() * 6,
    color: TILE_COLORS[Math.floor(Math.random() * TILE_COLORS.length)],
  };
}

/** Lightweight canvas confetti. Rains for a few seconds once `active` turns true; `ref` can shoot more. */
export function Confetti({ active = false, ref }: { active?: boolean; ref?: Ref<ConfettiHandle> }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const parts = useRef<Particle[]>([]);
  const raf = useRef(0);
  /** The virtual phone renders into a frame, which has its own size. */
  const win = () => canvasRef.current?.ownerDocument.defaultView ?? window;

  const add = (list: Particle[]) => {
    parts.current.push(...list.slice(0, Math.max(0, MAX_PARTICLES - parts.current.length)));
    if (raf.current) return;
    const canvas = canvasRef.current!;
    const ctx = canvas.getContext("2d")!;
    let last = performance.now();
    const loop = (now: number) => {
      // Real time, so it looks the same on 60 and 144 Hz screens. Capped for tabs that were in the background.
      const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
      last = now;
      if (canvas.width !== win().innerWidth) canvas.width = win().innerWidth;
      if (canvas.height !== win().innerHeight) canvas.height = win().innerHeight;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      const drag = 1 - Math.exp(-1.5 * dt);
      for (const p of parts.current) {
        if (p.delay > 0) {
          p.delay -= dt;
          continue;
        }
        p.vx -= p.vx * drag;
        p.vy += (p.fall - p.vy) * drag;
        p.x += (p.vx + Math.sin(p.y / 40) * 50) * dt;
        p.y += p.vy * dt;
        p.r += p.vr * dt;
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.r);
        ctx.fillStyle = p.color;
        ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
        ctx.restore();
      }
      parts.current = parts.current.filter((p) => p.y < canvas.height + 20);
      raf.current = parts.current.length ? requestAnimationFrame(loop) : 0;
    };
    raf.current = requestAnimationFrame(loop);
  };

  useEffect(() => {
    if (!active) return;
    add(
      Array.from({ length: 320 }, () =>
        particle({
          x: Math.random() * win().innerWidth,
          y: -20,
          vx: (Math.random() - 0.5) * 120,
          delay: Math.random() * RAIN_SECONDS,
        }),
      ),
    );
  }, [active]);

  useEffect(
    () => () => {
      cancelAnimationFrame(raf.current);
      raf.current = 0;
      parts.current = [];
    },
    [],
  );

  useImperativeHandle(ref, () => ({
    shoot: (x, y, dir) => {
      // Narrow windows get a steeper shot, so it doesn't fly out at the side.
      const narrow = Math.min(1, win().innerWidth / 1100);
      add(
        Array.from({ length: 130 }, () => {
          const angle = ((62 + (Math.random() - 0.5) * 34) * Math.PI) / 180;
          const speed = win().innerHeight * (0.7 + Math.random() * 1.6);
          return particle({
            x,
            y,
            vx: Math.cos(angle) * speed * dir * narrow,
            vy: -Math.sin(angle) * speed,
            delay: Math.random() * 0.06,
          });
        }),
      );
    },
  }));

  return <canvas ref={canvasRef} className="confetti" />;
}

export function Modal({
  children,
  onClose,
}: {
  children: ReactNode;
  onClose: () => void;
}) {
  return (
    <div className="modal-bg" onClick={onClose}>
      <div className="modal card pop-in" onClick={(e) => e.stopPropagation()}>
        {children}
      </div>
    </div>
  );
}

export function choiceLabel(
  text: string,
  type: string,
  t: (k: string) => string,
): string {
  if (type === "truefalse")
    return text === "true"
      ? t("common.true")
      : text === "false"
        ? t("common.false")
        : text;
  return text;
}

// ---------- premium building blocks ----------

/** Apply a quiz theme to the page while mounted. */
export function useTheme(theme: ThemeId | undefined) {
  useEffect(() => {
    const cls = `theme-${theme ?? "lagoon"}`;
    document.body.classList.add(cls);
    return () => document.body.classList.remove(cls);
  }, [theme]);
}

export const TEAM_COLORS = ["#FFB400", "#00A8A8", "#7A5CFA", "#FF5E5B"];
export const TEAM_ICONS = ["⚡", "🌊", "☄️", "🦊"];

export function TeamBadge({
  team,
  big = false,
}: {
  team: number;
  big?: boolean;
}) {
  const { t } = useI18n();
  return (
    <span
      className={`team-badge ${big ? "big" : ""}`}
      style={{ background: TEAM_COLORS[team] }}
    >
      {TEAM_ICONS[team]} {t(`team.${team}`)}
    </span>
  );
}

export function AvatarPicker({
  value,
  onChange,
}: {
  value: string;
  onChange: (a: string) => void;
}) {
  return (
    <div className="avatar-grid">
      {AVATARS.map((a) => (
        <button
          type="button"
          key={a}
          className={`avatar-btn ${a === value ? "active" : ""}`}
          onClick={() => onChange(a)}
        >
          {a}
        </button>
      ))}
    </div>
  );
}

/** Image with optional pins/area overlay. In pick mode, taps report relative coordinates. */
export function PinImage({
  src,
  points,
  area,
  pick,
  onPick,
  mine,
  onAspect,
}: {
  src: string;
  /** Called with the image's width / height once it has loaded. */
  onAspect?: (aspect: number) => void;
  points?: { x: number; y: number; correct?: boolean }[];
  area?: PinArea;
  pick?: boolean;
  onPick?: (p: { x: number; y: number }) => void;
  mine?: { x: number; y: number };
}) {
  const ref = useRef<HTMLDivElement>(null);
  const click = (e: React.MouseEvent) => {
    if (!pick || !onPick || !ref.current) return;
    const r = ref.current.getBoundingClientRect();
    onPick({
      x: Math.min(Math.max((e.clientX - r.left) / r.width, 0), 1),
      y: Math.min(Math.max((e.clientY - r.top) / r.height, 0), 1),
    });
  };
  return (
    <div
      ref={ref}
      className={`pin-image ${pick ? "pickable" : ""}`}
      onClick={click}
    >
      <img
        src={mediaSrc(src)}
        alt=""
        draggable={false}
        onLoad={(e) => {
          const img = e.currentTarget;
          if (onAspect && img.naturalWidth && img.naturalHeight) onAspect(img.naturalWidth / img.naturalHeight);
        }}
      />
      {area && (
        <span
          className="pin-area"
          style={{
            left: `${area.x * 100}%`,
            top: `${area.y * 100}%`,
            width: `${area.r * 200}%`,
          }}
        />
      )}
      {points?.map((p, i) => (
        <span
          key={i}
          className={`pin-dot pop-in ${p.correct === undefined ? "" : p.correct ? "ok" : "bad"}`}
          style={{
            left: `${p.x * 100}%`,
            top: `${p.y * 100}%`,
            animationDelay: `${Math.min(i * 25, 1500)}ms`,
          }}
        />
      ))}
      {mine && (
        // The outer span puts the needle's tip exactly on the point; the bounce runs on the inner
        // element, so its transform can't override the positioning one.
        <span className="pin-marker" style={{ left: `${mine.x * 100}%`, top: `${mine.y * 100}%` }}>
          <svg className="bounce-tip" viewBox="0 0 24 44" width="30" height="55" aria-hidden="true">
            <line x1="12" y1="18" x2="12" y2="43.5" stroke="#5c5f7a" strokeWidth="2.4" strokeLinecap="round" />
            <circle cx="12" cy="11" r="10" fill="#ff5a5f" stroke="#1b1d4d" strokeWidth="2" />
            <circle cx="8.5" cy="7.5" r="3" fill="#fff" opacity="0.7" />
          </svg>
        </span>
      )}
    </div>
  );
}

export function WordCloud({
  words,
}: {
  words: { text: string; count: number }[];
}) {
  const max = Math.max(1, ...words.map((w) => w.count));
  // Put the biggest words in the middle.
  const arranged: typeof words = [];
  words.forEach((w, i) => (i % 2 ? arranged.push(w) : arranged.unshift(w)));
  return (
    <div className="word-cloud">
      {arranged.map((w, i) => (
        <span
          key={w.text}
          className="cloud-word pop-in"
          style={{
            fontSize: `${1 + (w.count / max) * 3}rem`,
            color: TILE_COLORS[i % TILE_COLORS.length],
            transform: `rotate(${(i % 3) - 1}deg)`,
            animationDelay: `${i * 40}ms`,
          }}
        >
          {w.text}
        </span>
      ))}
    </div>
  );
}

export function ValueBars({
  counts,
  labels,
  colors,
}: {
  counts: number[];
  labels: string[];
  colors?: string[];
}) {
  const max = Math.max(1, ...counts);
  return (
    <div className="value-bars">
      {counts.map((n, i) => (
        <div key={i} className="vbar-col">
          <span className="bar-count">{n}</span>
          <div
            className="vbar"
            style={{
              height: `${(n / max) * 100}%`,
              background: colors?.[i] ?? TILE_COLORS[i % TILE_COLORS.length],
            }}
          />
          <span className="vbar-label">{labels[i]}</span>
        </div>
      ))}
    </div>
  );
}

export const npsColor = (v: number) =>
  v <= 6 ? "#FF5E5B" : v <= 8 ? "#FFB400" : "#3DB54A";

/** Question media: video, or image with optional slow reveal over the question time. */
export function QuestionMedia({
  q,
  playing,
  autoPlayClip = true,
  revealMs,
}: {
  q: PublicQuestion;
  playing: boolean;
  /** False: videos and audio clips wait until someone starts them. */
  autoPlayClip?: boolean;
  revealMs?: number;
}) {
  if (q.video && playing) {
    const id = youtubeId(q.video.url);
    if (id) {
      const params = new URLSearchParams({
        autoplay: autoPlayClip ? "1" : "0",
        rel: "0",
        modestbranding: "1",
        start: String(q.video.start),
      });
      if (q.video.end > q.video.start) params.set("end", String(q.video.end));
      return (
        <iframe
          className="q-video"
          src={`https://www.youtube-nocookie.com/embed/${id}?${params}`}
          allow="autoplay; encrypted-media; picture-in-picture"
          allowFullScreen
          title="video"
        />
      );
    }
    const end = q.video.end > q.video.start ? `,${q.video.end}` : "";
    return (
      <video
        className="q-video"
        src={`${q.video.url}#t=${q.video.start}${end}`}
        autoPlay={autoPlayClip}
        controls
        playsInline
      />
    );
  }
  const clip = q.audio && playing ? <AudioClip clip={q.audio} autoPlay={autoPlayClip} /> : null;
  if (!q.image) return clip;
  const reveal = q.imageEffect === "reveal" && revealMs !== undefined;
  return (
    <>
      <img
        src={mediaSrc(q.image)}
        alt=""
        className={`q-image zoom-in ${reveal ? "reveal-effect" : ""}`}
        style={reveal ? { animationDuration: `0.6s, ${revealMs}ms` } : undefined}
      />
      {clip}
    </>
  );
}

/** Plays an audio question's clip (start..end), with a big animated speaker and replay button. */
function AudioClip({ clip, autoPlay }: { clip: { url: string; start: number; end: number }; autoPlay: boolean }) {
  const ref = useRef<HTMLAudioElement>(null);
  const [playingNow, setPlayingNow] = useState(false);
  const range = clip.end > clip.start ? `#t=${clip.start},${clip.end}` : `#t=${clip.start}`;
  const replay = () => {
    const el = ref.current;
    if (!el) return;
    el.currentTime = clip.start;
    void el.play().catch(() => undefined);
  };
  return (
    <div className="audio-clip">
      <button type="button" className={`audio-speaker ${playingNow ? "on" : ""}`} onClick={replay} aria-label="play">
        {playingNow ? "🔊" : "🔈"}
      </button>
      <audio
        ref={ref}
        src={`${mediaSrc(clip.url)}${range}`}
        autoPlay={autoPlay}
        onPlay={() => setPlayingNow(true)}
        onPause={() => setPlayingNow(false)}
        onEnded={() => setPlayingNow(false)}
      />
    </div>
  );
}

/**
 * A QR code that opens big on tap/click (easier to scan from the back of a room).
 * Click again, press Esc or tap anywhere to close.
 */
export function ZoomQr({
  url,
  size = 220,
  caption,
  hint,
}: {
  url: string;
  size?: number;
  caption?: ReactNode;
  hint?: string;
}) {
  const [small, setSmall] = useState("");
  const [big, setBig] = useState("");
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const colors = { dark: "#1B1D4D", light: "#FFFFFF" };
    void QRCode.toDataURL(url, { margin: 1, width: size, color: colors }).then(
      setSmall,
    );
    void QRCode.toDataURL(url, { margin: 2, width: 1000, color: colors }).then(
      setBig,
    );
  }, [url, size]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);
  if (!small) return null;
  return (
    <>
      <button
        type="button"
        className="qr-button"
        title={hint}
        aria-label={hint}
        onClick={() => setOpen(true)}
      >
        <img className="qr" src={small} alt="" />
        <span className="qr-zoom-badge">⤢</span>
      </button>
      {open &&
        createPortal(
          <div
            className="qr-overlay"
            role="dialog"
            onClick={() => setOpen(false)}
          >
            <img className="qr-big pop-in" src={big || small} alt="" />
            {caption && <div className="qr-caption">{caption}</div>}
          </div>,
          document.body,
        )}
    </>
  );
}

/** Public base URL (admin setting or PUBLIC_URL), falling back to the browser's address. */
export function usePublicBase(): string {
  const [base, setBase] = useState(window.location.origin);
  useEffect(() => {
    publicBaseUrl().then(setBase);
  }, []);
  return base;
}

const TOOL_ICONS = {
  up: <path d="M12 19V5M5 12l7-7 7 7" />,
  down: <path d="M12 5v14M5 12l7 7 7-7" />,
  copy: <path d="M9 9h10v10H9zM5 15V5h10" />,
  download: <path d="M12 4v11M7 10l5 5 5-5M5 20h14" />,
  share: (
    <>
      <circle cx="18" cy="5" r="2.6" />
      <circle cx="6" cy="12" r="2.6" />
      <circle cx="18" cy="19" r="2.6" />
      <path d="M8.3 10.8l7.4-4.4M8.3 13.2l7.4 4.4" />
    </>
  ),
  power: <path d="M12 3v9M6.8 6.3a8.3 8.3 0 1 0 10.4 0" />,
  enlarge: <path d="M14 4h6v6M20 4l-7 7M10 20H4v-6M4 20l7-7" />,
  trash: <path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" />,
  bank: <path d="M4 4h4v16H4zM10 4h4v16h-4zM16.5 4.5l3.8 1-3.9 14.5-3.8-1" />,
};

/** Same-size line icons for buttons (text glyphs and emoji render at uneven sizes). */
export function ToolIcon({ name }: { name: keyof typeof TOOL_ICONS }) {
  return (
    <svg className="tool-icon" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
      {TOOL_ICONS[name]}
    </svg>
  );
}

/** Icon of a single sign-on button. */
export function SsoIcon({ kind }: { kind: SsoKind }) {
  return kind === 'github' ? <GithubMark /> : <>🌐</>;
}

/** GitHub's mark, used only to point to a GitHub login. */
function GithubMark() {
  return (
    <svg className="tool-icon" viewBox="0 0 16 16" width="20" height="20" aria-hidden="true" fill="currentColor">
      <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27s1.36.09 2 .27c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8z" />
    </svg>
  );
}

/** 12345678 -> "11.8 MB" */
export function formatBytes(n: number): string {
  if (n < 1024 * 1024) return `${Math.max(0, Math.round(n / 1024))} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1).replace(/\.0$/, "")} MB`;
  return `${(n / 1024 / 1024 / 1024).toFixed(2)} GB`;
}
