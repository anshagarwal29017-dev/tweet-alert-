// Letters only (A–Z, a–z), from the browser's cryptographically secure random source.
const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';

function randomIndex(n) {
  const limit = 256 - (256 % n); // reject the tail so every letter is equally likely
  const byte = new Uint8Array(1);
  do crypto.getRandomValues(byte); while (byte[0] >= limit);
  return byte[0] % n;
}

export function generatePassword(length = 16) {
  const size = Math.min(64, Math.max(8, Math.floor(length) || 16));
  let out;
  do out = Array.from({ length: size }, () => LETTERS[randomIndex(LETTERS.length)]).join('');
  while (!/[a-z]/.test(out) || !/[A-Z]/.test(out));
  return out;
}
