process.env.NODE_ENV = 'test';
process.env.SESSION_SECRET ||= 'test-session-secret-that-is-long-enough-for-tests';
process.env.GOOGLE_FORM_LIST_TOKEN ||=
  'test-google-form-list-token-with-at-least-thirty-two-characters';
