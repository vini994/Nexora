const hiddenFormatting = /[\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF]/g;
const privateKey = /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g;
const knownCredential =
  /\b(?:gh[pousr]_[A-Za-z0-9_]{16,}|github_pat_[A-Za-z0-9_]{16,}|sk_(?:test|live)_[A-Za-z0-9]{12,}|AKIA[A-Z0-9]{16}|eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,})\b/g;
const labeledSecret =
  /\b(?:bearer\s+|(?:api[-_ ]?key|access[-_ ]?token|refresh[-_ ]?token|secret|password|x-amz-signature)\s*[:=]\s*)[A-Za-z0-9_./+=-]{4,}/gi;
const sensitiveField =
  /^(?:authorization|cookie|setcookie|oauthcode|codeverifier|password|passwordhash|token|accesstoken|refreshtoken|secret|clientsecret|apikey|encryptedcredentials|signature|webhooksecret|prompt|recordingurl|email)$/;

export function redactSensitiveText(value: string) {
  return value
    .replace(hiddenFormatting, '')
    .replace(privateKey, '[REDACTED]')
    .replace(knownCredential, '[REDACTED]')
    .replace(labeledSecret, '[REDACTED]');
}

export function redactSensitiveFields(value: unknown, depth = 0): unknown {
  if (depth > 12) return '[TRUNCATED]';
  if (typeof value === 'string') return redactSensitiveText(value);
  if (Array.isArray(value)) return value.map((item) => redactSensitiveFields(item, depth + 1));
  if (value && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype) {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([key, item]) => [
        key,
        sensitiveField.test(key.toLowerCase().replace(/[^a-z]/g, ''))
          ? '[REDACTED]'
          : redactSensitiveFields(item, depth + 1),
      ]),
    );
  }
  return value;
}
