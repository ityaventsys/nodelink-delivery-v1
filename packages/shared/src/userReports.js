// Reporting the other person on an order (portal 0118). The customer app
// reports the rider; the rider app reports the customer (the sender, on an
// agent-made walk-in order). A report becomes a portal ticket in the
// `user_report` category. Never tell the reported person about it.

export const REPORT_REASONS = [
  { code: 'harassment', label: 'Harassment or abuse' },
  { code: 'threats_violence', label: 'Threats or violence' },
  { code: 'sexual_content', label: 'Sexual content or advances' },
  { code: 'hate_speech', label: 'Hate speech' },
  { code: 'fraud_scam', label: 'Fraud or scam' },
  { code: 'unsafe_behaviour', label: 'Unsafe behaviour (e.g. dangerous riding)' },
  { code: 'other', label: 'Something else' },
];

export const REPORT_NOTE_MIN = 10; // only when the reason is 'other'
export const REPORT_NOTE_MAX = 1000;

export const REPORT_THANKS = 'Thanks. NodeLink support will look into this.';

const REPORT_ERRORS = {
  not_your_order: "You can't report this order.",
  no_rider: 'No rider has taken this order yet.',
  bad_message: 'You can only report a message the other person sent.',
  note_required: `Tell us what happened (at least ${REPORT_NOTE_MIN} characters).`,
  note_too_long: `Keep it under ${REPORT_NOTE_MAX} characters.`,
  too_old: 'Reports must be made within 30 days of the order. Contact support.',
  too_many_reports: "You've sent a lot of reports today. Please contact support.",
};

/** What the reporter sees for an RPC error `hint`. */
export function reportErrorMessage(hint) {
  return REPORT_ERRORS[hint] || 'Could not send your report. Please try again.';
}

/** The local check before sending: null when the report can go. */
export function reportNoteProblem(reason, note) {
  const len = String(note || '').trim().length;
  if (len > REPORT_NOTE_MAX) return REPORT_ERRORS.note_too_long;
  if (reason === 'other' && len < REPORT_NOTE_MIN) return REPORT_ERRORS.note_required;
  return null;
}
