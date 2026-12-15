import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as V from '../src/server/schemas.ts';
import { sanitizeQuiz } from '../src/shared/quiz.ts';
import { newQuestion } from '../src/shared/quiz.ts';

const ok = (schema: { safeParse: (v: unknown) => { success: boolean } }, v: unknown) => assert.equal(schema.safeParse(v).success, true, JSON.stringify(v));
const bad = (schema: { safeParse: (v: unknown) => { success: boolean } }, v: unknown) => assert.equal(schema.safeParse(v).success, false, JSON.stringify(v));

test('quiz schema accepts real quizzes and exports, rejects junk', () => {
  const quiz = sanitizeQuiz({ title: 'T', questions: [newQuestion('quiz'), newQuestion('pin'), newQuestion('brainstorm'), newQuestion('slide')] });
  ok(V.quizSchema, quiz);
  ok(V.quizSchema, { ...quiz, ownerId: 'x', readOnly: true, ownerName: 'Ann' }); // export with extra fields
  ok(V.quizSchema, {});
  bad(V.quizSchema, { title: 'x'.repeat(121) });
  bad(V.quizSchema, { questions: [{ type: 'nope' }] });
  bad(V.quizSchema, { questions: Array(201).fill({ type: 'quiz' }) });
  bad(V.quizSchema, { questions: [{ type: 'quiz', choices: Array(7).fill({ text: 'a' }) }] });
  bad(V.quizSchema, { questions: [{ type: 'quiz', timeLimit: 'soon' }] });
  bad(V.quizSchema, { questions: [{ type: 'quiz', timeLimit: Infinity }] });
  bad(V.quizSchema, { title: { $gt: '' } });
  const stripped = V.quizSchema.parse({ title: 'a', __proto__: { admin: true }, ownerId: 'evil' }) as Record<string, unknown>;
  assert.equal(stripped.ownerId, undefined, 'unknown fields are dropped');
});

test('media URLs: only uploads, samples and http(s)', () => {
  for (const u of ['', '/uploads/abc.png', '/samples/island.svg', 'https://example.com/a.jpg', 'http://x.y/z.png']) ok(V.mediaUrl, u);
  for (const u of ['javascript:alert(1)', 'data:text/html,<b>', '//evil.com/x.png', 'https://x.com/a.png") ; background:url(evil', "/uploads/a'b", 'vbscript:x', '/etc/passwd'])
    bad(V.mediaUrl, u);
});

test('auth payloads', () => {
  ok(V.loginSchema, { username: 'chris', password: 'secret' });
  bad(V.loginSchema, { username: ['chris'], password: 'x' });
  bad(V.loginSchema, { username: 'a', password: 'x'.repeat(201) });
  bad(V.registerSchema, { email: 'not-an-email', username: 'abc', password: 'password1' });
  bad(V.registerSchema, { email: 'a@b.de', username: 'abc', password: 'short' });
  ok(V.registerSchema, { email: 'a@b.de', username: 'abc', password: 'password1', fillMs: 3000 });
  bad(V.updateUserSchema, { role: 'superadmin' });
  bad(V.updateUserSchema, { approve: false });
  bad(V.settingsSchema, { smtp: null, emailSignup: true, signupDomains: [], requireApproval: false, passkeys: true, sso: [], publicUrl: 'javascript:alert(1)' });
});

test('socket payloads', () => {
  const S = V.socketSchemas;
  ok(S.playerAnswer, { questionIndex: 0, answer: { kind: 'choice', indices: [1] } });
  ok(S.playerAnswer, { questionIndex: 3, answer: { kind: 'point', x: 0.4, y: 0.6 } });
  bad(S.playerAnswer, { questionIndex: -1, answer: { kind: 'choice', indices: [1] } });
  bad(S.playerAnswer, { questionIndex: 0, answer: { kind: 'text', value: 'x'.repeat(301) } });
  bad(S.playerAnswer, { questionIndex: 0, answer: { kind: 'ideas', values: ['a', 'b', 'c', 'd'] } });
  bad(S.playerAnswer, { questionIndex: 0, answer: { kind: 'number', value: NaN } });
  bad(S.hostResume, { pin: '12345', hostToken: 'x' });
  ok(S.playerJoin, { pin: '123456', name: 'Pia', team: 1 });
  bad(S.playerJoin, { pin: '123456', name: 'x'.repeat(41) });
  bad(S.hostCreate, { quizId: '../etc', options: {} });
});
