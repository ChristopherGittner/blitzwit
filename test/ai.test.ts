import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createAi, extractJson, toQuiz } from '../src/server/ai.ts';
import { Store } from '../src/server/store.ts';
import { validateForPlay } from '../src/shared/quiz.ts';

async function mkStore() {
  const store = new Store(mkdtempSync(path.join(tmpdir(), 'bw-ai-')));
  await store.init();
  return store;
}

const blank = { choices: [], acceptedAnswers: [], estimateAnswer: 0, estimateUnit: '', timeLimit: 20 };
const SAMPLE = {
  title: 'Space',
  description: 'All about space',
  questions: [
    { ...blank, type: 'quiz' as const, text: 'Largest planet?', choices: [{ text: 'Jupiter', correct: true }, { text: 'Mars', correct: false }, { text: 'Venus', correct: false }, { text: 'Earth', correct: false }] },
    { ...blank, type: 'truefalse' as const, text: 'The Sun is a star.', choices: [{ text: 'false', correct: false }, { text: 'true', correct: true }] },
    { ...blank, type: 'order' as const, text: 'Order by distance from the Sun', choices: [{ text: 'Mercury', correct: false }, { text: 'Venus', correct: false }, { text: 'Earth', correct: false }] },
    { ...blank, type: 'estimate' as const, text: 'Distance Earth-Moon?', estimateAnswer: 384400, estimateUnit: 'km', timeLimit: 30 },
    { ...blank, type: 'typeanswer' as const, text: 'Our galaxy?', acceptedAnswers: ['Milky Way', ''] },
  ],
};

test('generated answers become a playable quiz', () => {
  const quiz = toQuiz(SAMPLE, ['quiz', 'truefalse', 'order', 'estimate', 'typeanswer']);
  assert.equal(quiz.title, 'Space');
  assert.equal(quiz.questions.length, 5);
  assert.deepEqual(validateForPlay(quiz), []);
  const [, tf, order, est, ta] = quiz.questions;
  assert.equal(tf.choices[0].text, 'true');
  assert.equal(tf.choices[0].correct, true);
  assert.ok(order.choices.every((c) => c.correct));
  assert.equal(est.estimate.answer, 384400);
  assert.equal(est.estimate.unit, 'km');
  assert.deepEqual(ta.accepted, ['Milky Way']);
});

test('types the host did not allow are dropped', () => {
  const quiz = toQuiz(SAMPLE, ['quiz']);
  assert.deepEqual(quiz.questions.map((q) => q.type), ['quiz']);
});

test('JSON is found inside chatty or fenced replies', () => {
  assert.deepEqual(extractJson('Sure!\n```json\n{"a":1}\n```'), { a: 1 });
  assert.deepEqual(extractJson('Here: {"a":{"b":2}} done'), { a: { b: 2 } });
  assert.throws(() => extractJson('no json here'), /ai\.err\.badOutput/);
  assert.throws(() => extractJson('{broken'), /ai\.err\.badOutput/);
});

test('settings keep the key secret and off by default', async () => {
  const ai = createAi(await mkStore());
  assert.equal(ai.ready(), false);
  await assert.rejects(ai.generate({ mode: 'topic', topic: 'x', count: 3, lang: 'en', types: ['quiz'], difficulty: 'easy' }), /ai\.err\.notConfigured/);
  const saved = ai.save({ provider: 'anthropic', model: '', baseUrl: '', apiKey: 'sk-secret' });
  assert.equal(saved.apiKey, '');
  assert.equal(saved.apiKeySet, true);
  assert.equal(ai.ready(), true);
  // Empty key keeps the stored one; "-" removes it.
  ai.save({ provider: 'anthropic', model: 'claude-sonnet-5-5', baseUrl: '' });
  assert.equal(ai.settings().apiKey, 'sk-secret');
  ai.save({ provider: 'anthropic', model: '', baseUrl: '', apiKey: '-' });
  assert.equal(ai.ready(), false);
  // A bad base URL is dropped.
  ai.save({ provider: 'openai', model: '', baseUrl: 'javascript:alert(1)' });
  assert.equal(ai.settings().baseUrl, '');
});

