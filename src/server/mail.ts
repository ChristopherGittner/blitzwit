import nodemailer from 'nodemailer';
import type { SmtpSettings } from '../shared/types.js';

export type MailKind = 'verify' | 'reset' | 'test' | 'changeEmail' | 'approval';
type Lang = 'en' | 'de';

const TEXT: Record<Lang, Record<MailKind, { subject: string; intro: string; button: string; outro: string }>> = {
  en: {
    verify: {
      subject: 'Confirm your Blitzwit account',
      intro: 'Hi {name}! Tap the button to confirm your email address and start hosting quizzes.',
      button: 'Confirm email',
      outro: 'The link works for 24 hours. If you did not sign up, just ignore this email.',
    },
    changeEmail: {
      subject: 'Confirm your new email address',
      intro: 'Hi {name}! Tap the button to confirm this address for your Blitzwit account.',
      button: 'Confirm email',
      outro: 'The link works for 24 hours. If you did not ask for this, just ignore this email.',
    },
    reset: {
      subject: 'Reset your Blitzwit password',
      intro: 'Hi {name}! Someone (hopefully you) asked to reset your password.',
      button: 'Choose a new password',
      outro: 'The link works for 1 hour. If you did not ask for this, your password stays the same.',
    },
    approval: {
      subject: 'New Blitzwit account waiting for approval',
      intro: '{name} signed up and is waiting for your approval.',
      button: 'Review users',
      outro: 'You get this email because new accounts need an admin to approve them.',
    },
    test: {
      subject: 'Blitzwit test email',
      intro: 'It works! Your Blitzwit server can send emails.',
      button: 'Open Blitzwit',
      outro: '',
    },
  },
  de: {
    verify: {
      subject: 'Bestätige dein Blitzwit-Konto',
      intro: 'Hallo {name}! Tippe auf den Button, um deine E-Mail-Adresse zu bestätigen und Quizze zu hosten.',
      button: 'E-Mail bestätigen',
      outro: 'Der Link gilt 24 Stunden. Wenn du dich nicht angemeldet hast, ignoriere diese E-Mail einfach.',
    },
    changeEmail: {
      subject: 'Bestätige deine neue E-Mail-Adresse',
      intro: 'Hallo {name}! Tippe auf den Button, um diese Adresse für dein Blitzwit-Konto zu bestätigen.',
      button: 'E-Mail bestätigen',
      outro: 'Der Link gilt 24 Stunden. Wenn du das nicht angefordert hast, ignoriere diese E-Mail einfach.',
    },
    reset: {
      subject: 'Setze dein Blitzwit-Passwort zurück',
      intro: 'Hallo {name}! Jemand (hoffentlich du) möchte dein Passwort zurücksetzen.',
      button: 'Neues Passwort wählen',
      outro: 'Der Link gilt 1 Stunde. Wenn du das nicht angefordert hast, bleibt dein Passwort unverändert.',
    },
    approval: {
      subject: 'Neues Blitzwit-Konto wartet auf Freigabe',
      intro: '{name} hat sich registriert und wartet auf deine Freigabe.',
      button: 'Benutzer ansehen',
      outro: 'Du bekommst diese E-Mail, weil neue Konten von einem Admin freigegeben werden müssen.',
    },
    test: {
      subject: 'Blitzwit-Test-E-Mail',
      intro: 'Es klappt! Dein Blitzwit-Server kann E-Mails verschicken.',
      button: 'Blitzwit öffnen',
      outro: '',
    },
  },
};

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export function renderMail(kind: MailKind, lang: unknown, link: string, name: string) {
  const l: Lang = lang === 'de' ? 'de' : 'en';
  const t = TEXT[l][kind];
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
