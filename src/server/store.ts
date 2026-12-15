import { promises as fs } from 'node:fs';
import path from 'node:path';
import type { Challenge, Quiz, QuizSummary, Report, ReportSummary } from '../shared/types.js';

/** Simple JSON-file storage. One file per quiz / report, so a backup is a folder copy. */
export class Store {
  readonly quizDir: string;
  readonly reportDir: string;
  readonly uploadDir: string;
  readonly challengeDir: string;

  constructor(readonly dataDir: string) {
    this.challengeDir = path.join(dataDir, 'challenges');
    this.quizDir = path.join(dataDir, 'quizzes');
    this.reportDir = path.join(dataDir, 'reports');
    this.uploadDir = path.join(dataDir, 'uploads');
  }

  async init(): Promise<void> {
    await Promise.all([this.quizDir, this.reportDir, this.uploadDir, this.challengeDir].map((d) => fs.mkdir(d, { recursive: true })));
  }

  private static safeId(id: string): string {
    if (!/^[a-z0-9]{4,40}$/i.test(id)) throw new Error('Invalid id');
    return id;
  }

  private async readJson<T>(file: string): Promise<T | undefined> {
    try {
      return JSON.parse(await fs.readFile(file, 'utf8')) as T;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
      throw e;
    }
  }

  private async writeJson(file: string, data: unknown): Promise<void> {
    const tmp = `${file}.${process.pid}.tmp`;
    await fs.writeFile(tmp, JSON.stringify(data, null, 2));
    await fs.rename(tmp, file);
  }

  async listQuizzes(): Promise<QuizSummary[]> {
    const files = (await fs.readdir(this.quizDir)).filter((f) => f.endsWith('.json'));
    const quizzes = await Promise.all(files.map((f) => this.readJson<Quiz>(path.join(this.quizDir, f))));
    return quizzes
      .filter((q): q is Quiz => !!q)
      .map((q) => ({
        id: q.id,
        title: q.title,
        description: q.description,
        cover: q.cover,
        theme: q.theme ?? 'lagoon',
        questionCount: q.questions.length,
        updatedAt: q.updatedAt,
      }))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  getQuiz(id: string): Promise<Quiz | undefined> {
    return this.readJson<Quiz>(path.join(this.quizDir, `${Store.safeId(id)}.json`));
  }

  saveQuiz(quiz: Quiz): Promise<void> {
    return this.writeJson(path.join(this.quizDir, `${Store.safeId(quiz.id)}.json`), quiz);
  }

  async deleteQuiz(id: string): Promise<void> {
    await fs.rm(path.join(this.quizDir, `${Store.safeId(id)}.json`), { force: true });
  }

  async quizCount(): Promise<number> {
    return (await fs.readdir(this.quizDir)).filter((f) => f.endsWith('.json')).length;
  }

  saveReport(report: Report): Promise<void> {
    return this.writeJson(path.join(this.reportDir, `${Store.safeId(report.id)}.json`), report);
  }

  getReport(id: string): Promise<Report | undefined> {
    return this.readJson<Report>(path.join(this.reportDir, `${Store.safeId(id)}.json`));
  }

  async deleteReport(id: string): Promise<void> {
    await fs.rm(path.join(this.reportDir, `${Store.safeId(id)}.json`), { force: true });
  }

  saveChallenge(c: Challenge): Promise<void> {
    return this.writeJson(path.join(this.challengeDir, `${Store.safeId(c.id)}.json`), c);
  }

  getChallenge(id: string): Promise<Challenge | undefined> {
    return this.readJson<Challenge>(path.join(this.challengeDir, `${Store.safeId(id)}.json`));
  }

  async deleteChallenge(id: string): Promise<void> {
    await fs.rm(path.join(this.challengeDir, `${Store.safeId(id)}.json`), { force: true });
  }

  async listChallenges(): Promise<Challenge[]> {
    const files = (await fs.readdir(this.challengeDir)).filter((f) => f.endsWith('.json'));
    const all = await Promise.all(files.map((f) => this.readJson<Challenge>(path.join(this.challengeDir, f))));
    return all.filter((c): c is Challenge => !!c);
  }

  async listReports(): Promise<ReportSummary[]> {
    const files = (await fs.readdir(this.reportDir)).filter((f) => f.endsWith('.json'));
    const reports = await Promise.all(files.map((f) => this.readJson<Report>(path.join(this.reportDir, f))));
    return reports
      .filter((r): r is Report => !!r)
      .map((r) => ({
        id: r.id,
        kind: r.kind ?? 'live',
        deadline: r.deadline,
        quizTitle: r.quizTitle,
        playedAt: r.playedAt,
        playerCount: r.players.length,
        questionCount: r.questions.length,
      }))
      .sort((a, b) => b.playedAt.localeCompare(a.playedAt));
  }
}

/** CSV with a UTF-8 BOM and semicolons, which Excel opens correctly in both EN and DE locales. */
export function reportToCsv(r: Report): string {
  const esc = (v: string | number) => {
    const s = String(v);
    return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const header = ['Rank', 'Player', 'Team', 'Score', 'Correct'];
  r.questions.forEach((q, i) => {
    header.push(`Q${i + 1} ${q.text}`, `Q${i + 1} correct`, `Q${i + 1} points`, `Q${i + 1} seconds`);
  });
  const rows = r.players.map((p) => {
    const row: (string | number)[] = [p.rank, p.name, p.team == null ? '' : p.team + 1, p.score, p.answers.filter((a) => a.correct).length];
    for (const a of p.answers) {
      row.push(a.answer, a.correct ? 'yes' : 'no', a.points, a.timeMs == null ? '' : (a.timeMs / 1000).toFixed(2));
    }
    return row;
  });
  return '﻿' + [header, ...rows].map((row) => row.map(esc).join(';')).join('\r\n') + '\r\n';
}
