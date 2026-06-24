/**
 * SMTP mailer for password reset emails.
 * Uses nodemailer with webgo SMTP.
 */
import { createTransport, type Transporter } from 'nodemailer';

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

export async function sendPasswordResetEmail(toEmail: string, resetLink: string): Promise<boolean> {
  if (!isSmtpConfigured()) {
    console.error('SMTP not configured');
    return false;
  }
  try {
    const t = getTransporter();
    await t.sendMail({
      from: process.env.SMTP_FROM || 'Synapse <noreply@schaefer.zone>',
      to: toEmail,
      subject: '🧠 Synapse – Passwort zurücksetzen',
      text: `Hallo,\n\njemand hat ein Passwort-Reset für deinen Synapse-Account angefordert.\n\nKlicke auf diesen Link, um dein Passwort zurückzusetzen:\n${resetLink}\n\nDer Link ist 1 Stunde gültig.\n\nWenn du das nicht warst, ignoriere diese E-Mail.\n\n— Synapse`,
      html: `<h2>🧠 Synapse – Passwort zurücksetzen</h2><p>Hallo,</p><p>jemand hat ein Passwort-Reset für deinen Synapse-Account angefordert.</p><p><a href="${resetLink}" style="background:#7c9cff;color:#0a0c10;padding:10px 20px;border-radius:6px;text-decoration:none;font-weight:600;display:inline-block">Passwort zurücksetzen</a></p><p>oder kopiere diesen Link: ${resetLink}</p><p>Der Link ist 1 Stunde gültig.</p><p>Wenn du das nicht warst, ignoriere diese E-Mail.</p><hr><p style="color:#888;font-size:0.85em">— Synapse Memory API</p>`,
    });
    return true;
  } catch (e: any) {
    console.error('SMTP send failed:', e.message);
    return false;
  }
}
