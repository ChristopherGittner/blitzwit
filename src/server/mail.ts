import nodemailer from 'nodemailer';
import { isLang } from '../shared/langs.js';
import type { SmtpSettings } from '../shared/types.js';
import { MAIL_TEXTS, type MailKind } from './mailTexts.js';

export type { MailKind };



const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export function renderMail(kind: MailKind, lang: unknown, link: string, name: string) {
  const t = MAIL_TEXTS[isLang(lang) ? lang : 'en'][kind];
  const intro = t.intro.replace('{name}', name);
  const text = `${intro}\n\n${t.button}: ${link}\n\n${t.outro}`.trim();
  const html = `<!doctype html><html><body style="margin:0;background:#f4f1ff;font-family:Helvetica,Arial,sans-serif;color:#1f1b3a">
<div style="max-width:480px;margin:24px auto;background:#fff;border:3px solid #1f1b3a;border-radius:18px;padding:24px">
<p style="font-size:22px;font-weight:bold;margin:0 0 16px">⚡ Blitzwit</p>
<p style="font-size:16px;line-height:1.5">${esc(intro)}</p>
<p style="text-align:center;margin:24px 0"><a href="${esc(link)}" style="background:#ffd23f;color:#1f1b3a;border:3px solid #1f1b3a;border-radius:12px;padding:12px 20px;font-weight:bold;text-decoration:none;display:inline-block">${esc(t.button)}</a></p>
<p style="font-size:13px;color:#555;line-height:1.5">${esc(t.outro)}</p>
<p style="font-size:12px;color:#888;word-break:break-all">${esc(link)}</p>
</div></body></html>`;
  return { subject: t.subject, text, html };
}

export function smtpReady(smtp: SmtpSettings | null | undefined): smtp is SmtpSettings {
  return !!smtp && !!smtp.host && !!smtp.from;
}

export async function sendMail(smtp: SmtpSettings, to: string, mail: { subject: string; text: string; html: string }) {
  const transport = nodemailer.createTransport({
    host: smtp.host,
    port: smtp.port,
    secure: smtp.security === 'tls',
    requireTLS: smtp.security === 'starttls',
    ignoreTLS: smtp.security === 'none',
    auth: smtp.user ? { user: smtp.user, pass: smtp.password ?? '' } : undefined,
    connectionTimeout: 15_000,
    greetingTimeout: 15_000,
  });
  await transport.sendMail({ from: smtp.from, to, subject: mail.subject, text: mail.text, html: mail.html });
}
