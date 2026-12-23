import { describe, test, expect } from 'vitest';
import { buildSubmission, describeRejection, isAccepted } from './contact';

describe('buildSubmission', () => {
  test('trims fields and adds a subject', () => {
    expect(buildSubmission({ name: '  Ada  ', email: ' ada@example.com ', message: '\n Hello \n' })).toEqual({
      name: 'Ada',
      email: 'ada@example.com',
      message: 'Hello',
      _subject: 'Portfolio contact form — Ada',
    });
  });

  test('rejects blank and whitespace-only fields', () => {
    expect(buildSubmission({ name: '', email: 'a@b.co', message: 'hi' })).toBeNull();
    expect(buildSubmission({ name: 'Ada', email: '   ', message: 'hi' })).toBeNull();
    expect(buildSubmission({ name: 'Ada', email: 'a@b.co', message: '\n\t ' })).toBeNull();
  });

  test('keeps the subject on one line', () => {
    const result = buildSubmission({ name: 'Ada\r\nBcc: someone@example.com', email: 'a@b.co', message: 'hi' });
    expect(result?._subject).toBe('Portfolio contact form — Ada Bcc: someone@example.com');
    expect(result?._subject).not.toMatch(/[\r\n]/);
  });

  test('preserves line breaks inside the message', () => {
    expect(buildSubmission({ name: 'Ada', email: 'a@b.co', message: 'line 1\nline 2' })?.message).toBe('line 1\nline 2');
  });
});

describe('isAccepted', () => {
  test('accepts FormSubmit success responses', () => {
    expect(isAccepted({ success: 'true', message: 'The form was submitted successfully.' })).toBe(true);
    expect(isAccepted({ success: true })).toBe(true);
  });

  test('rejects a response whose body reports failure', () => {
    expect(isAccepted({ success: 'false', message: 'This form needs Activation.' })).toBe(false);
    expect(isAccepted({ success: false })).toBe(false);
    expect(isAccepted({ success: 'False' })).toBe(false);
  });

  test('treats an unreadable or unexpected body as accepted', () => {
    expect(isAccepted(null)).toBe(true);
    expect(isAccepted('ok')).toBe(true);
    expect(isAccepted({})).toBe(true);
  });
});

describe('describeRejection', () => {
  test('uses the service message when there is one', () => {
    expect(describeRejection({ success: 'false', message: ' needs Activation ' })).toBe('needs Activation');
  });

  test('falls back when there is none', () => {
    expect(describeRejection({ success: 'false' })).toBe('no reason given');
    expect(describeRejection(null)).toBe('no reason given');
  });
});
