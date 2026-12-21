// Outgoing mail (Nodemailer). Two transports:
// - SMTP when SMTP_HOST is set in .env (real delivery; not tested here, needs an SMTP account).
// - Otherwise a local file outbox: each message is built by Nodemailer exactly as it would be sent
//   and written to OUTBOX_DIR (default data/outbox/) as an .eml file. That proves the message is built
//   and handed to the transport, not that it was delivered. data/ is git-ignored and never served.
import nodemailer from 'nodemailer';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export function createMailer({ smtp, outboxDir, from, to }) {
  const transport = smtp?.host
    ? nodemailer.createTransport({
        host: smtp.host,
        port: smtp.port || 587,
        secure: smtp.port === 465, // 465 = TLS from the start; 587/25 upgrade with STARTTLS
        auth: smtp.user ? { user: smtp.user, pass: smtp.pass } : undefined,
      })
    : nodemailer.createTransport({ streamTransport: true, buffer: true, newline: 'unix' });

  async function send(message) {
    const info = await transport.sendMail({ from, to, ...message });
    if (info.message) {
      // File outbox: <time>-<random>.eml, newest sorts last.
      fs.mkdirSync(outboxDir, { recursive: true });
      const name = `${new Date().toISOString().replace(/[:.]/g, '-')}-${crypto.randomBytes(4).toString('hex')}.eml`;
      fs.writeFileSync(path.join(outboxDir, name), info.message);
    }
    return info;
  }

  return { send, kind: smtp?.host ? 'smtp' : 'outbox', to, transport };
}
