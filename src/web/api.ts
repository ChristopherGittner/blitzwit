import { io, type Socket } from 'socket.io-client';
import { LOCAL_PREFIX, mapMedia, mediaUrls, MEDIA_NAME, sniffMedia } from '../shared/media';
import type { Lang } from '../shared/langs';
import { randomId } from '../shared/quiz';
import type {
  Answer,
  ApiTokenInfo,
  AppConfig,
  ContentReport,
  ContentReportReason,
  LegalPage,
  LegalSettings,
  LegalText,
  LimitSettings,
  StorageUsage,
  AiGenerateInput,
  AiSettings,
  AuthSettings,
  BankItem,
  Question,
  IdentityInfo,
  PasskeyInfo,
  ChallengeFeedback,
  ChallengeInfo,
  ChallengeStep,
  ChallengeSummary,
  Quiz,
  QuizSummary,
  Report,
  ReportSummary,
  Role,
  Soundtrack,
  SoundtrackList,
  SoundtrackSlot,
  MusicDefaults,
  User,
  OpenHostingSettings,
  SharingSettings,
  StatsPage,
  StatsRange,
  StatsReport,
  StatsSettings,
} from '../shared/types';
import { ApiError, req, session, type EditableQuiz } from './http';
import { download, isLocal, localApi } from './local';
import { packQuiz, quizFileName, unpackQuiz } from './quizfile';

export { ApiError, session, type EditableQuiz };

export type Login = { token: string; user: User };
/** Verify/reset links sign you in, unless the account still waits for an admin. */
export type MaybeLogin = Login | { awaitingApproval: true } | { ok: true };

let publicBase: Promise<string> | undefined;
/** Base for links shown to players (join URL, QR codes): the configured public address, else this page's origin. */
export function publicBaseUrl(): Promise<string> {
  publicBase ??= api
    .config()
    .then((c) => c.publicUrl || window.location.origin)
    .catch(() => window.location.origin);
  return publicBase;
}

