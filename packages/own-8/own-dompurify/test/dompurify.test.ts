// Copyright (c) 2027 onelpawarai. All rights reserved.

import { describe, expect, test } from "bun:test"
import {
  addHook,
  decodeEntities,
  isSafeUriValue,
  metrics,
  parseHtml,
  removeHook,
  safeHtml,
  sanitize,
  sanitizeStyle,
  sanitizeToText,
  Sanitizer,
  SanitizerMetrics,
  serialize,
  setConfig,
} from "../src/index"

describe("parseHtml / serialize", () => {
  test("round-trips simple markup", () => {
    const tree = parseHtml("<p>hello <b>world</b></p>")
    expect(tree).toHaveLength(1)
    expect(serialize(tree)).toBe("<p>hello <b>world</b></p>")
  })

  test("closes unclosed tags", () => {
    expect(sanitize("<div><p>text")).toBe("<div><p>text</p></div>")
  })

  test("drops stray closing tags", () => {
    expect(sanitize("text</span>after")).toBe("textafter")
  })

  test("void elements do not nest", () => {
    expect(sanitize("<p>a<br>b<img src=x></p>")).toBe('<p>a<br>b<img src="x"></p>')
  })

  test("decodes named and numeric entities", () => {
    expect(decodeEntities("a &amp; b &#65; &#x42;")).toBe("a & b A B")
    expect(decodeEntities("&unknown;")).toBe("&unknown;")
  })
})

describe("sanitize: scripts and events", () => {
  test("removes script elements and their content", () => {
    expect(sanitize('<p>safe</p><script>alert("x")</script>')).toBe("<p>safe</p>")
  })

  test("removes inline event handlers", () => {
    expect(sanitize('<img src="x.png" onerror="alert(1)">')).toBe('<img src="x.png">')
    expect(sanitize('<div onclick="steal()">text</div>')).toBe("<div>text</div>")
  })

  test("removes style elements and their content", () => {
    expect(sanitize("<style>@import 'http://evil';</style><p>x</p>")).toBe("<p>x</p>")
  })

  test("removes iframe/object/embed/form", () => {
    expect(sanitize('<iframe src="https://evil"></iframe><p>x</p>')).toBe("<p>x</p>")
    expect(sanitize("<form action=/steal><input name=q></form>")).toBe("")
  })

  test("strips srcdoc and formaction", () => {
    expect(sanitize('<iframe srcdoc="<script>x</script>"></iframe>')).toBe("")
    expect(sanitize('<button formaction="javascript:alert(1)">go</button>')).toBe("<button>go</button>")
  })
})

describe("sanitize: URIs", () => {
  test("keeps http(s), mailto and relative links", () => {
    expect(sanitize('<a href="https://example.com">x</a>')).toContain('href="https://example.com"')
    expect(sanitize('<a href="mailto:a@b.c">x</a>')).toContain("mailto:a@b.c")
    expect(sanitize('<a href="/docs">x</a>')).toContain('href="/docs"')
  })

  test("blocks javascript: and vbscript:", () => {
    expect(sanitize('<a href="javascript:alert(1)">x</a>')).toBe("<a>x</a>")
    expect(sanitize('<a href="vbscript:msgbox(1)">x</a>')).toBe("<a>x</a>")
  })

  test("blocks obfuscated javascript with entities and control characters", () => {
    expect(sanitize('<a href="jav&#x09;ascript:alert(1)">x</a>')).toBe("<a>x</a>")
    expect(sanitize('<a href="java&#115;cript:alert(1)">x</a>')).toBe("<a>x</a>")
    expect(sanitize('<a href=" javascript:alert(1)">x</a>')).toBe("<a>x</a>")
  })

  test("only allows image data URIs", () => {
    const png = "data:image/png;base64,iVBORw0KGgo="
    expect(sanitize(`<img src="${png}">`)).toContain(png)
    expect(sanitize('<img src="data:text/html;base64,PHNjcmlwdD4=">')).toBe("<img>")
  })

  test("adds rel=noopener for target=_blank", () => {
    const html = sanitize('<a href="https://x.test" target="_blank">x</a>')
    expect(html).toContain('rel="noopener noreferrer"')
  })

  test("isSafeUriValue is exported for callers", () => {
    expect(isSafeUriValue("https://x.test")).toBe(true)
    expect(isSafeUriValue("javascript:1")).toBe(false)
    expect(isSafeUriValue("data:image/gif;base64,R0lGOD")).toBe(true)
  })
})

describe("sanitize: CSS", () => {
  test("keeps harmless declarations", () => {
    expect(sanitizeStyle("color:red;font-weight:bold")).toBe("color:red;font-weight:bold")
  })

  test("drops expression and javascript values", () => {
    expect(sanitizeStyle("width:expression(alert(1))")).toBe("")
    expect(sanitizeStyle("background:url(javascript:alert(1))")).toBe("")
  })

  test("drops positioning and behaviour properties", () => {
    expect(sanitizeStyle("position:fixed;color:blue")).toBe("color:blue")
    expect(sanitizeStyle("behavior:url(x.htc)")).toBe("")
  })

  test("style attributes are filtered in the output", () => {
    expect(sanitize('<div style="color:red;position:absolute">x</div>')).toBe('<div style="color:red">x</div>')
  })
})

