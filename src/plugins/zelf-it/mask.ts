/**
 * Runs of characters that look like keys are masked before a line goes to WhatsApp. An agent
 * can paste a secret into a result without meaning to; a group is no place for one.
 *
 * It errs on the side of masking: a long random looking run is hidden even when it was
 * harmless. What is hidden is never kept anywhere.
 */

export const MASK = "[hidden: looked like a key]";

const KNOWN: RegExp[] = [
  /\bsk-[A-Za-z0-9_-]{16,}/g, // model providers
  /\bgh[pousr]_[A-Za-z0-9]{20,}/g, // GitHub
  /\bgithub_pat_[A-Za-z0-9_]{20,}/g,
  /\bAKIA[0-9A-Z]{16}\b/g, // AWS
  /\bxox[abprs]-[A-Za-z0-9-]{10,}/g, // Slack
  /\btc_[a-f0-9]{24,}/g, // Zelfred's own read keys
  /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g, // JWT
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g,
];

/** A run of 32 or more key characters with at least 6 letters and 6 digits in it. */
const LONG_RUN = /[A-Za-z0-9+/_=-]{32,}/g;
const looksRandom = (run: string) => (run.match(/[0-9]/g)?.length ?? 0) >= 6 && (run.match(/[A-Za-z]/g)?.length ?? 0) >= 6;

/** A web address. Inside one, "/" separates pieces, so each piece is looked at on its own and the rest of the link survives. */
const URL_RE = /https?:\/\/[^\s<>"']+/g;
/**
 * A link's scheme, its user and password if it carries them (`https://user:pass@host`), and
 * its host. The host is public by nature (anyone can look a name up), so it is never hidden.
 * A password before the @ is always hidden, however short; a user name is checked like any piece.
 */
const AUTHORITY = /^(https?:\/\/)([^/?#\s]*)/;
/** `user:password@` after a `://` that is not at the start of a link, with the password not yet hidden. */
const INNER_LOGIN = /(?<=.)(:\/\/[^\s/?#@:]*):(?!\[hidden)([^\s/?#@]+)@/g;
const URL_PIECE = /[A-Za-z0-9+_-]{32,}/g;

/** The text with every key-like run hidden, and how many runs were hidden. */
export function masked(text: string): { text: string; hidden: number } {
  let hidden = 0;
  const hide = () => (hidden++, MASK);
  const runs = (t: string, re: RegExp) => t.replace(re, (run) => (looksRandom(run) ? hide() : run));
  let out = text;
  for (const re of KNOWN) out = out.replace(re, hide);
  // Addresses first, piece by piece; then everything between them.
  let at = 0;
  let done = "";
  for (const m of out.matchAll(URL_RE)) {
    const [whole, scheme, authority] = AUTHORITY.exec(m[0])!;
    const atSign = authority.lastIndexOf("@");
    let head = scheme + authority;
    if (atSign >= 0) {
      const [user, ...pass] = authority.slice(0, atSign).split(":");
      head = scheme + runs(user, URL_PIECE) + (pass.length ? `:${pass.join(":") ? hide() : ""}` : "") + authority.slice(atSign);
    }
    done += runs(out.slice(at, m.index), LONG_RUN) + head + runs(m[0].slice(whole.length), URL_PIECE);
    at = m.index + m[0].length;
  }
  // A login inside a link that sits in another link's address (?next=https://user:pass@host).
  done = (done + runs(out.slice(at), LONG_RUN)).replace(INNER_LOGIN, (_, before: string) => `${before}:${hide()}@`);
  return { text: done, hidden };
}

export const mask = (text: string): string => masked(text).text;
