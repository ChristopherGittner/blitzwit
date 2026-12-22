import type { Quiz } from '../shared/types';

/** The signed-in session token, kept in this browser only. */
export const session = {
  get: () => localStorage.getItem('bw.token') ?? '',
  set: (k: string) => localStorage.setItem('bw.token', k),
  clear: () => localStorage.removeItem('bw.token'),
};

export type EditableQuiz = Quiz & { readOnly?: boolean; ownerName?: string };
export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export async function req<T>(method: string, url: string, body?: unknown, contentType = 'application/json', token = session.get()): Promise<T> {
  const headers: Record<string, string> = {};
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
