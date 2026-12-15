import { io, type Socket } from 'socket.io-client';
import type {
  Answer,
  ApiTokenInfo,
  AppConfig,
  ChallengeFeedback,
  ChallengeInfo,
  ChallengeStep,
  ChallengeSummary,
  Quiz,
  QuizSummary,
  Report,
  ReportSummary,
  Role,
  User,
} from '../shared/types';

/** The signed-in session token, kept in this browser only. */
export const session = {
  get: () => localStorage.getItem('bw.token') ?? '',
  set: (k: string) => localStorage.setItem('bw.token', k),
  clear: () => localStorage.removeItem('bw.token'),
};

export type EditableQuiz = Quiz & { readOnly?: boolean; ownerName?: string };
type Login = { token: string; user: User };

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

async function req<T>(method: string, url: string, body?: unknown, contentType = 'application/json'): Promise<T> {
  const headers: Record<string, string> = {};
  const token = session.get();
  if (token) headers.authorization = `Bearer ${token}`;
  let payload: BodyInit | undefined;
  if (body instanceof Blob) {
    headers['content-type'] = contentType;
    payload = body;
  } else if (body !== undefined) {
    headers['content-type'] = 'application/json';
    payload = JSON.stringify(body);
  }
  const res = await fetch(url, { method, headers, body: payload });
  if (!res.ok) {
    let msg = 'error.generic';
    try {
      msg = (await res.json()).error ?? msg;
    } catch {
      /* ignore */
    }
    throw new ApiError(res.status, msg);
  }
  return res.status === 204 ? (undefined as T) : ((await res.json()) as T);
}

export const api = {
  config: () => req<AppConfig>('GET', '/api/config'),
  setup: (username: string, password: string, displayName: string) =>
    req<Login>('POST', '/api/setup', { username, password, displayName }),
  login: (username: string, password: string) => req<Login>('POST', '/api/login', { username, password }),
  logout: () => req<void>('POST', '/api/logout'),
  me: () => req<User>('GET', '/api/me'),
  updateMe: (patch: { displayName?: string; password?: string; currentPassword?: string }) =>
    req<{ user: User; token?: string }>('PATCH', '/api/me', patch),
  tokens: () => req<ApiTokenInfo[]>('GET', '/api/me/tokens'),
  createToken: (name: string) => req<{ token: string; info: ApiTokenInfo }>('POST', '/api/me/tokens', { name }),
  deleteToken: (id: string) => req<void>('DELETE', `/api/me/tokens/${id}`),
  users: () => req<User[]>('GET', '/api/users'),
  createUser: (u: { username: string; password: string; displayName: string; role: Role }) => req<User>('POST', '/api/users', u),
  updateUser: (id: string, patch: { displayName?: string; role?: Role; disabled?: boolean; password?: string }) =>
    req<User>('PATCH', `/api/users/${id}`, patch),
  deleteUser: (id: string) => req<void>('DELETE', `/api/users/${id}`),
  quizzes: () => req<QuizSummary[]>('GET', '/api/quizzes'),
  quiz: (id: string) => req<EditableQuiz>('GET', `/api/quizzes/${id}`),
  shareQuiz: (q: Quiz, shared: boolean) => req<Quiz>('PUT', `/api/quizzes/${q.id}`, { ...q, shared }),
  createQuiz: (q: Partial<Quiz>) => req<Quiz>('POST', '/api/quizzes', q),
  saveQuiz: (q: Quiz) => req<Quiz>('PUT', `/api/quizzes/${q.id}`, q),
  duplicateQuiz: (id: string) => req<Quiz>('POST', `/api/quizzes/${id}/duplicate`),
  deleteQuiz: (id: string) => req<void>('DELETE', `/api/quizzes/${id}`),
  reports: () => req<ReportSummary[]>('GET', '/api/reports'),
  report: (id: string) => req<Report>('GET', `/api/reports/${id}`),
  deleteReport: (id: string) => req<void>('DELETE', `/api/reports/${id}`),
  reportCsvUrl: (id: string) => `/api/reports/${id}/csv?token=${encodeURIComponent(session.get())}`,
  challenges: () => req<ChallengeSummary[]>('GET', '/api/challenges'),
  createChallenge: (quizId: string, deadline: string) => req<{ id: string }>('POST', '/api/challenges', { quizId, deadline }),
  closeChallenge: (id: string) => req<void>('POST', `/api/challenges/${id}/close`),
  deleteChallenge: (id: string) => req<void>('DELETE', `/api/challenges/${id}`),
  challengeInfo: (id: string) => req<ChallengeInfo>('GET', `/api/play/challenge/${id}`),
  challengeJoin: (id: string, name: string, avatar: string) =>
    req<{ token: string; name: string }>('POST', `/api/play/challenge/${id}/join`, { name, avatar }),
  challengeStep: (id: string, token: string) => req<ChallengeStep>('POST', `/api/play/challenge/${id}/step`, { token }),
  challengeAnswer: (id: string, token: string, index: number, answer: Answer | null) =>
    req<ChallengeFeedback>('POST', `/api/play/challenge/${id}/answer`, { token, index, answer }),
  upload: (file: File) => req<{ url: string }>('POST', '/api/uploads', file, file.type),
};

export function connect(asHost: boolean): Socket {
  return io({ auth: asHost ? { token: session.get() } : {}, transports: ['websocket', 'polling'] });
}

export function emitAck<T>(socket: Socket, event: string, payload: unknown): Promise<T> {
  return new Promise((resolve) => socket.emit(event, payload, (res: T) => resolve(res)));
}