test('OpenAI-compatible endpoint: request shape and errors', async () => {
  let seen: { auth?: string; body?: { model: string; response_format: { type: string } } } = {};
  let mode: 'ok' | 'chatty' | 'auth' | 'nonsense' = 'ok';
  const srv = createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      seen = { auth: req.headers.authorization, body: JSON.parse(raw) };
      if (mode === 'auth') return void res.writeHead(401).end('{}');
      const content = mode === 'nonsense' ? '{"title":1}' : mode === 'chatty' ? `Here you go:\n${JSON.stringify(SAMPLE)}` : JSON.stringify(SAMPLE);
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ choices: [{ message: { content }, finish_reason: 'stop' }] }));
    });
  });
  await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r));
  const port = (srv.address() as AddressInfo).port;
  try {
    const ai = createAi(await mkStore());
    ai.save({ provider: 'openai', model: 'llama3', baseUrl: `http://127.0.0.1:${port}/v1/`, apiKey: 'k1' });
    const input = { mode: 'topic' as const, topic: 'Space', count: 5, lang: 'de' as const, types: ['quiz', 'truefalse'] as ('quiz' | 'truefalse')[], difficulty: 'easy' as const };
    const quiz = await ai.generate(input);
    assert.equal(quiz.questions.length, 2);
    assert.equal(seen.auth, 'Bearer k1');
    assert.equal(seen.body?.model, 'llama3');
    assert.equal(seen.body?.response_format.type, 'json_schema');
    mode = 'chatty';
    assert.equal((await ai.generate(input)).questions.length, 2);
    mode = 'nonsense';
    await assert.rejects(ai.generate(input), /ai\.err\.badOutput/);
    mode = 'auth';
    await assert.rejects(ai.generate(input), /ai\.err\.authFailed/);
  } finally {
    srv.close();
  }
});

test('Anthropic: structured output request with refusal fallback', async () => {
  let seen: { path?: string; key?: string; beta?: string; body?: Record<string, unknown> } = {};
  let stop = 'end_turn';
  const srv = createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      seen = { path: req.url, key: String(req.headers['x-api-key'] ?? req.headers.authorization), beta: String(req.headers['anthropic-beta'] ?? ''), body: JSON.parse(raw) };
      res.writeHead(200, { 'content-type': 'application/json' }).end(
        JSON.stringify({
          id: 'msg_1',
          type: 'message',
          role: 'assistant',
          model: 'claude-opus-5-5',
          content: [{ type: 'text', text: JSON.stringify(SAMPLE) }],
          stop_reason: stop,
          stop_details: null,
          usage: { input_tokens: 10, output_tokens: 10 },
        }),
      );
    });
  });
  await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r));
  const prev = process.env.ANTHROPIC_BASE_URL;
  process.env.ANTHROPIC_BASE_URL = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
  try {
    const ai = createAi(await mkStore());
    ai.save({ provider: 'anthropic', model: '', baseUrl: '', apiKey: 'sk-ant-test' });
    const input = { mode: 'text' as const, text: 'The Moon is about 384,400 km away from Earth.', count: 5, lang: 'en' as const, types: ['quiz', 'estimate'] as ('quiz' | 'estimate')[], difficulty: 'medium' as const };
    const quiz = await ai.generate(input);
    assert.deepEqual(quiz.questions.map((q) => q.type), ['quiz', 'estimate']);
    assert.match(seen.path ?? '', /^\/v1\/messages/);
    assert.match(seen.key ?? '', /^(Bearer )?sk-ant-test$/);
    assert.equal(seen.body?.model, 'claude-opus-5-5');
    assert.equal(seen.body?.fallbacks, 'default');
    assert.match(seen.beta ?? '', /server-side-fallback-2026-07-01/);
    const oc = seen.body?.output_config as { effort: string; format: { type: string } };
    assert.equal(oc.effort, 'medium');
    assert.equal(oc.format.type, 'json_schema');
    assert.match(JSON.stringify(seen.body?.messages), /<source>/);
    stop = 'refusal';
    await assert.rejects(ai.generate(input), /ai\.err\.refused/);
  } finally {
    if (prev === undefined) delete process.env.ANTHROPIC_BASE_URL;
    else process.env.ANTHROPIC_BASE_URL = prev;
    srv.close();
  }
});

test('AI_GENERATOR=off locks the generator', async () => {
  const store = await mkStore();
  createAi(store).save({ provider: 'anthropic', model: '', baseUrl: '', apiKey: 'sk-x' });
  const ai = createAi(store, { AI_GENERATOR: 'off' });
  assert.equal(ai.ready(), false);
  assert.equal(ai.masked().locked, true);
  assert.throws(() => ai.save({ provider: 'anthropic', model: '', baseUrl: '', apiKey: 'k' }), /ai\.err\.locked/);
});
