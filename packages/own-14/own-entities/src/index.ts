// Copyright (c) 2026 onelpawarai. All rights reserved.

/**
 * `@zyraxon-ai/own-entities` — HTML/XML entity encoding and decoding.
 *
 * Includes the HTML 4 named entity set plus the commonly used HTML5 additions,
 * numeric references with Windows-1252 fixups, strict/attribute decoding modes
 * and an incremental decoder that is safe across chunk boundaries.
 */

const NAMED: Record<string, string> = {
  "quot": "\"", "amp": "&", "apos": "'", "lt": "<",
  "gt": ">", "nbsp": " ", "iexcl": "¡", "cent": "¢",
  "pound": "£", "curren": "¤", "yen": "¥", "brvbar": "¦",
  "sect": "§", "uml": "¨", "copy": "©", "ordf": "ª",
  "laquo": "«", "not": "¬", "shy": "­", "reg": "®",
  "macr": "¯", "deg": "°", "plusmn": "±", "sup2": "²",
  "sup3": "³", "acute": "´", "micro": "µ", "para": "¶",
  "middot": "·", "cedil": "¸", "sup1": "¹", "ordm": "º",
  "raquo": "»", "frac14": "¼", "frac12": "½", "frac34": "¾",
  "iquest": "¿", "Agrave": "À", "Aacute": "Á", "Acirc": "Â",
  "Atilde": "Ã", "Auml": "Ä", "Aring": "Å", "AElig": "Æ",
  "Ccedil": "Ç", "Egrave": "È", "Eacute": "É", "Ecirc": "Ê",
  "Euml": "Ë", "Igrave": "Ì", "Iacute": "Í", "Icirc": "Î",
  "Iuml": "Ï", "ETH": "Ð", "Ntilde": "Ñ", "Ograve": "Ò",
  "Oacute": "Ó", "Ocirc": "Ô", "Otilde": "Õ", "Ouml": "Ö",
  "times": "×", "Oslash": "Ø", "Ugrave": "Ù", "Uacute": "Ú",
  "Ucirc": "Û", "Uuml": "Ü", "Yacute": "Ý", "THORN": "Þ",
  "szlig": "ß", "agrave": "à", "aacute": "á", "acirc": "â",
  "atilde": "ã", "auml": "ä", "aring": "å", "aelig": "æ",
  "ccedil": "ç", "egrave": "è", "eacute": "é", "ecirc": "ê",
  "euml": "ë", "igrave": "ì", "iacute": "í", "icirc": "î",
  "iuml": "ï", "eth": "ð", "ntilde": "ñ", "ograve": "ò",
  "oacute": "ó", "ocirc": "ô", "otilde": "õ", "ouml": "ö",
  "divide": "÷", "oslash": "ø", "ugrave": "ù", "uacute": "ú",
  "ucirc": "û", "uuml": "ü", "yacute": "ý", "thorn": "þ",
  "yuml": "ÿ", "OElig": "Œ", "oelig": "œ", "Scaron": "Š",
  "scaron": "š", "Yuml": "Ÿ", "fnof": "ƒ", "circ": "ˆ",
  "tilde": "˜", "Alpha": "Α", "Beta": "Β", "Gamma": "Γ",
  "Delta": "Δ", "Epsilon": "Ε", "Zeta": "Ζ", "Eta": "Η",
  "Theta": "Θ", "Iota": "Ι", "Kappa": "Κ", "Lambda": "Λ",
  "Mu": "Μ", "Nu": "Ν", "Xi": "Ξ", "Omicron": "Ο",
  "Pi": "Π", "Rho": "Ρ", "Sigma": "Σ", "Tau": "Τ",
  "Upsilon": "Υ", "Phi": "Φ", "Chi": "Χ", "Psi": "Ψ",
  "Omega": "Ω", "alpha": "α", "beta": "β", "gamma": "γ",
  "delta": "δ", "epsilon": "ε", "zeta": "ζ", "eta": "η",
  "theta": "θ", "iota": "ι", "kappa": "κ", "lambda": "λ",
  "mu": "μ", "nu": "ν", "xi": "ξ", "omicron": "ο",
  "pi": "π", "rho": "ρ", "sigmaf": "ς", "sigma": "σ",
  "tau": "τ", "upsilon": "υ", "phi": "φ", "chi": "χ",
  "psi": "ψ", "omega": "ω", "thetasym": "ϑ", "upsih": "ϒ",
  "piv": "ϖ", "ensp": " ", "emsp": " ", "thinsp": " ",
  "zwnj": "‌", "zwj": "‍", "lrm": "‎", "rlm": "‏",
  "ndash": "–", "mdash": "—", "lsquo": "‘", "rsquo": "’",
  "sbquo": "‚", "ldquo": "“", "rdquo": "”", "bdquo": "„",
  "dagger": "†", "Dagger": "‡", "bull": "•", "hellip": "…",
  "permil": "‰", "prime": "′", "Prime": "″", "lsaquo": "‹",
  "rsaquo": "›", "oline": "‾", "frasl": "⁄", "euro": "€",
  "image": "ℑ", "weierp": "℘", "real": "ℜ", "trade": "™",
  "alefsym": "ℵ", "larr": "←", "uarr": "↑", "rarr": "→",
  "darr": "↓", "harr": "↔", "crarr": "↵", "lArr": "⇐",
  "uArr": "⇑", "rArr": "⇒", "dArr": "⇓", "hArr": "⇔",
  "forall": "∀", "part": "∂", "exist": "∃", "empty": "∅",
  "nabla": "∇", "isin": "∈", "notin": "∉", "ni": "∋",
  "prod": "∏", "sum": "∑", "minus": "−", "lowast": "∗",
  "radic": "√", "prop": "∝", "infin": "∞", "ang": "∠",
  "and": "∧", "or": "∨", "cap": "∩", "cup": "∪",
  "int": "∫", "there4": "∴", "sim": "∼", "cong": "≅",
  "asymp": "≈", "ne": "≠", "equiv": "≡", "le": "≤",
  "ge": "≥", "sub": "⊂", "sup": "⊃", "nsub": "⊄",
  "sube": "⊆", "supe": "⊇", "oplus": "⊕", "otimes": "⊗",
  "perp": "⊥", "sdot": "⋅", "lceil": "⌈", "rceil": "⌉",
  "lfloor": "⌊", "rfloor": "⌋", "lang": "⟨", "rang": "⟩",
  "loz": "◊", "spades": "♠", "clubs": "♣", "hearts": "♥",
  "diams": "♦", "check": "✓", "cross": "✗", "star": "☆",
  "starf": "★", "phone": "☎", "female": "♀", "male": "♂",
  "plus": "+", "equals": "=", "colon": ":", "comma": ",",
  "period": ".", "semi": ";", "sol": "/", "bsol": "\\",
  "vert": "|", "Verbar": "‖", "lbrace": "{", "rbrace": "}",
  "lbrack": "[", "rbrack": "]", "lpar": "(", "rpar": ")",
  "num": "#", "dollar": "$", "percnt": "%", "ast": "*",
  "commat": "@", "excl": "!", "quest": "?", "Hat": "^",
  "grave": "`", "lcub": "{", "rcub": "}", "lsqb": "[",
  "rsqb": "]", "hyphen": "‐", "dash": "‐", "horbar": "―",
  "Vert": "‖", "nldr": "‥", "hopf": "ℍ", "planck": "ℏ",
  "hbar": "ℏ", "ell": "ℓ", "numero": "№", "copysr": "℗",
  "larrb": "⇤", "rarrb": "⇥", "larrhk": "↩", "rarrhk": "↪",
  "larrlp": "↫", "rarrlp": "↬", "harrw": "↭", "lsh": "↰",
  "rsh": "↱", "ldsh": "↲", "rdsh": "↳", "nrarr": "↛",
  "larrtl": "↢", "rarrtl": "↣", "map": "↦", "larrsim": "⥳",
  "rarrsim": "⥴", "iff": "⇔", "ifff": "⟺", "angmsd": "∡",
  "ange": "⦤", "angsph": "∢", "mid": "∣", "nmid": "∤",
  "parallel": "∥", "npar": "∦", "nleq": "≰", "ngeq": "≱",
  "nlt": "≮", "ngt": "≯", "nsim": "≁", "nsime": "≄",
  "ncong": "≇", "nap": "≉", "napprox": "≉", "nsube": "⊈",
  "nsupe": "⊉", "subset": "⊂", "supset": "⊃", "setminus": "∖",
  "smallsetminus": "∖", "Backslash": "∖", "sqcap": "⊓", "sqcup": "⊔",
  "vee": "∨", "wedge": "∧", "wr": "≀", "amalg": "⨿",
  "odot": "⊙", "ominus": "⊖", "osol": "⊘", "oast": "⊛",
  "ocir": "⊚", "boxplus": "⊞", "boxminus": "⊟", "boxtimes": "⊠",
  "boxdot": "⊡", "ltimes": "⋉", "rtimes": "⋊", "leftthreetimes": "⋋",
  "rightthreetimes": "⋌", "cupdot": "⊍", "uplus": "⊎", "sqsubset": "⊏",
  "sqsupset": "⊐", "sqsubseteq": "⊑", "sqsupseteq": "⊒", "therefore": "∴",
  "because": "∵", "ratio": "∶", "proportion": "∷", "colone": "≔",
  "coloneq": "≔", "eqcolon": "≕", "mDDot": "∺", "homtht": "∻",
  "ldot": "⋅", "nldr2": "‥", "mldr": "…", "checkmark": "✓",
  "crossmark": "✗", "bigstar": "★", "leftarrow": "←", "rightarrow": "→",
  "uparrow": "↑", "downarrow": "↓", "leftrightarrow": "↔", "Leftarrow": "⇐",
  "Rightarrow": "⇒", "Uparrow": "⇑", "Downarrow": "⇓", "Leftrightarrow": "⇔",
  "longleftarrow": "⟵", "longrightarrow": "⟶", "longleftrightarrow": "⟷", "Longleftarrow": "⟸",
  "Longrightarrow": "⟹", "Longleftrightarrow": "⟺", "mapsto": "↦", "hookleftarrow": "↩",
  "hookrightarrow": "↪", "nearrow": "↗", "searrow": "↘", "swarrow": "↙",
  "nwarrow": "↖", "to": "→", "gets": "←", "in": "∈",
  "notinva": "∉", "exists": "∃", "emptyset": "∅", "varnothing": "∅",
  "partial": "∂", "infty": "∞", "coprod": "∐", "iint": "∬",
  "iiint": "∭", "oint": "∮", "sqrt": "√", "cbrt": "∛",
  "propto": "∝", "approx": "≈", "simeq": "≃", "neq": "≠",
  "leq": "≤", "geq": "≥", "ll": "≪", "gg": "≫",
  "subseteq": "⊆", "supseteq": "⊇", "angle": "∠", "triangle": "△",
  "square": "□", "diamond": "⋄", "blacksquare": "■", "blacktriangle": "▲",
  "blacktriangledown": "▼", "lozenge": "◊", "circledR": "®", "circledS": "Ⓢ",
  "inr": "₹", "rupee": "₹", "won": "₩", "bitcoin": "₿",
  "hermaphrodite": "⚥", "smile": "☺", "frown": "☹", "heart": "♥",
  "flat": "♭", "natural": "♮", "sharp": "♯", "sung": "♪",
  "emsp13": " ", "emsp14": " ", "numsp": " ", "puncsp": " ",
  "hairsp": " ", "ZeroWidthSpace": "​", "bullet": "•", "tprime": "‴",
  "qprime": "⁗", "tm": "™",
};

