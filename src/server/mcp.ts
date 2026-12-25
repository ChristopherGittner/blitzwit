import type { Request, Response } from 'express';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { z } from 'zod';
import { sanitizeQuestion, sanitizeQuiz, validateForPlay } from '../shared/quiz.js';
import { QUESTION_TYPES, THEMES, type Quiz, type User } from '../shared/types.js';
import type { Challenges } from './challenge.js';
import { canEdit, canView, type Store } from './store.js';

const FORMAT_DOC = `Blitzwit quiz format (JSON).

Quiz: { title: string (max 120), description?: string, theme?: one of ${THEMES.join(', ')}, questions: Question[] }

Question (common fields):
  type: one of ${QUESTION_TYPES.join(', ')}
  text: string (max 300)          question text (slide: title)
  timeLimit?: seconds, 5-240       default 20
  points?: 0 | 1 | 2               0 = none, 1 = standard, 2 = double (scored types only)
  image?: URL                      required for pin and droppin
  imageEffect?: "none" | "reveal"  reveal = image unblurs during the question
  video?: { url: YouTube or MP4 URL, start: seconds, end: seconds (0 = to the end) }

Scored types:
  quiz        choices: [{ text, correct: boolean }] 2-6 items, at least one correct (several = multi-select)
  truefalse   choices: [{ text: "true", correct }, { text: "false", correct }]
  typeanswer  accepted: string[] (case and accent insensitive)
  slider      slider: { min, max, step, answer, tolerance }
  pin         image + pinArea: { x, y, r, aspect } relative 0..1 (circle around the correct spot; r relative to width; aspect = image width/height, default 1)
  order       choices: [{ text }] 2-6 items IN THE CORRECT ORDER (players get them shuffled)
  estimate    estimate: { answer: number, margin: number, unit?: string } (players type a number; within +/- margin scores, closer = more points)
  match       choices: [{ text, match }] 2-6 pairs (left = text, right = match; players get the right side shuffled)
  groups      groups: ["Mammal", "Reptile"] (2-3 names) + choices: [{ text, group: index into groups }] 2-8 items
  oddone      choices: [{ text, correct }] 3-6 items, exactly ONE correct = the odd one out
  audio       audio: { url: audio file URL, start, end } + choices like quiz ("What is this sound?")
  buzzer      accepted: string[] = answer key shown only to the host; players buzz in, the host judges (live games only)

Opinion types (no points):
  poll        choices: [{ text }]
  scale       scale: { steps: 2-10, minLabel, maxLabel }
  nps         (0-10 net promoter score, no extra fields)
  droppin     image (players drop a pin anywhere)
  wordcloud   (short text answers, max 40 chars)
  openended   (longer text answers, max 250 chars)
  brainstorm  maxIdeas: 1-3 (ideas are collected, then players vote)

Presenting:
  slide       text = title, body = paragraph text, optional image/video

Example:
{ "title": "Space basics", "theme": "galaxy", "questions": [
  { "type": "quiz", "text": "Largest planet?", "choices": [ {"text":"Jupiter","correct":true}, {"text":"Mars"}, {"text":"Venus"}, {"text":"Earth"} ] },
  { "type": "truefalse", "text": "The Sun is a star.", "choices": [ {"text":"true","correct":true}, {"text":"false"} ] },
  { "type": "typeanswer", "text": "Name of our galaxy?", "accepted": ["Milky Way", "Milchstraße"] },
  { "type": "slider", "text": "How many planets?", "slider": {"min":0,"max":20,"step":1,"answer":8,"tolerance":0} },
  { "type": "order", "text": "Order by distance from the Sun", "choices": [ {"text":"Mercury"}, {"text":"Venus"}, {"text":"Earth"} ] },
  { "type": "poll", "text": "Would you fly to Mars?", "choices": [ {"text":"Yes"}, {"text":"No"} ] }
] }`;

const json = (data: unknown) => ({ content: [{ type: 'text' as const, text: JSON.stringify(data, null, 2) }] });
const fail = (msg: string) => ({ content: [{ type: 'text' as const, text: msg }], isError: true });
const SHARING_OFF = 'Sharing quizzes is turned off on this server. Leave out "shared".';

