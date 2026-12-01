/** Spots worth a second look before Haiku answers: shown at once, then replaced by Haiku's own. */
const RULES = [
  /\b(?:sudo|rm|rmdir|shred|dd|mkfs|chmod|chown|kill|pkill|killall|mv|truncate)\b[^;&|\n]*/g,
  /\bgit\s+(?:push\b[^;&|\n]*(?:-f\b|--force)[^;&|\n]*|reset\s+--hard[^;&|\n]*|clean\s+-\w*f[^;&|\n]*)/g,
  /\b(?:curl|wget)\b[^|;\n]*\|\s*(?:sudo\s+)?(?:sh|bash|zsh|python3?|node)\b/g,
  /(?:\bshutil\.rmtree|\bshutil\.move|\bos\.remove|\bos\.unlink|\bos\.rmdir|\bunlinkSync|\brmSync|\.unlink)\([^)\n]*\)/g,
  /[^>]>(?!>)\s*[^\s&;|]+/g,
];

export interface Segment {
  text: string;
  risky: boolean;
}

/** Splits `command` into plain and risky runs; `needles` are exact substrings (Haiku's), else the rules. */
export function segments(command: string, needles?: readonly string[]): Segment[] {
  const ranges: [number, number][] = [];
  if (needles) {
    for (const needle of needles) {
      if (!needle) continue;
      for (let at = command.indexOf(needle); at >= 0; at = command.indexOf(needle, at + needle.length)) {
        ranges.push([at, at + needle.length]);
      }
    }
  } else {
    for (const rule of RULES) {
      for (const match of command.matchAll(rule)) ranges.push([match.index, match.index + match[0].length]);
    }
  }
  ranges.sort((a, b) => a[0] - b[0]);
  const out: Segment[] = [];
  let at = 0;
  for (const [start, end] of ranges) {
    if (end <= at) continue;
    if (start > at) out.push({ text: command.slice(at, start), risky: false });
    out.push({ text: command.slice(Math.max(start, at), end), risky: true });
    at = end;
  }
  if (at < command.length) out.push({ text: command.slice(at), risky: false });
  return out;
}
