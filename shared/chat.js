import { CHAT_MAX_CHARS } from './constants.js';

// Count Unicode code points, not UTF-16 units: a Chinese character or a simple emoji counts as one.
export const chatLength = (text) => Array.from(text).length;
export const normalizeChatText = text => text.replace(/[\u0000-\u001f\u007f-\u009f]/gu, '').trim();

/**
 * Characters a reader cannot see or that reorder the text around them: controls, line / paragraph separators, the
 * soft hyphen, zero-width space and non-joiner, LRM / RLM, bidi embeddings and overrides, the U+2060–U+206F format
 * block (isolates included), the BOM, and malformed Unicode. Nicknames strip the same set (server/net.js STRIP_RANGES)
 * but ZWJ (U+200D), which emoji sequences need, stays legal here (DESIGN §37.518).
 */
const HIDDEN = /[\u0000-\u001f\u007f-\u009f\u00ad\u200b\u200c\u200e\u200f\u2028-\u202e\u2060-\u206f\ufeff]|\p{Cs}/u;
/** At least one character a reader sees: not only spaces, joiners, combining marks or emoji tag characters. */
const VISIBLE = /[^\s\u200d\p{M}\u{e0000}-\u{e007f}]/u;

/** Single-line text a teammate can read; checked at both trust boundaries (client and lobby). */
export function validChatText(text) {
  return typeof text === 'string' && text.length <= CHAT_MAX_CHARS * 2
    && chatLength(text) <= CHAT_MAX_CHARS && !HIDDEN.test(text) && VISIBLE.test(text);
}