function buildServer(user: User, store: Store, challenges: Challenges, baseUrl: string, assertQuizRoom: (user: User) => void): McpServer {
  const server = new McpServer(
    { name: 'blitzwit', version: '0.2.0' },
    {
      instructions:
        'Blitzwit is a live quiz game. Use these tools to create and manage quizzes for the signed-in host. ' +
        'Call get_quiz_format first to learn the JSON format. After creating a quiz, check the returned "problems" list ' +
        'and fix them with update_quiz so the quiz can be hosted.',
    },
  );

  const editable = (id: string): Quiz | string => {
    const q = store.getQuiz(id);
    if (!q || !canView(user, q.ownerId, q.shared)) return `Quiz ${id} not found.`;
    if (!canEdit(user, q.ownerId)) return `You can't change quiz ${id} (it belongs to someone else). Duplicate it first.`;
    return q;
  };
  const summary = (q: Quiz) => ({
    id: q.id,
    title: q.title,
    questionCount: q.questions.length,
    problems: validateForPlay(q).map((p) => ({ question: p.index + 1, problem: p.problem })),
    editUrl: `${baseUrl}/#/edit/${q.id}`,
  });

  server.registerTool(
    'get_quiz_format',
    { title: 'Quiz format', description: 'Describes the JSON format for quizzes and every question type, with an example.' },
    async () => ({ content: [{ type: 'text', text: FORMAT_DOC }] }),
  );

  server.registerTool(
    'list_quizzes',
    { title: 'List quizzes', description: 'Lists quizzes you own, quizzes shared with all hosts, and (for admins) all quizzes.', annotations: { readOnlyHint: true } },
    async () => json(store.listQuizzes(user)),
  );

  server.registerTool(
    'get_quiz',
    { title: 'Get quiz', description: 'Returns a full quiz with all questions.', inputSchema: { id: z.string() }, annotations: { readOnlyHint: true } },
    async ({ id }) => {
      const q = store.getQuiz(id);
      if (!q || !canView(user, q.ownerId, q.shared)) return fail(`Quiz ${id} not found.`);
      return json(q);
    },
  );

  server.registerTool(
    'create_quiz',
    {
      title: 'Create quiz',
      description: 'Creates a new quiz owned by you. See get_quiz_format for the structure. Returns the id and any problems to fix before hosting.',
      inputSchema: {
        title: z.string().max(120),
        description: z.string().max(500).optional(),
        theme: z.enum(THEMES as [string, ...string[]]).optional(),
        questions: z.array(z.record(z.string(), z.unknown())).max(200),
        shared: z.boolean().optional().describe('Share with all hosts on this server'),
      },
    },
    async (args) => {
      if (args.shared && !store.sharingEnabled()) return fail(SHARING_OFF);
      try {
        assertQuizRoom(user);
      } catch {
        return fail('You have reached the maximum number of quizzes on this server. Delete some first.');
      }
      const quiz = { ...sanitizeQuiz(args), ownerId: user.id, shared: args.shared === true };
      store.saveQuiz(quiz);
      return json(summary(quiz));
    },
  );

  server.registerTool(
    'update_quiz',
    {
      title: 'Update quiz',
      description: 'Replaces title, description, theme and/or the full question list of a quiz you own. Omitted fields stay unchanged.',
      inputSchema: {
        id: z.string(),
        title: z.string().max(120).optional(),
        description: z.string().max(500).optional(),
        theme: z.enum(THEMES as [string, ...string[]]).optional(),
        questions: z.array(z.record(z.string(), z.unknown())).max(200).optional(),
        shared: z.boolean().optional(),
      },
    },
    async ({ id, shared, ...patch }) => {
      const existing = editable(id);
      if (typeof existing === 'string') return fail(existing);
      if (shared && !store.sharingEnabled()) return fail(SHARING_OFF);
      const merged = Object.fromEntries(Object.entries({ ...existing, ...patch }).filter(([, v]) => v !== undefined));
      const quiz = { ...sanitizeQuiz(merged, existing), ownerId: existing.ownerId, shared: shared ?? existing.shared };
      store.saveQuiz(quiz);
      return json(summary(quiz));
    },
  );

  server.registerTool(
    'add_questions',
    {
      title: 'Add questions',
      description: 'Appends questions to a quiz you own (or inserts them at a 0-based position).',
      inputSchema: {
        id: z.string(),
        questions: z.array(z.record(z.string(), z.unknown())).min(1).max(100),
        position: z.number().int().min(0).optional(),
      },
    },
    async ({ id, questions, position }) => {
      const existing = editable(id);
      if (typeof existing === 'string') return fail(existing);
      const list = [...existing.questions];
      list.splice(position ?? list.length, 0, ...questions.map(sanitizeQuestion));
      const quiz = { ...sanitizeQuiz({ ...existing, questions: list }, existing), ownerId: existing.ownerId, shared: existing.shared };
      store.saveQuiz(quiz);
      return json(summary(quiz));
    },
  );

  server.registerTool(
    'delete_quiz',
    { title: 'Delete quiz', description: 'Deletes a quiz you own. This cannot be undone.', inputSchema: { id: z.string() }, annotations: { destructiveHint: true } },
    async ({ id }) => {
      const existing = editable(id);
      if (typeof existing === 'string') return fail(existing);
      store.deleteQuiz(id);
      return json({ deleted: id });
    },
  );

  server.registerTool(
    'list_reports',
    { title: 'List reports', description: 'Lists results of finished live games and self-paced challenges.', annotations: { readOnlyHint: true } },
    async () => json(store.listReports(user)),
  );

  server.registerTool(
    'get_report',
    { title: 'Get report', description: 'Returns per-player and per-question results of a game.', inputSchema: { id: z.string() }, annotations: { readOnlyHint: true } },
    async ({ id }) => {
      const r = store.getReport(id);
      if (!r || !canEdit(user, r.ownerId)) return fail(`Report ${id} not found.`);
      return json(r);
    },
  );

  server.registerTool(
    'create_challenge',
    {
      title: 'Create self-paced challenge',
      description: 'Creates a link players can use to play a quiz at their own pace until the deadline.',
      inputSchema: { quizId: z.string(), deadline: z.string().describe('ISO 8601 date-time in the future') },
    },
    async ({ quizId, deadline }) => {
      const q = store.getQuiz(quizId);
      if (!q || !canView(user, q.ownerId, q.shared)) return fail(`Quiz ${quizId} not found.`);
      if (validateForPlay(q).length) return fail('The quiz has problems; fix them first (see get_quiz / update_quiz).');
      const d = new Date(deadline);
      if (Number.isNaN(d.getTime()) || d.getTime() < Date.now() + 60_000) return fail('Deadline must be in the future.');
      const c = await challenges.create(q, d, {}, user.id);
      return json({ id: c.id, link: `${baseUrl}/#/c/${c.id}`, deadline: c.deadline });
    },
  );

  server.registerPrompt(
    'generate_quiz',
    {
      title: 'Generate a quiz',
      description: 'Write a Blitzwit quiz about a topic or a pasted text and save it with create_quiz.',
      argsSchema: {
        topic: z.string().max(20000).describe('A topic, or a text to quiz on'),
        count: z.string().max(3).optional().describe('Number of questions (default 10)'),
        language: z.string().max(20).optional().describe('Language of the quiz, e.g. English or German'),
      },
    },
    ({ topic, count, language }) => ({
      messages: [
        {
          role: 'user',
          content: {
            type: 'text',
            text:
              `Create a Blitzwit quiz with ${Number(count) > 0 ? Math.min(Number(count), 50) : 10} questions in ${language || 'English'}.\n` +
              'First call get_quiz_format. Use mostly "quiz" questions (4 choices, one correct) and mix in truefalse, order, estimate or typeanswer where they fit. ' +
              'Keep questions short, every fact correct and unambiguous. Then save it with create_quiz, fix any returned problems with update_quiz, and give me the edit link.\n\n' +
              `Topic or source text:\n${topic}`,
          },
        },
      ],
    }),
  );

  return server;
}

/** Stateless Streamable HTTP MCP endpoint. Auth: "Authorization: Bearer <API token>". */
export function mcpHandler(
  store: Store,
  challenges: Challenges,
  publicUrl: () => string | undefined = () => undefined,
  assertQuizRoom: (user: User) => void = () => undefined,
) {
  return async (req: Request, res: Response) => {
    const auth = req.header('authorization') ?? '';
    const user = store.userForToken(auth.replace(/^Bearer\s+/i, ''));
    if (!user) {
      res.status(401).json({ jsonrpc: '2.0', error: { code: -32001, message: 'Unauthorized: use an API token from your Blitzwit account page' }, id: null });
      return;
    }
    if (req.method !== 'POST') {
      res.status(405).json({ jsonrpc: '2.0', error: { code: -32000, message: 'Method not allowed' }, id: null });
      return;
    }
    const baseUrl = publicUrl() ?? `${req.protocol}://${req.get('host')}`;
    const server = buildServer(user, store, challenges, baseUrl, assertQuizRoom);
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    res.on('close', () => {
      void transport.close();
      void server.close();
    });
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  };
}
