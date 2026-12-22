/* eslint-disable no-control-regex */

// 7-bit OSC (\x1b] ... \x07 | \x1b\) and 8-bit C1 OSC (\x9d ... \x9c | \x07)
const OSC_7BIT_REGEX = /\x1b\][^\x07\x1b]*(?:\x07|\x1b\\|$)/g;
const OSC_8BIT_REGEX = /\x9d[^\x9c\x07]*(?:\x9c|\x07|$)/g;

// 7-bit CSI (\x1b[ ...) and 8-bit C1 CSI (\x9b ...)
const CSI_ALL_REGEX = /\x1b\[[\d;?]*[ -/]*[@-~]/g;
const CSI_C1_REGEX = /\x9b[\d;?]*[ -/]*[@-~]/g;

// Miscellaneous 2-byte ESC sequences and stray ESC
const MISC_ESC_REGEX = /\x1b[=><#%()][0-9A-Za-z]?|\x1b[78cDEMHNOPVWXZ\\]/g;
const STRAY_ESC_REGEX = /\x1b/g;

// C0 controls (excluding \t \x09, \n \x0a, \r \x0d), DEL (\x7f), and C1 controls (\u0080-\u009f)
const HARMFUL_CONTROL_CHARS_REGEX = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\u0080-\u009f]/g;

export interface SanitizeUiTextOptions {
  /** Convert newlines and carriage returns to spaces for single-line badges/labels. */
  singleLine?: boolean;
}

/**
 * Strips ANSI/OSC/CSI escape sequences, C1/C0 control bytes, DEL, and lone carriage
 * returns so untrusted strings cannot inject terminal escapes into Ink <Text> nodes.
 */
export function sanitizeUiText(
  text: string,
  options: SanitizeUiTextOptions = {}
): string {
  if (!text) return "";

  let cleaned = text
    .replace(OSC_7BIT_REGEX, "")
    .replace(OSC_8BIT_REGEX, "")
    .replace(CSI_ALL_REGEX, "")
    .replace(CSI_C1_REGEX, "")
    .replace(MISC_ESC_REGEX, "")
    .replace(STRAY_ESC_REGEX, "")
    .replace(HARMFUL_CONTROL_CHARS_REGEX, "");

  if (options.singleLine) {
    cleaned = cleaned.replace(/[\r\n]+/g, " ");
  } else {
    cleaned = cleaned.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  }

  return cleaned;
}
