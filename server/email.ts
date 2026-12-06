import nodemailer from 'nodemailer';
import { AppError } from './security.ts';
export const emailConfigured = () =>
  ['SMTP_HOST', 'SMTP_PORT', 'SMTP_USER', 'SMTP_PASS', 'EMAIL_FROM'].every((k) => !!process.env[k]);
export type EmailAdapter = { sendCode(to: string, code: string): Promise<void> };
export const emailAdapter: EmailAdapter = {
  async sendCode(to, code) {
    if (!emailConfigured())
      throw new AppError(503, 'Email retrieval is not configured.', 'EMAIL_UNAVAILABLE');
    const port = Number(process.env.SMTP_PORT);
    if (!Number.isInteger(port) || port < 1 || port > 65535)
      throw new AppError(503, 'Email retrieval is not configured.', 'EMAIL_UNAVAILABLE');
    const transport = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port,
      secure: port === 465,
      requireTLS: port !== 465,
      auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
      pool: false,
      connectionTimeout: 8000,
      greetingTimeout: 5000,
      socketTimeout: 10000,
      logger: false,
      debug: false,
    });
    try {
      await transport.sendMail({
        from: process.env.EMAIL_FROM,
        to,
        subject: 'Your TravelLikeASole code',
        text:
          'Your one-time TravelLikeASole code is ' +
          code +
          '. It expires in 10 minutes. Do not share it. If you did not request it, ignore this email.',
      });
    } finally {
      transport.close();
    }
  },
};
