import type { Report } from './types.js';

/** CSV with a UTF-8 BOM and semicolons, which Excel opens correctly in both EN and DE locales. */
export function reportToCsv(r: Report): string {
  const esc = (v: string | number) => {
    let s = String(v);
    // Spreadsheet formula injection: a cell starting with = + - @ (or tab/CR) would run as a formula in Excel.
    if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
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
