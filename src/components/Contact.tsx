import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { log } from '../lib/logger';
import { useScrollReveal } from '../hooks/useScrollReveal';
import { FORM_ENDPOINT, buildSubmission, describeRejection, isAccepted } from '../lib/contact';
import '../styles/contact.css';

type Status = 'idle' | 'sending' | 'success' | 'invalid' | 'error';

/** How long a result message stays on screen before the form returns to idle. */
const STATUS_RESET_MS = 5000;

export function Contact() {
  const [ref, visible] = useScrollReveal<HTMLDivElement>();
  const [formData, setFormData] = useState({ name: '', email: '', message: '' });
  // Honeypot: hidden from people, filled in by form-spam bots.
  const [honeypot, setHoneypot] = useState('');
  const [status, setStatus] = useState<Status>('idle');
  const resetTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      if (resetTimer.current) clearTimeout(resetTimer.current);
    };
  }, []);

  /** Show a result, then go back to idle — replacing any earlier pending reset. */
  const showResult = (result: Status) => {
    if (!mounted.current) return;
    setStatus(result);
    if (resetTimer.current) clearTimeout(resetTimer.current);
    resetTimer.current = setTimeout(() => setStatus('idle'), STATUS_RESET_MS);
  };

  const update = (field: keyof typeof formData) =>
    (e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      const value = e.target.value;
      setFormData((prev) => ({ ...prev, [field]: value }));
    };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (status === 'sending') return;

    const submission = buildSubmission(formData);
    if (!submission) {
      log.warn('FORM', 'Validation failed — empty fields');
      showResult('invalid');
      return;
    }

    if (honeypot) {
      // Tell the bot it worked; send nothing.
      log.warn('FORM', 'Honeypot field was filled — submission discarded');
      setFormData({ name: '', email: '', message: '' });
      setHoneypot('');
      showResult('success');
      return;
    }

    // A result message from an earlier attempt must not reset the form to
    // idle (re-enabling the button) while this request is still in flight.
    if (resetTimer.current) {
      clearTimeout(resetTimer.current);
      resetTimer.current = null;
    }
    setStatus('sending');
    // No names or addresses in the log: the buffer is shown on the error screen.
    log.info('FORM', 'Submitting contact form');

    try {
      const response = await fetch(FORM_ENDPOINT, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Accept': 'application/json',
        },
        body: JSON.stringify(submission),
      });

      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }

      // FormSubmit's AJAX endpoint reports the outcome in the response body
      // (`success`), so a 2xx status on its own is not proof of delivery.
      const body: unknown = await response.json().catch(() => null);
      if (!isAccepted(body)) {
        throw new Error(`FormSubmit rejected the submission: ${describeRejection(body)}`);
      }

      log.info('FORM', 'Contact form submitted successfully ✓');
      if (mounted.current) setFormData({ name: '', email: '', message: '' });
      showResult('success');
    } catch (e) {
      log.error('FORM', 'Contact form submission failed', e);
      showResult('error');
    }
  };

  return (
    <section id="contact" className="contact-section" ref={ref}>
      <div className="container">
        <p className="section-label">Let's Connect</p>
        <h2 className="section-title">Get in touch</h2>

        <div className={`contact-layout ${visible ? 'visible' : ''}`}>
          <div className="contact-info">
            <p className="contact-info__text">
              Whether it's about data engineering, analytics, AI/ML, or just to say
              hello — I'd love to hear from you. Drop a message below and I'll get
              back to you soon.
            </p>

            <div className="contact-links">
              <a
                href="mailto:kenjisison2@gmail.com"
                className="contact-link"
              >
                <span className="contact-link__icon">@</span>
                <div>
                  <span className="contact-link__label">Email</span>
                  <span className="contact-link__value">kenjisison2@gmail.com</span>
                </div>
              </a>

              <a
                href="https://www.linkedin.com/in/kenji-sison/"
                target="_blank"
                rel="noopener noreferrer"
                className="contact-link"
              >
                <span className="contact-link__icon">in</span>
                <div>
                  <span className="contact-link__label">LinkedIn</span>
                  <span className="contact-link__value">/in/kenji-sison/</span>
                </div>
              </a>

              <a
                href="https://github.com/prosecutorpotato"
                target="_blank"
                rel="noopener noreferrer"
                className="contact-link"
              >
                <span className="contact-link__icon">⌥</span>
                <div>
                  <span className="contact-link__label">GitHub</span>
                  <span className="contact-link__value">/prosecutorpotato</span>
                </div>
              </a>
            </div>

            <div className="contact-location">
              <span className="contact-location__pin">◉</span>
              Adelaide, South Australia
            </div>
          </div>

          <form className="contact-form" onSubmit={handleSubmit}>
            {/* Honeypot — off-screen and skipped by keyboard and screen readers. */}
            <div className="contact-form__honeypot" aria-hidden="true">
              <label htmlFor="contact-hp">Leave this field empty</label>
              {/* Neutral id and ignore hints so password managers and autofill
                  don't fill it in for a real visitor. */}
              <input
                id="contact-hp"
                type="text"
                name="_honey"
                tabIndex={-1}
                autoComplete="off"
                data-1p-ignore
                data-lpignore="true"
                value={honeypot}
                onChange={(e) => setHoneypot(e.target.value)}
              />
            </div>

            <div className="contact-form__field">
              <label htmlFor="contact-name" className="contact-form__label">
                Name
              </label>
              <input
                id="contact-name"
                type="text"
                className="contact-form__input"
                value={formData.name}
                onChange={update('name')}
                placeholder="Your name"
                autoComplete="name"
                required
              />
            </div>

            <div className="contact-form__field">
              <label htmlFor="contact-email" className="contact-form__label">
                Email
              </label>
              <input
                id="contact-email"
                type="email"
                className="contact-form__input"
                value={formData.email}
                onChange={update('email')}
                placeholder="you@example.com"
                autoComplete="email"
                required
              />
            </div>

            <div className="contact-form__field">
              <label htmlFor="contact-message" className="contact-form__label">
                Message
              </label>
              <textarea
                id="contact-message"
                className="contact-form__input contact-form__textarea"
                value={formData.message}
                onChange={update('message')}
                placeholder="What would you like to talk about?"
                rows={5}
                required
              />
            </div>

            <button
              type="submit"
              className="contact-form__submit"
              disabled={status === 'sending'}
            >
              {status === 'sending' ? 'Sending…' : status === 'success' ? 'Sent ✓' : 'Send message'}
            </button>

            {/* Always in the DOM so screen readers announce the result when it appears. */}
            <div className="contact-form__status-region" role="status" aria-live="polite">
              {status === 'success' && (
                <p className="contact-form__status contact-form__status--success">
                  Message sent! I'll get back to you soon — or reach me directly at kenjisison2@gmail.com
                </p>
              )}
              {status === 'invalid' && (
                <p className="contact-form__status contact-form__status--error">
                  Please fill in your name, email and a message.
                </p>
              )}
              {status === 'error' && (
                <p className="contact-form__status contact-form__status--error">
                  Something went wrong. Please email me directly at kenjisison2@gmail.com
                </p>
              )}
            </div>
          </form>
        </div>
      </div>

      <footer className="contact-footer">
        <div className="container">
          <p className="contact-footer__text">
            Built with React, D3.js, and SQLite (sql.js). © {new Date().getFullYear()} Kenji Sison.
          </p>
        </div>
      </footer>
    </section>
  );
}