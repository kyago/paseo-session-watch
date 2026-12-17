export interface Segment {
  text: string;
  risky: boolean;
}

/** Every place `needles` (exact substrings from Haiku) occur in `command`. */
export function rangesOf(command: string, needles: readonly string[]): [number, number][] {
  const ranges: [number, number][] = [];
  for (const needle of needles) {
    if (!needle) continue;
    for (let at = command.indexOf(needle); at >= 0; at = command.indexOf(needle, at + needle.length)) {
      ranges.push([at, at + needle.length]);
    }
  }
  return ranges;
}

/** Splits `command` into plain and risky runs; `ranges` may overlap and come in any order. */
export function segments(command: string, ranges: [number, number][]): Segment[] {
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
