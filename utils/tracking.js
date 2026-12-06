const TOKEN_PATTERN = /^[A-Za-z0-9_-]{16,64}$/;

export function parseTrackingToken(value) {
  const text = String(value ?? "").trim();
  if (!text) return null;
  if (TOKEN_PATTERN.test(text)) return text;
  const match = /\/p\/([A-Za-z0-9_-]{16,64})(?:[/?#]|$)/.exec(text);
  return match ? match[1] : null;
}
