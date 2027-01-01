// Copyright (c) 2027 onelpawarai. All rights reserved.

import { describe, expect, test } from "bun:test";
import {
  XmlParseError,
  childText,
  childrenOf,
  escapeXml,
  findPath,
  parseXml,
  parseXmlToObject,
  pathText,
} from "../src/xml";

describe("parseXml", () => {
  test("parses nested elements, attributes and text", () => {
    const root = parseXml(
      `<?xml version="1.0" encoding="UTF-8"?>
       <ListBucketResult xmlns="http://s3.amazonaws.com/doc/2006-03-01/">
         <Name>my-bucket</Name>
         <IsTruncated>false</IsTruncated>
         <Contents>
           <Key>a.txt</Key>
           <Size>12</Size>
         </Contents>
         <Contents>
           <Key>b.txt</Key>
           <Size>34</Size>
         </Contents>
       </ListBucketResult>`,
    );
    expect(root.name).toBe("ListBucketResult");
    expect(root.attributes.xmlns).toBe("http://s3.amazonaws.com/doc/2006-03-01/");
    expect(childText(root, "Name")).toBe("my-bucket");
    const contents = childrenOf(root, "Contents");
    expect(contents).toHaveLength(2);
    expect(childText(contents[1]!, "Key")).toBe("b.txt");
  });

  test("decodes entities and preserves CDATA verbatim", () => {
    const root = parseXml(`<root><a>a &amp; b &lt;c&gt; &#65; &#x42;</a><b><![CDATA[<raw> & stuff]]></b></root>`);
    expect(childText(root, "a")).toBe("a & b <c> A B");
    expect(childText(root, "b")).toBe("<raw> & stuff");
  });

  test("handles self-closing tags, comments, declarations and DOCTYPE", () => {
    const root = parseXml(
      `<!DOCTYPE note [<!ELEMENT note (#PCDATA)>]><!-- greeting --><note a="1"><empty/><!-- inner --><v>1</v></note>`,
    );
    expect(root.name).toBe("note");
    expect(root.children.map((child) => child.name)).toEqual(["empty", "v"]);
  });

  test("keeps attribute quotes and whitespace-only text intact", () => {
    const root = parseXml(`<r><s>  spaced  </s><q a='single' b="double">x</q></r>`);
    expect(childText(root, "s")).toBe("  spaced  ");
    const q = findPath(root, "q")!;
    expect(q.attributes).toEqual({ a: "single", b: "double" });
  });

  test("reports mismatched and unclosed tags", () => {
    expect(() => parseXml("<a><b></a></b>")).toThrow(XmlParseError);
    expect(() => parseXml("<a><b></b>")).toThrow(/unclosed element <a>/);
    expect(() => parseXml("<a></a><b></b>")).toThrow(/multiple root/);
    expect(() => parseXml("not xml")).toThrow(XmlParseError);
  });
});

describe("xmlToObject", () => {
  test("collapses leaves, arrays repeats and exposes attributes", () => {
    const value = parseXmlToObject(
      `<Root xmlns="urn:x"><Item id="1">one</Item><Item id="2">two</Item><Empty/><Nested><Deep>d</Deep></Nested></Root>`,
    ) as Record<string, unknown>;
    expect(value["@xmlns"]).toBe("urn:x");
    expect(value.Item).toEqual([
      { "@id": "1", "#text": "one" },
      { "@id": "2", "#text": "two" },
    ]);
    expect(value.Empty).toBe("");
    expect(value.Nested).toEqual({ Deep: "d" });
  });
});

describe("helpers", () => {
  test("findPath walks dotted paths", () => {
    const root = parseXml(`<R><A><B>deep</B></A></R>`);
    expect(pathText(root, "A.B")).toBe("deep");
    expect(findPath(root, "A.C")).toBeUndefined();
  });

  test("escapeXml round-trips through the parser", () => {
    const original = `<tag attr="v">& 'quoted'</tag>`;
    const root = parseXml(`<x>${escapeXml(original)}</x>`);
    expect(root.text).toBe(original);
  });
});
