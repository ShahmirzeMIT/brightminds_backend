import nodemailer from 'nodemailer';
import { env } from './env';
import { logger } from './logger';

export interface Mail { to: string | string[]; subject: string; text: string; html?: string }

export const mailEnabled = !!(env.SMTP_USER && env.SMTP_PASS);

const transport = mailEnabled
  ? nodemailer.createTransport({
    host: env.SMTP_HOST,
    port: env.SMTP_PORT,
    secure: env.SMTP_PORT === 465,
    auth: { user: env.SMTP_USER, pass: env.SMTP_PASS!.replace(/\s/g, '') }, // App Passwords are shown with spaces
  })
  : null;

// A placeholder From (still the example address) falls back to the authenticated account.
const from = env.SMTP_FROM && !env.SMTP_FROM.includes('your-school@') ? env.SMTP_FROM : `BrightMinds <${env.SMTP_USER}>`;

/** Sends one email. Without SMTP settings it only logs, so development works offline. */
export async function sendMail(mail: Mail) {
  if (!transport) {
    logger.info({ to: mail.to, subject: mail.subject }, 'email (SMTP not configured, not sent)');
    return { sent: false as const };
  }
  const info = await transport.sendMail({ from, ...mail });
  return { sent: true as const, messageId: info.messageId };
}

/** Checks login to the SMTP server without sending anything. */
export const verifyMailer = () => transport?.verify() ?? Promise.resolve(false);