describe("sanitize: structure", () => {
  test("drops comments by default and keeps them when configured", () => {
    expect(sanitize("<!-- secret --><p>x</p>")).toBe("<p>x</p>")
    expect(sanitize("<!-- kept -->", { ALLOW_COMMENTS: true })).toBe("")
  })

  test("keeps text content of removed elements by default", () => {
    expect(sanitize("<custom-tag>inner</custom-tag>")).toBe("inner")
    expect(sanitize("<custom-tag>inner</custom-tag>", { KEEP_CONTENT: false })).toBe("")
  })

  test("supports ADD_TAGS and FORBID_TAGS", () => {
    expect(sanitize("<mark>x</mark>")).toBe("<mark>x</mark>")
    expect(sanitize("<mark>x</mark>", { FORBID_TAGS: ["mark"] })).toBe("x")
    expect(sanitize("<video>x</video>", { ADD_TAGS: ["video"] })).toBe("<video>x</video>")
  })

  test("supports ADD_ATTR and ALLOW_DATA_ATTR", () => {
    expect(sanitize('<div data-id="1">x</div>')).toBe('<div data-id="1">x</div>')
    expect(sanitize('<div data-id="1">x</div>', { ALLOW_DATA_ATTR: false })).toBe("<div>x</div>")
    expect(sanitize('<div data-x="1">x</div>', { FORBID_ATTR: ["data-x"] })).toBe("<div>x</div>")
  })

  test("escapes attribute values on output", () => {
    const html = sanitize('<div title=\'"><script>alert(1)</script>\'>x</div>')
    expect(html).not.toContain("<script>")
    expect(html).toContain("&quot;&gt;&lt;script&gt;")
  })

  test("blocks mXSS foreign-content smuggling", () => {
    const vector = '<math><mtext><table><mglyph><style><img src=x onerror=alert(1)>'
    const html = sanitize(vector)
    expect(html).not.toContain("onerror")
    expect(html).not.toContain("<mglyph")
    expect(html).not.toContain("<style")
  })

  test("SAFE_FOR_TEMPLATES strips template delimiters", () => {
    expect(sanitize("<p>{{danger}}</p>", { SAFE_FOR_TEMPLATES: true })).toBe("<p>danger</p>")
  })
})

describe("profiles", () => {
  test("svg profile keeps svg but drops scripts", () => {
    const html = sanitize('<svg viewBox="0 0 10 10"><circle cx="5" cy="5" r="4"></circle><script>x</script></svg>', {
      USE_PROFILES: { html: true, svg: true },
    })
    expect(html).toContain("<svg")
    expect(html).toContain("<circle")
    expect(html).not.toContain("<script")
  })

  test("mathml profile keeps math elements", () => {
    const html = sanitize("<math><mrow><mi>x</mi></mrow></math>", { USE_PROFILES: { html: false, mathMl: true } })
    expect(html).toContain("<math>")
    expect(html).toContain("<mi>x</mi>")
  })
})

describe("hooks", () => {
  test("uponSanitizeAttribute can rewrite values", () => {
    const sanitizer = new Sanitizer()
    sanitizer.addHook("uponSanitizeAttribute", (node, context) => {
      if (context.attributeName === "href" && context.attrValue) {
        context.attrValue = context.attrValue.replace("http://", "https://")
      }
    })
    expect(sanitizer.sanitize('<a href="http://x.test">x</a>')).toContain('href="https://x.test"')
  })

  test("hooks can drop elements", () => {
    const sanitizer = new Sanitizer()
    sanitizer.addHook("uponSanitizeElement", (node, context) => {
      if (context.tagName === "b") context.keepElement = false
    })
    expect(sanitizer.sanitize("<b>bold</b> text")).toBe("bold text")
  })

  test("module-level hooks apply to the default sanitizer", () => {
    addHook("uponSanitizeElement", (node, context) => {
      if (context.tagName === "i") context.keepElement = false
    })
    try {
      expect(sanitize("<i>x</i>")).toBe("x")
    } finally {
      removeHook("uponSanitizeElement")
    }
  })
})

describe("metrics", () => {
  test("counts removed elements, attributes and blocked URIs", () => {
    const sanitizer = new Sanitizer()
    sanitizer.sanitize('<div onclick="x" style="color:red"><script>1</script><a href="javascript:1">y</a></div>')
    const snapshot = sanitizer.metrics.snapshot()
    expect(snapshot.elements).toBeGreaterThan(0)
    expect(snapshot.removedElements).toBeGreaterThan(0)
    expect(snapshot.removedAttributes).toBeGreaterThan(0)
    expect(snapshot.blockedUris).toBe(1)
    sanitizer.metrics.reset()
    expect(sanitizer.metrics.snapshot().elements).toBe(0)
  })

  test("default metrics accumulator is exported", () => {
    sanitize("<p>x</p>")
    expect(metrics.snapshot().elements).toBeGreaterThan(0)
  })
})

describe("helpers", () => {
  test("safeHtml escapes interpolations", () => {
    const user = '<img src=x onerror=alert(1)>'
    const html = safeHtml`<p>${user}</p>`
    expect(html).toBe("<p>&lt;img src=x onerror=alert(1)&gt;</p>")
  })

  test("sanitizeToText flattens markup", () => {
    expect(sanitizeToText("<p>hello <b>world</b></p>")).toBe("hello world")
  })

  test("setConfig updates the default sanitizer", () => {
    setConfig({ FORBID_TAGS: ["b"] })
    try {
      expect(sanitize("<b>x</b>")).toBe("x")
    } finally {
      setConfig({ FORBID_TAGS: [] })
    }
  })

  test("SanitizerMetrics snapshot is defensive", () => {
    const metricsInstance = new SanitizerMetrics()
    metricsInstance.elements = 3
    const snapshot = metricsInstance.snapshot()
    snapshot.elements = 0
    expect(metricsInstance.elements).toBe(3)
  })
})
