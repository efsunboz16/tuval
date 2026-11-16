import nodemailer from 'nodemailer';

export interface Mail {
  to: string;
  subject: string;
  text: string;
  html: string;
}

/** The only way the API sends email. Production swaps the SMTP transport for Resend. */
export interface Mailer {
  send(mail: Mail): Promise<void>;
}

export function createSmtpMailer(smtpUrl: string, from: string): Mailer {
  const transport = nodemailer.createTransport(smtpUrl);

  return {
    async send(mail) {
      await transport.sendMail({ from, ...mail });
    },
  };
}