/** Names that HTML permits without a terminating semicolon. */
const LEGACY = new Set([
  "AElig", "AMP", "Aacute", "Acirc", "Agrave", "Aring", "Atilde", "Auml", "COPY", "Ccedil",
  "ETH", "Eacute", "Ecirc", "Egrave", "Euml", "GT", "Iacute", "Icirc", "Igrave", "Iuml",
  "LT", "Ntilde", "Oacute", "Ocirc", "Ograve", "Oslash", "Otilde", "Ouml", "QUOT", "REG",
  "THORN", "Uacute", "Ucirc", "Ugrave", "Uuml", "Yacute", "aacute", "acirc", "acute",
  "aelig", "agrave", "amp", "aring", "atilde", "auml", "brvbar", "ccedil", "cedil", "cent",
  "copy", "curren", "deg", "divide", "eacute", "ecirc", "egrave", "eth", "euml", "frac12",
  "frac14", "frac34", "gt", "iacute", "icirc", "iexcl", "igrave", "iquest", "iuml", "laquo",
  "lt", "macr", "micro", "middot", "nbsp", "not", "ntilde", "oacute", "ocirc", "ograve",
  "ordf", "ordm", "oslash", "otilde", "ouml", "para", "plusmn", "pound", "quot", "raquo",
  "reg", "sect", "shy", "sup1", "sup2", "sup3", "szlig", "thorn", "times", "uacute", "ucirc",
  "ugrave", "uml", "uuml", "yacute", "yen", "yuml",
]);
for (const name of Object.keys(NAMED)) {
  if (/^(?:AMP|COPY|GT|LT|QUOT|REG)$/.test(name)) NAMED[name] = NAMED[name.toLowerCase()]!;
}

