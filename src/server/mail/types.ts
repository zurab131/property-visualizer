export interface MailMessage {
  to: string;
  subject: string;
  text: string;
  html: string;
}

/** Transactional email transport. Swappable per deployment (MAIL_PROVIDER). */
export interface MailProvider {
  readonly id: string;
  send(message: MailMessage): Promise<void>;
}
