export type Vdf = { [key: string]: string | Vdf };

type Token = { t: "str"; v: string } | { t: "open" } | { t: "close" };

function tokenize(text: string): Token[] {
  const out: Token[] = [];
  let i = 0;
  const n = text.length;
  while (i < n) {
    const c = text[i];
    if (c === " " || c === "\t" || c === "\r" || c === "\n") {
      i++;
    } else if (c === "/" && text[i + 1] === "/") {
      while (i < n && text[i] !== "\n") i++;
    } else if (c === "{") {
      out.push({ t: "open" });
      i++;
    } else if (c === "}") {
      out.push({ t: "close" });
      i++;
    } else if (c === '"') {
      i++;
      let v = "";
      let closed = false;
      while (i < n) {
        const d = text[i];
        if (d === "\\" && i + 1 < n) {
          const e = text[i + 1];
          v += e === "n" ? "\n" : e === "t" ? "\t" : e;
          i += 2;
        } else if (d === '"') {
          closed = true;
          i++;
          break;
        } else {
          v += d;
          i++;
        }
      }
      if (!closed) throw new Error("VDF: unterminated string");
      out.push({ t: "str", v });
    } else {
      // Unquoted token, tolerated.
      let v = "";
      while (i < n && !/[\s{}"]/.test(text.charAt(i))) v += text.charAt(i++);
      out.push({ t: "str", v });
    }
  }
  return out;
}

/** Parses Valve KeyValues text. Throws on unbalanced braces or truncated input. */
export function parseVdf(text: string): Vdf {
  const tokens = tokenize(text);
  let pos = 0;

  function block(top: boolean): Vdf {
    const obj: Vdf = {};
    for (;;) {
      const tok = tokens[pos++];
      if (!tok) {
        if (top) return obj;
        throw new Error("VDF: unbalanced braces");
      }
      if (tok.t === "close") {
        if (top) throw new Error("VDF: unbalanced braces");
        return obj;
      }
      if (tok.t === "open") throw new Error("VDF: unexpected {");
      const next = tokens[pos++];
      if (!next) throw new Error("VDF: key without value");
      if (next.t === "str") obj[tok.v] = next.v;
      else if (next.t === "open") obj[tok.v] = block(false);
      else throw new Error("VDF: unexpected }");
    }
  }

  return block(true);
}

/** Case-insensitive key path lookup. */
export function getCI(obj: Vdf | undefined, ...path: string[]): string | Vdf | undefined {
  let cur: string | Vdf | undefined = obj;
  for (const key of path) {
    if (cur === undefined || typeof cur === "string") return undefined;
    const want = key.toLowerCase();
    const found: string | undefined = Object.keys(cur).find((k) => k.toLowerCase() === want);
    cur = found === undefined ? undefined : cur[found];
  }
  return cur;
}
