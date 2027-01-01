// Copyright (c) 2027 onelpawarai. All rights reserved.

import { describe, expect, test } from "bun:test";
import {
  EntityDecoder,
  EntityEncoder,
  decode,
  decodeHTML,
  decodeHTMLAttribute,
  decodeHTMLStrict,
  decodeWithInfo,
  decodeXML,
  encode,
  encodeHTML,
  encodeNonAsciiHTML,
  encodeXML,
  entityCount,
  escape,
  escapeAttribute,
  escapeText,
  getEntity,
} from "../src/index";

describe("decode", () => {
  test("decodes named, numeric and hex references", () => {
    expect(decodeHTML("&amp; &lt; &gt; &quot; &apos; &nbsp;")).toBe("& < > \" ' \u00a0");
    expect(decodeHTML("&#65;&#x42;&#x1F600;")).toBe("AB😀");
    expect(decodeHTML("&copy; &eacute; &mdash; &hellip; &rarr;")).toBe("© é — … →");
  });

  test("handles legacy references without semicolons", () => {
    expect(decodeHTML("&copy 2024 &notit;")).toBe("© 2024 ¬it;");
    expect(decodeHTML("&ampersand")).toBe("&ersand");
    expect(decodeHTMLStrict("&copy 2024")).toBe("&copy 2024");
    expect(decodeHTMLStrict("&copy;")).toBe("©");
  });

  test("attribute mode avoids ambiguous legacy matches", () => {
    expect(decodeHTMLAttribute("?x=1&copy=2")).toBe("?x=1&copy=2");
    expect(decodeHTMLAttribute("?x=1&copy;2")).toBe("?x=1©2");
    expect(decodeHTML("?x=1&copy=2")).toBe("?x=1©=2");
  });

  test("xml mode only allows the five XML entities", () => {
    expect(decodeXML("&amp;&lt;&gt;&quot;&apos;")).toBe("&<>\"'");
    expect(decodeXML("&copy;")).toBe("&copy;");
    expect(decodeXML("&#65;")).toBe("A");
  });

  test("repairs invalid numeric references", () => {
    expect(decodeHTML("&#0;&#xD800;&#x110000;&#128;")).toBe("\ufffd\ufffd\ufffd€");
  });

  test("reports entity counts and leaves unknown references", () => {
    const result = decodeWithInfo("&amp; &unknown; &#65;");
    expect(result.value).toBe("& &unknown; A");
    expect(result.entities).toBe(2);
    expect(decode("&lt;", "xml")).toBe("<");
  });
});

describe("encode", () => {
  test("encodes XML and text", () => {
    expect(encodeXML(`<a href="x">'&'</a>`)).toBe("&lt;a href=&quot;x&quot;&gt;&apos;&amp;&apos;&lt;/a&gt;");
    expect(escapeText("<b>&</b>")).toBe("&lt;b&gt;&amp;&lt;/b&gt;");
    expect(escapeAttribute('a "b" & <c>')).toBe("a &quot;b&quot; &amp; &lt;c&gt;");
    expect(escape("<x>")).toBe("&lt;x&gt;");
  });

  test("encodes non-ASCII to named or numeric entities", () => {
    expect(encodeHTML("café — 😀")).toBe("caf&eacute; &mdash; &#x1F600;");
    expect(encodeNonAsciiHTML("a&b")).toBe("a&amp;b");
    expect(encode("x", "html")).toBe("x");
  });

  test("round-trips mixed text", () => {
    const text = "5 < 6 & 7 > 4 — “quoted” café";
    expect(decodeHTML(encodeHTML(text))).toBe(text);
    expect(decodeHTML(encodeXML(text))).toBe(text);
  });
});

describe("streaming", () => {
  test("EntityDecoder keeps partial references between chunks", () => {
    const decoder = new EntityDecoder();
    expect(decoder.write("hello &am")).toBe("hello ");
    expect(decoder.write("p; and &cop")).toBe("& and ");
    expect(decoder.write("y; done")).toBe("© done");
    expect(decoder.end()).toBe("");
    expect(decoder.entities).toBe(2);
  });

  test("EntityDecoder flushes a non-entity ampersand", () => {
    const decoder = new EntityDecoder();
    expect(decoder.write("a & b")).toBe("a & b");
    expect(decoder.end()).toBe("");
  });

  test("EntityEncoder encodes each chunk", () => {
    const encoder = new EntityEncoder("xml");
    expect(encoder.write("<")).toBe("&lt;");
    expect(encoder.end()).toBe("");
  });
});

describe("table", () => {
  test("exposes lookups and a broad table", () => {
    expect(entityCount).toBeGreaterThan(400);
    expect(getEntity("euro")).toBe("€");
    expect(getEntity("does-not-exist")).toBeUndefined();
  });
});
