import { io, type Socket } from 'socket.io-client';
import type { AppConfig, Quiz, QuizSummary, Report, ReportSummary } from '../shared/types';

export const adminKey = {
  get: () => localStorage.getItem('bw.adminKey') ?? '',
  set: (k: string) => localStorage.setItem('bw.adminKey', k),
  clear: () => localStorage.removeItem('bw.adminKey'),
};

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

async function req<T>(method: string, url: string, body?: unknown, contentType = 'application/json'): Promise<T> {
  const headers: Record<string, string> = { 'x-admin-key': adminKey.get() };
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
  login: (key: string) => req<{ ok: boolean }>('POST', '/api/login', { key }),
  quizzes: () => req<QuizSummary[]>('GET', '/api/quizzes'),
  quiz: (id: string) => req<Quiz>('GET', `/api/quizzes/${id}`),
  createQuiz: (q: Partial<Quiz>) => req<Quiz>('POST', '/api/quizzes', q),
  saveQuiz: (q: Quiz) => req<Quiz>('PUT', `/api/quizzes/${q.id}`, q),
  duplicateQuiz: (id: string) => req<Quiz>('POST', `/api/quizzes/${id}/duplicate`),
  deleteQuiz: (id: string) => req<void>('DELETE', `/api/quizzes/${id}`),
  reports: () => req<ReportSummary[]>('GET', '/api/reports'),
  report: (id: string) => req<Report>('GET', `/api/reports/${id}`),
  deleteReport: (id: string) => req<void>('DELETE', `/api/reports/${id}`),
  reportCsvUrl: (id: string) => `/api/reports/${id}/csv?key=${encodeURIComponent(adminKey.get())}`,
  upload: (file: File) => req<{ url: string }>('POST', '/api/uploads', file, file.type),
};

export function connect(asHost: boolean): Socket {
  return io({ auth: asHost ? { adminKey: adminKey.get() } : {}, transports: ['websocket', 'polling'] });
}

export function emitAck<T>(socket: Socket, event: string, payload: unknown): Promise<T> {
  return new Promise((resolve) => socket.emit(event, payload, (res: T) => resolve(res)));
}
