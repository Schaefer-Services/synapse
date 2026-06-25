/**
 * SMTP mailer for password reset emails.
 * Uses nodemailer with webgo SMTP.
 * Supports multi-language emails via the i18n system.
 */
import { createTransport, type Transporter } from 'nodemailer';
import { t } from './i18n.js';

let transporter: Transporter | null = null;

export function isSmtpConfigured(): boolean {
  return !!(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS);
}

export function getTransporter(): Transporter {
  if (!transporter && isSmtpConfigured()) {
    transporter = createTransport({
      host: process.env.SMTP_HOST,
      port: parseInt(process.env.SMTP_PORT || '465', 10),
      secure: true,
      auth: {
        user: process.env.SMTP_USER,
        pass: process.env.SMTP_PASS,
      },
    });
  }
  return transporter!;
}

export async function sendPasswordResetEmail(toEmail: string, resetLink: string, lang: string = 'en'): Promise<boolean> {
  if (!isSmtpConfigured()) {
    console.error('SMTP not configured');
    return false;
  }
  try {
    const tr = getTransporter();
    const subject = t(lang, 'smtp.reset_subject');
    const textBody = t(lang, 'smtp.reset_body', { link: resetLink });
    const htmlBody = t(lang, 'smtp.reset_html', { link: resetLink }).replace(
      '{link}',
      `<a href="${resetLink}" style="background:#7c9cff;color:#0a0c10;padding:10px 20px;border-radius:6px;text-decoration:none;font-weight:600;display:inline-block">${t(lang, 'auth.reset_password')}</a>`
    );
    // Also add a plain-text link fallback
    const htmlWithFallback = htmlBody + `<p style="font-size:0.85em;color:#888">or copy: ${resetLink}</p><hr><p style="color:#888;font-size:0.85em">— Synapse Memory API</p>`;

    await tr.sendMail({
      from: process.env.SMTP_FROM || 'Synapse <noreply@schaefer.zone>',
      to: toEmail,
      subject,
      text: textBody,
      html: htmlWithFallback,
    });
    return true;
  } catch (e: any) {
    console.error('SMTP send failed:', e.message);
    return false;
  }
}