const remote = {
  config: () => req<AppConfig>('GET', '/api/config'),
  setup: (username: string, password: string, displayName: string) =>
    req<Login>('POST', '/api/setup', { username, password, displayName }),
  login: (username: string, password: string) => req<Login>('POST', '/api/login', { username, password }),
  logout: () => req<void>('POST', '/api/logout'),
  register: (r: { email: string; username: string; password: string; displayName: string; lang: string; website: string; fillMs: number }) =>
    req<{ ok: true }>('POST', '/api/auth/register', r),
  resendVerification: (email: string, lang: string) => req<void>('POST', '/api/auth/resend', { email, lang }),
  verifyEmail: (token: string) => req<MaybeLogin>('POST', '/api/auth/verify-email', { token }),
  forgotPassword: (email: string, lang: string) => req<void>('POST', '/api/auth/forgot', { email, lang }),
  resetPassword: (token: string, password: string) => req<MaybeLogin>('POST', '/api/auth/reset', { token, password }),
  passkeyLoginOptions: () => req<{ flowId: string; options: unknown }>('POST', '/api/auth/passkey/options'),
  passkeyLogin: (flowId: string, response: unknown) => 
    req<Login & { needsRecoveryCodes: boolean }>('POST', '/api/auth/passkey/verify', { flowId, response }),
  recoveryLogin: (username: string, code: string) => req<Login>('POST', '/api/auth/recovery', { username, code }),
  recoveryCodesLeft: () => req<{ left: number }>('GET', '/api/me/recovery-codes'),
  createRecoveryCodes: () => req<{ codes: string[] }>('POST', '/api/me/recovery-codes'),
  confirmRecoveryCodes: () => req<void>('POST', '/api/me/recovery-codes/confirm'),
  ssoExchange: (code: string) => req<Login>('POST', '/api/auth/sso/exchange', { code }),
  setEmail: (email: string, lang: string) => req<User>('POST', '/api/me/email', { email, lang }),
  passkeys: () => req<PasskeyInfo[]>('GET', '/api/me/passkeys'),
  passkeyRegisterOptions: () => req<unknown>('POST', '/api/me/passkeys/options'),
  addPasskey: (response: unknown, name: string) => req<PasskeyInfo>('POST', '/api/me/passkeys', { response, name }),
  deletePasskey: (id: string) => req<void>('DELETE', `/api/me/passkeys/${encodeURIComponent(id)}`),
  identities: () => req<IdentityInfo[]>('GET', '/api/me/identities'),
  linkIdentity: (provider: string) => req<{ url: string }>('POST', `/api/me/identities/${provider}/link`),
  unlinkIdentity: (provider: string) => req<void>('DELETE', `/api/me/identities/${provider}`),
  adminSettings: () => req<AuthSettings>('GET', '/api/admin/settings'),
  saveAdminSettings: (s: AuthSettings) => req<AuthSettings>('PUT', '/api/admin/settings', s),
  testEmail: (to: string, lang: string) => req<{ ok: true }>('POST', '/api/admin/settings/test-email', { to, lang }),
  ssoCallbackUrl: () => req<{ url: string }>('GET', '/api/admin/sso-callback-url'),
  me: () => req<User>('GET', '/api/me'),
  updateMe: (patch: { displayName?: string; password?: string; currentPassword?: string }) =>
    req<{ user: User; token?: string }>('PATCH', '/api/me', patch),
  tokens: () => req<ApiTokenInfo[]>('GET', '/api/me/tokens'),
  createToken: (name: string) => req<{ token: string; info: ApiTokenInfo }>('POST', '/api/me/tokens', { name }),
  deleteToken: (id: string) => req<void>('DELETE', `/api/me/tokens/${id}`),
  users: () => req<User[]>('GET', '/api/users'),
  createUser: (u: { username: string; password: string; displayName: string; role: Role; email?: string }) => req<User>('POST', '/api/users', u),
  updateUser: (id: string, patch: { displayName?: string; role?: Role; disabled?: boolean; password?: string; email?: string; approve?: boolean; quotaMb?: number | null }) =>
    req<User>('PATCH', `/api/users/${id}`, patch),
  deleteUser: (id: string) => req<void>('DELETE', `/api/users/${id}`),
  quizzes: () => req<QuizSummary[]>('GET', '/api/quizzes'),
  quiz: (id: string) => req<EditableQuiz>('GET', `/api/quizzes/${id}`),
  shareQuiz: (q: Quiz, shared: boolean) => req<Quiz>('PUT', `/api/quizzes/${q.id}`, { ...q, shared }),
  createQuiz: (q: Partial<Quiz>) => req<Quiz>('POST', '/api/quizzes', q),
  saveQuiz: (q: Quiz) => req<Quiz>('PUT', `/api/quizzes/${q.id}`, q),
  duplicateQuiz: (id: string) => req<Quiz>('POST', `/api/quizzes/${id}/duplicate`),
  deleteQuiz: (id: string) => req<void>('DELETE', `/api/quizzes/${id}`),
  /** Download a quiz with its pictures and sounds as one file. */
  exportQuiz: async (id: string) => {
    const quiz = await req<Quiz>('GET', `/api/quizzes/${id}`);
    const media = new Map<string, Blob>();
    const names = new Map<string, string>();
    for (const url of mediaUrls(quiz).filter((u) => u.startsWith('/uploads/'))) {
      const res = await fetch(url);
      if (!res.ok) continue;
      const blob = await res.blob();
      const ext = sniffMedia(new Uint8Array(await blob.slice(0, 16).arrayBuffer()));
      if (!ext) continue;
      const own = url.slice('/uploads/'.length);
      const name = MEDIA_NAME.test(own) && own.endsWith(`.${ext}`) ? own : `${randomId(20)}.${ext}`;
      media.set(name, blob);
      names.set(url, LOCAL_PREFIX + name);
    }
    download(await packQuiz(mapMedia(quiz, (u) => names.get(u) ?? u), media), quizFileName(quiz.title));
  },
  importQuiz: async (file: File) => {
    const { quiz, media } = await unpackQuiz(file);
    const urls = new Map<string, string>();
    for (const [name, blob] of media) {
      const f = new File([blob], name, { type: blob.type });
      urls.set(LOCAL_PREFIX + name, (await (blob.type.startsWith('image/') ? remote.upload(f) : remote.uploadAudio(f))).url);
    }
    await remote.createQuiz(mapMedia(quiz, (u) => (u.startsWith(LOCAL_PREFIX) ? urls.get(u) : u)));
  },
  reports: () => req<ReportSummary[]>('GET', '/api/reports'),
  report: (id: string) => req<Report>('GET', `/api/reports/${id}`),
  deleteReport: (id: string) => req<void>('DELETE', `/api/reports/${id}`),
  /** Download via fetch so the token stays in a header (never in URLs, logs or history). */
  downloadReportCsv: async (id: string) => {
    const res = await fetch(`/api/reports/${id}/csv`, { headers: { authorization: `Bearer ${session.get()}` } });
    if (!res.ok) throw new ApiError(res.status, 'error.generic');
    const name = /filename="([^"]+)"/.exec(res.headers.get('content-disposition') ?? '')?.[1] ?? 'report.csv';
    download(await res.blob(), decodeURIComponent(name));
  },
  challenges: () => req<ChallengeSummary[]>('GET', '/api/challenges'),
  createChallenge: (quizId: string, deadline: string, _onProgress?: (share: number) => void) => req<{ id: string }>('POST', '/api/challenges', { quizId, deadline }),
  closeChallenge: (id: string) => req<void>('POST', `/api/challenges/${id}/close`),
  deleteChallenge: (id: string) => req<void>('DELETE', `/api/challenges/${id}`),
  challengeInfo: (id: string) => req<ChallengeInfo>('GET', `/api/play/challenge/${id}`),
  challengeJoin: (id: string, name: string, avatar: string) =>
    req<{ token: string; name: string }>('POST', `/api/play/challenge/${id}/join`, { name, avatar }),
  challengeStep: (id: string, token: string) => req<ChallengeStep>('POST', `/api/play/challenge/${id}/step`, { token }),
  challengeAnswer: (id: string, token: string, index: number, answer: Answer | null) =>
    req<ChallengeFeedback>('POST', `/api/play/challenge/${id}/answer`, { token, index, answer }),
  upload: (file: File) => req<{ url: string }>('POST', '/api/uploads', file, file.type),
  uploadAudio: (file: File) => req<{ url: string }>('POST', '/api/uploads/audio', file, file.type || audioTypeFromName(file.name)),
  bank: (q?: string, tag?: string) =>
    req<BankItem[]>('GET', `/api/bank?${new URLSearchParams({ ...(q ? { q } : {}), ...(tag ? { tag } : {}) })}`),
  addToBank: (question: Question, tags: string[]) => req<BankItem>('POST', '/api/bank', { question, tags }),
  setBankTags: (id: string, tags: string[]) => req<void>('PATCH', `/api/bank/${encodeURIComponent(id)}`, { tags }),
  deleteBankItem: (id: string) => req<void>('DELETE', `/api/bank/${encodeURIComponent(id)}`),
  storage: () => req<StorageUsage>('GET', '/api/me/storage'),
  limits: () => req<LimitSettings>('GET', '/api/admin/limits'),
  saveLimits: (l: LimitSettings) => req<LimitSettings>('PUT', '/api/admin/limits', l),
  adminStorage: () => req<{ disk: { db: number; uploads: number; music: number }; users: Record<string, { bytes: number; quizzes: number }> }>('GET', '/api/admin/storage'),
  cleanupStorage: () => req<{ files: number; bytes: number }>('POST', '/api/admin/storage/cleanup'),
  openHosting: () => req<{ settings: OpenHostingSettings; usedBytes: number }>('GET', '/api/admin/open-hosting'),
  saveOpenHosting: (s: OpenHostingSettings) => req<{ settings: OpenHostingSettings; usedBytes: number }>('PUT', '/api/admin/open-hosting', s),
  sharing: () => req<SharingSettings>('GET', '/api/admin/sharing'),
  saveSharing: (s: SharingSettings) => req<SharingSettings>('PUT', '/api/admin/sharing', s),
  stats: (days: StatsRange) => req<StatsReport>('GET', `/api/admin/stats?days=${days}`),
  statsSettings: () => req<StatsSettings>('GET', '/api/admin/stats-settings'),
  saveStatsSettings: (s: StatsSettings) => req<StatsSettings>('PUT', '/api/admin/stats-settings', s),
  stopReported: (id: string) => req<void>('POST', `/api/admin/content-reports/${encodeURIComponent(id)}/stop`),
  legal: (page: LegalPage) => req<LegalText>('GET', `/api/play/legal/${page}`),
  legalSettings: () => req<LegalSettings>('GET', '/api/admin/legal'),
  saveLegalSettings: (s: LegalSettings) => req<LegalSettings>('PUT', '/api/admin/legal', s),
  reportContent: (r: { pin?: string; challenge?: string; reason: ContentReportReason; details: string; contact: string; website?: string }) =>
    req<{ ok: true }>('POST', '/api/play/report', r),
  contentReports: () => req<ContentReport[]>('GET', '/api/admin/content-reports'),
  deleteContentReport: (id: string) => req<void>('DELETE', `/api/admin/content-reports/${encodeURIComponent(id)}`),
  deleteMe: (confirm: string, password?: string) => req<void>('DELETE', '/api/me', { confirm, password }),
  aiSettings: () => req<AiSettings>('GET', '/api/admin/ai'),
  saveAiSettings: (s: Omit<AiSettings, 'apiKeySet'>) => req<AiSettings>('PUT', '/api/admin/ai', s),
  generateQuiz: (input: AiGenerateInput) => req<Quiz>('POST', '/api/ai/generate', input),
  soundtracks: () => req<SoundtrackList>('GET', '/api/soundtracks'),
  saveMusicDefaults: (d: MusicDefaults) => req<SoundtrackList>('PUT', '/api/admin/music-defaults', d),
  uploadSoundtrack: (file: File, name: string, slot: SoundtrackSlot) =>
    req<Soundtrack>(
      'POST',
      `/api/admin/soundtracks?${new URLSearchParams({ name, slot })}`,
      file,
      file.type || audioTypeFromName(file.name),
    ),
  updateSoundtrack: (id: string, name: string, slot: SoundtrackSlot) =>
    req<Soundtrack>('PATCH', `/api/admin/soundtracks/${encodeURIComponent(id)}`, { name, slot }),
  deleteSoundtrack: (id: string) => req<void>('DELETE', `/api/admin/soundtracks/${encodeURIComponent(id)}`),
};