const REVERSE = new Map<string, string>();
for (const [name, char] of Object.entries(NAMED)) {
  if (!REVERSE.has(char)) REVERSE.set(char, name);
}

const XML_RE = /[&<>'"]/g;
const TEXT_RE = /[&<>]/g;
const ATTRIBUTE_RE = /[&"<>]/g;

export type DecodeMode = "html" | "xml" | "strict" | "attribute";

const WINDOWS_1252: Record<number, number> = {
  0x80: 0x20ac, 0x82: 0x201a, 0x83: 0x0192, 0x84: 0x201e, 0x85: 0x2026, 0x86: 0x2020,
  0x87: 0x2021, 0x88: 0x02c6, 0x89: 0x2030, 0x8a: 0x0160, 0x8b: 0x2039, 0x8c: 0x0152,
  0x8e: 0x017d, 0x91: 0x2018, 0x92: 0x2019, 0x93: 0x201c, 0x94: 0x201d, 0x95: 0x2022,
  0x96: 0x2013, 0x97: 0x2014, 0x98: 0x02dc, 0x99: 0x2122, 0x9a: 0x0161, 0x9b: 0x203a,
  0x9c: 0x0153, 0x9e: 0x017e, 0x9f: 0x0178,
};

export function decodeCodePoint(code: number): string {
  if (!Number.isFinite(code) || code < 0 || code > 0x10ffff) return "\ufffd";
  if (code === 0 || (code >= 0xd800 && code <= 0xdfff)) return "\ufffd";
  const mapped = WINDOWS_1252[code];
  return String.fromCodePoint(mapped ?? code);
}

function consumeNumeric(input: string, start: number): { text: string; end: number } | undefined {
  // start points at '&'
  let i = start + 1;
  let hex = false;
  if (input[i] === "#") {
    i++;
    if (input[i] === "x" || input[i] === "X") {
      hex = true;
      i++;
    }
    const digitStart = i;
    while (i < input.length && (hex ? /[0-9a-fA-F]/ : /[0-9]/).test(input[i]!)) i++;
    if (i === digitStart) return undefined;
    const digits = input.slice(digitStart, i);
    if (input[i] === ";") i++;
    return { text: decodeCodePoint(parseInt(digits, hex ? 16 : 10)), end: i };
  }
  return undefined;
}

function lookup(name: string): string | undefined {
  return NAMED[name];
}

function decodeAt(input: string, start: number, mode: DecodeMode): { text: string; end: number } | undefined {
  if (input[start] !== "&") return undefined;
  const numeric = consumeNumeric(input, start);
  if (numeric) return numeric;
  const max = Math.min(input.length, start + 48);
  let semi = -1;
  for (let i = start + 1; i < max; i++) {
    const char = input[i]!;
    if (char === ";") {
      semi = i;
      break;
    }
    if (char === "&" || char === " " || char === "\n" || char === "<" || char === ">") break;
  }
  if (semi !== -1) {
    const name = input.slice(start + 1, semi);
    const value = lookup(name);
    if (value !== undefined) {
      if (mode === "xml" && !/^(amp|lt|gt|quot|apos)$/.test(name)) return undefined;
      return { text: value, end: semi + 1 };
    }
  }
  if (mode === "xml" || mode === "strict") return undefined;
  // Longest legacy prefix, e.g. `&notit;` -> `¬it;`.
  const limit = Math.min(input.length, start + 33);
  for (let end = limit; end > start + 1; end--) {
    const name = input.slice(start + 1, end);
    if (LEGACY.has(name)) {
      if (mode === "attribute") {
        const next = input[end];
        if (next !== undefined && /[A-Za-z0-9=]/.test(next)) return undefined;
      }
      return { text: NAMED[name]!, end };
    }
  }
  return undefined;
}

export interface DecodeResult {
  value: string;
  /** Number of entity references decoded. */
  entities: number;
}

/** Decode with statistics. */
export function decodeWithInfo(input: string, mode: DecodeMode = "html"): DecodeResult {
  let out = "";
  let entities = 0;
  for (let i = 0; i < input.length; i++) {
    const char = input[i]!;
    if (char === "&") {
      const decoded = decodeAt(input, i, mode);
      if (decoded) {
        out += decoded.text;
        entities++;
        i = decoded.end - 1;
        continue;
      }
    }
    out += char;
  }
  return { value: out, entities };
}

export function decodeHTML(input: string): string {
  return decodeWithInfo(input, "html").value;
}

export function decodeHTMLStrict(input: string): string {
  return decodeWithInfo(input, "strict").value;
}

export function decodeHTMLAttribute(input: string): string {
  return decodeWithInfo(input, "attribute").value;
}

export function decodeXML(input: string): string {
  return decodeWithInfo(input, "xml").value;
}

export function decode(input: string, mode: DecodeMode = "html"): string {
  return decodeWithInfo(input, mode).value;
}

function encodeByMap(input: string, pattern: RegExp, allNonAscii: boolean): string {
  return input.replace(pattern, (char) => {
    if (char === "&") return "&amp;";
    if (char === "<") return "&lt;";
    if (char === ">") return "&gt;";
    if (char === '"') return "&quot;";
    if (char === "'") return "&apos;";
    const named = REVERSE.get(char);
    if (named) return `&${named};`;
    if (allNonAscii) {
      const code = char.codePointAt(0)!;
      return `&#x${code.toString(16).toUpperCase()};`;
    }
    return char;
  });
}

export function encodeXML(input: string): string {
  return input.replace(XML_RE, (char) => {
    switch (char) {
      case "&":
        return "&amp;";
      case "<":
        return "&lt;";
      case ">":
        return "&gt;";
      case '"':
        return "&quot;";
      default:
        return "&apos;";
    }
  });
}

export function encodeHTML(input: string): string {
  return encodeByMap(input, /[&<>"']|[^\x00-\x7f]/gu, true);
}

export function encodeNonAsciiHTML(input: string): string {
  return encodeByMap(input, /[&<>"']|[^\x00-\x7f]/gu, true);
}

export function escape(input: string): string {
  return encodeXML(input);
}

export function escapeText(input: string): string {
  return input.replace(TEXT_RE, (char) => (char === "&" ? "&amp;" : char === "<" ? "&lt;" : "&gt;"));
}

export function escapeAttribute(input: string): string {
  return input.replace(ATTRIBUTE_RE, (char) => {
    switch (char) {
      case "&":
        return "&amp;";
      case '"':
        return "&quot;";
      case "<":
        return "&lt;";
      default:
        return "&gt;";
    }
  });
}

export type EncodeMode = "xml" | "html" | "non-ascii-html" | "text" | "attribute";

export function encode(input: string, mode: EncodeMode = "html"): string {
  switch (mode) {
    case "xml":
      return encodeXML(input);
    case "non-ascii-html":
      return encodeNonAsciiHTML(input);
    case "text":
      return escapeText(input);
    case "attribute":
      return escapeAttribute(input);
    default:
      return encodeHTML(input);
  }
}

export const htmlDecode = decodeHTML;
export const htmlEncode = encodeHTML;
export const xmlDecode = decodeXML;
export const xmlEncode = encodeXML;

/** Incremental entity decoder that retains partial references between chunks. */
export class EntityDecoder {
  private buffer = "";
  private readonly mode: DecodeMode;
  private readonly maxEntityLength: number;
  entities = 0;

  constructor(mode: DecodeMode = "html", maxEntityLength = 48) {
    this.mode = mode;
    this.maxEntityLength = maxEntityLength;
  }

  write(chunk: string): string {
    this.buffer += chunk;
    let cut = this.buffer.length;
    const amp = this.buffer.lastIndexOf("&");
    if (amp !== -1) {
      const tail = this.buffer.slice(amp);
      if (/[\s<>]/.test(tail) || tail.length > this.maxEntityLength) cut = this.buffer.length;
      else if (!tail.includes(";") && tail.length <= this.maxEntityLength) cut = amp;
    }
    const ready = this.buffer.slice(0, cut);
    this.buffer = this.buffer.slice(cut);
    const result = decodeWithInfo(ready, this.mode);
    this.entities += result.entities;
    return result.value;
  }

  end(): string {
    const rest = this.buffer;
    this.buffer = "";
    const result = decodeWithInfo(rest, this.mode);
    this.entities += result.entities;
    return result.value;
  }

  reset(): void {
    this.buffer = "";
    this.entities = 0;
  }
}

/** Incremental encoder; entity boundaries never span a single character. */
export class EntityEncoder {
  private readonly mode: EncodeMode;
  constructor(mode: EncodeMode = "html") {
    this.mode = mode;
  }
  write(chunk: string): string {
    return encode(chunk, this.mode);
  }
  end(): string {
    return "";
  }
}

/** Look up a named entity (without `&`/`;`). */
export function getEntity(name: string): string | undefined {
  return NAMED[name];
}

/** Number of named entities in the built-in table. */
export const entityCount = Object.keys(NAMED).length;
