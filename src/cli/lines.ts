// Streaming JSONL reader with bounded memory: a reusable 1 MB buffer per thread, lines classified by their
// first bytes, and lines nobody wants (tool outputs, file dumps: most of the bytes) skipped without copying.
import { openSync, readSync, closeSync } from "node:fs";

const CHUNK = 1 << 20;
const HEAD = 1536;
let buf: Buffer | null = null;

/**
 * Calls `want(head)` with the first bytes of each line (latin1, ≤1.5 KB). When it returns true the whole line
 * is decoded as UTF-8 and handed to `line`.
 */
export function eachLine(path: string, want: (head: string, length: number) => boolean, line: (text: string) => void) {
  let fd: number;
  try {
    fd = openSync(path, "r");
  } catch {
    return;
  }
  buf ??= Buffer.allocUnsafe(CHUNK);
  // a line that crosses chunk boundaries: either being kept (parts) or being skipped
  let parts: Buffer[] | null = null;
  let partLen = 0;
  let partHead = "";
  let skipping = false;
  try {
    for (;;) {
      const n = readSync(fd, buf, 0, CHUNK, null);
      if (n <= 0) break;
      const view = n === CHUNK ? buf : buf.subarray(0, n);
      let pos = 0;
      while (pos < n) {
        let nl = view.indexOf(10, pos);
        const end = nl < 0 || nl >= n ? n : nl;
        const complete = nl >= 0 && nl < n;
        if (skipping) {
          if (complete) skipping = false;
        } else if (parts) {
          if (partHead.length < HEAD) {
            // the line started near the end of the last chunk: finish reading its head before deciding
            partHead += buf.toString("latin1", pos, Math.min(end, pos + HEAD - partHead.length));
            if (!complete && partHead.length >= HEAD && !want(partHead, -1)) {
              parts = null;
              skipping = true;
              break;
            }
          }
          partLen += end - pos;
          if (complete) {
            // The final slice is consumed synchronously, before the next read reuses buf.
            if (want(partHead, partLen)) {
              parts.push(buf.subarray(pos, end));
              line(Buffer.concat(parts, partLen).toString("utf8"));
            }
            parts = null;
          } else parts.push(Buffer.from(buf.subarray(pos, end)));
        } else if (complete) {
          if (end - pos > 1) {
            const head = buf.toString("latin1", pos, Math.min(end, pos + HEAD));
            if (want(head, end - pos)) line(buf.toString("utf8", pos, end));
          }
        } else {
          // the line continues in the next chunk: decide now if it's worth keeping
          const head = buf.toString("latin1", pos, Math.min(end, pos + HEAD));
          if (end - pos >= HEAD && !want(head, -1)) skipping = true;
          else {
            parts = [Buffer.from(buf.subarray(pos, end))];
            partLen = end - pos;
            partHead = head;
          }
        }
        if (!complete) break;
        pos = nl + 1;
      }
    }
    if (parts && partLen > 1) {
      if (want(partHead, partLen)) line((parts.length === 1 ? parts[0] : Buffer.concat(parts, partLen)).toString("utf8"));
    }
  } finally {
    closeSync(fd);
  }
}
