/**
 * Contact form submission helpers (FormSubmit.co).
 *
 * Kept free of React so the request shape and the interpretation of the
 * response can be tested directly.
 */

export const FORM_ENDPOINT = 'https://formsubmit.co/ajax/kenjisison2@gmail.com';

export interface ContactFields {
  name: string;
  email: string;
  message: string;
}

export interface ContactSubmission extends ContactFields {
  _subject: string;
}

/**
 * Trim the fields and build the request body, or return null if any field is
 * blank. (`required` on the inputs accepts a value of only spaces.)
 */
export function buildSubmission(fields: ContactFields): ContactSubmission | null {
  const name = fields.name.trim();
  const email = fields.email.trim();
  const message = fields.message.trim();
  if (!name || !email || !message) return null;

  // Subjects are a single line: collapse anything that is not.
  const subjectName = name.replace(/\s+/g, ' ');
  return { name, email, message, _subject: `Portfolio contact form — ${subjectName}` };
}

/**
 * Did FormSubmit accept the message?
 *
 * Its AJAX endpoint puts the outcome in the JSON body as a `success` field
 * (documented as the string "true"/"false"), so the status code alone is not
 * treated as proof of delivery. A boolean is accepted too. A body that cannot
 * be read, or has no `success` field, is treated as accepted, since the
 * request itself succeeded.
 */
export function isAccepted(body: unknown): boolean {
  if (body === null || typeof body !== 'object') return true;
  const success = (body as { success?: unknown }).success;
  if (success === undefined) return true;
  return success === true || String(success).toLowerCase() === 'true';
}

/** Short reason for the log when a submission is rejected. */
export function describeRejection(body: unknown): string {
  if (body !== null && typeof body === 'object') {
    const message = (body as { message?: unknown }).message;
    if (typeof message === 'string' && message.trim()) return message.trim().slice(0, 200);
  }
  return 'no reason given';
}