/** The server API. Without an account, the calls about quizzes, reports and media are answered by this computer (local.ts). */
export const api: typeof remote = new Proxy(remote, {
  get: (target, key) => (isLocal() && key in localApi ? localApi[key as keyof typeof localApi] : target[key as keyof typeof remote]),
});

let countsVisits: Promise<boolean> | undefined;
let langCounted = false;
/** For the anonymous totals: which page was opened and, once per page load, in which language. Sends nothing while they are off. */
export async function countVisit(lang: Lang, page?: StatsPage): Promise<void> {
  const withLang = !langCounted;
  langCounted = true;
  if (!withLang && !page) return;
  try {
    countsVisits ??= remote.config().then((c) => c.stats);
    // No login token: the count must not be tied to an account.
    if (await countsVisits) await req<void>('POST', '/api/play/visit', { page, ...(withLang ? { lang } : {}) }, undefined, '');
  } catch {
    /* only a count */
  }
}

export function connect(asHost: boolean): Socket {
  return io({ auth: asHost ? { token: session.get() } : {}, transports: ['websocket', 'polling'] });
}

export function emitAck<T>(socket: Socket, event: string, payload: unknown): Promise<T> {
  return new Promise((resolve) => socket.emit(event, payload, (res: T) => resolve(res)));
}

/** Some browsers leave File.type empty for audio; guess it from the extension. */
function audioTypeFromName(name: string): string {
  const ext = name.toLowerCase().split('.').pop() ?? '';
  const map: Record<string, string> = { mp3: 'audio/mpeg', ogg: 'audio/ogg', oga: 'audio/ogg', opus: 'audio/ogg', wav: 'audio/wav', flac: 'audio/flac', m4a: 'audio/mp4', aac: 'audio/mp4', webm: 'audio/webm' };
  return map[ext] ?? 'application/octet-stream';
}
