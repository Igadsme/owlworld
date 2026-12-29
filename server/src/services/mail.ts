import fs from 'node:fs';
import path from 'node:path';
import nodemailer from 'nodemailer';
import type { Config } from '../config';

export interface Mail {
  to: string;
  subject: string;
  text: string;
}

export interface Mailer {
  send: (mail: Mail) => Promise<void>;
}

/** SMTP when configured; otherwise every message lands in .data/mail so no provider is needed. */
export function createMailer(
  config: Config,
  outbox = process.env.MAIL_OUTBOX ?? '.data/mail',
): Mailer {
  if (config.smtpUrl) {
    const transport = nodemailer.createTransport(config.smtpUrl);
    return {
      send: async (mail) => {
        await transport.sendMail({ from: config.mailFrom, ...mail });
      },
    };
  }
  let sequence = 0;
  return {
    send: async (mail) => {
      fs.mkdirSync(outbox, { recursive: true });
      sequence += 1;
      const name = `${Date.now()}-${sequence}-${mail.to.replace(/[^a-z0-9.@-]/gi, '_')}.txt`;
      await fs.promises.writeFile(
        path.join(outbox, name),
        `To: ${mail.to}\nFrom: ${config.mailFrom}\nSubject: ${mail.subject}\n\n${mail.text}\n`,
        { mode: 0o600 },
      );
    },
  };
}
