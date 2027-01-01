// Copyright (c) 2027 onelpawarai. All rights reserved.

/**
 * A curated subset of the CommonMark spec (0.31.2) with a runner.
 *
 * Examples are grouped by spec section so failures point at a feature. GFM
 * examples are marked with the `gfm` section and are expected to be skipped by
 * strict CommonMark renderers.
 */

export interface SpecExample {
  readonly id: number
  readonly section: string
  readonly markdown: string
  readonly html: string
}

export interface ExampleResult {
  readonly example: SpecExample
  readonly actual: string
  readonly passed: boolean
}

export interface SpecReport {
  readonly total: number
  readonly passed: number
  readonly failed: readonly ExampleResult[]
  readonly skipped: number
  readonly passRate: number
}

export const specVersion = "0.31.2"

export const specExamples: readonly SpecExample[] = [
  { id: 1, section: "thematic breaks", markdown: "***\n---\n___", html: "<hr />\n<hr />\n<hr />\n" },
  { id: 2, section: "thematic breaks", markdown: "Foo\n***\nbar", html: "<p>Foo</p>\n<hr />\n<p>bar</p>\n" },
  { id: 3, section: "atx headings", markdown: "# foo\n## foo\n###### foo", html: "<h1>foo</h1>\n<h2>foo</h2>\n<h6>foo</h6>\n" },
  { id: 4, section: "atx headings", markdown: "####### foo", html: "<p>####### foo</p>\n" },
  { id: 5, section: "atx headings", markdown: "#5 bolt", html: "<p>#5 bolt</p>\n" },
  { id: 6, section: "atx headings", markdown: "## foo ##", html: "<h2>foo</h2>\n" },
  { id: 7, section: "setext headings", markdown: "Foo *bar*\n=========", html: "<h1>Foo <em>bar</em></h1>\n" },
  { id: 8, section: "setext headings", markdown: "Foo\n---\nbar", html: "<h2>Foo</h2>\n<p>bar</p>\n" },
  { id: 9, section: "indented code blocks", markdown: "    a simple\n      indented code block", html: "<pre><code>a simple\n  indented code block\n</code></pre>\n" },
  { id: 10, section: "fenced code blocks", markdown: "```\n<\n >\n```", html: "<pre><code>&lt;\n &gt;\n</code></pre>\n" },
  { id: 11, section: "fenced code blocks", markdown: "```ruby\ndef foo(x)\n  return 3\nend\n```", html: '<pre><code class="language-ruby">def foo(x)\n  return 3\nend\n</code></pre>\n' },
  { id: 12, section: "fenced code blocks", markdown: "~~~~\na\n~~~\n~~~~", html: "<pre><code>a\n~~~\n</code></pre>\n" },
  { id: 13, section: "html blocks", markdown: "<table><tr><td>hi</td></tr></table>", html: "<table><tr><td>hi</td></tr></table>\n" },
  { id: 14, section: "html blocks", markdown: "<div>\n  *hello*\n</div>", html: "<div>\n  *hello*\n</div>\n" },
  { id: 15, section: "paragraphs", markdown: "aaa\n\nbbb", html: "<p>aaa</p>\n<p>bbb</p>\n" },
  { id: 16, section: "paragraphs", markdown: "aaa\nbbb\n\nccc", html: "<p>aaa\nbbb</p>\n<p>ccc</p>\n" },
  { id: 17, section: "block quotes", markdown: "> # Foo\n> bar\n> baz", html: "<blockquote>\n<h1>Foo</h1>\n<p>bar\nbaz</p>\n</blockquote>\n" },
  { id: 18, section: "block quotes", markdown: "> bar\n>\n> baz", html: "<blockquote>\n<p>bar</p>\n<p>baz</p>\n</blockquote>\n" },
  { id: 19, section: "list items", markdown: "- one\n- two", html: "<ul>\n<li>one</li>\n<li>two</li>\n</ul>\n" },
  { id: 20, section: "list items", markdown: "1. one\n2. two", html: "<ol>\n<li>one</li>\n<li>two</li>\n</ol>\n" },
  { id: 21, section: "list items", markdown: "3. three", html: '<ol start="3">\n<li>three</li>\n</ol>\n' },
  { id: 22, section: "list items", markdown: "- a\n\n- b", html: "<ul>\n<li>\n<p>a</p>\n</li>\n<li>\n<p>b</p>\n</li>\n</ul>\n" },
  { id: 23, section: "list items", markdown: "- a\n  - b", html: "<ul>\n<li>a\n<ul>\n<li>b</li>\n</ul></li>\n</ul>\n" },
  { id: 24, section: "backslash escapes", markdown: "\\*not em\\*", html: "<p>*not em*</p>\n" },
  { id: 25, section: "backslash escapes", markdown: "\\\\*emphasis*", html: "<p>\\<em>emphasis</em></p>\n" },
  { id: 26, section: "entity references", markdown: "&amp; &copy; &#35;", html: "<p>&amp; © #</p>\n" },
  { id: 27, section: "code spans", markdown: "`foo`", html: "<p><code>foo</code></p>\n" },
  { id: 28, section: "code spans", markdown: "`` foo ` bar ``", html: "<p><code>foo ` bar</code></p>\n" },
  { id: 29, section: "code spans", markdown: "` `` `", html: "<p><code>``</code></p>\n" },
  { id: 30, section: "emphasis", markdown: "*foo bar*", html: "<p><em>foo bar</em></p>\n" },
  { id: 31, section: "emphasis", markdown: "**foo bar**", html: "<p><strong>foo bar</strong></p>\n" },
  { id: 32, section: "emphasis", markdown: "foo*bar*", html: "<p>foo<em>bar</em></p>\n" },
  { id: 33, section: "emphasis", markdown: "**foo *bar* baz**", html: "<p><strong>foo <em>bar</em> baz</strong></p>\n" },
  { id: 34, section: "links", markdown: "[link](/uri)", html: '<p><a href="/uri">link</a></p>\n' },
  { id: 35, section: "links", markdown: '[link](/uri "title")', html: '<p><a href="/uri" title="title">link</a></p>\n' },
  { id: 36, section: "links", markdown: "[link]()", html: '<p><a href="">link</a></p>\n' },
  { id: 37, section: "links", markdown: "[link](</my uri>)", html: '<p><a href="/my%20uri">link</a></p>\n' },
  { id: 38, section: "links", markdown: "[foo][bar]\n\n[bar]: /url \"title\"", html: '<p><a href="/url" title="title">foo</a></p>\n' },
  { id: 39, section: "links", markdown: "[foo]\n\n[foo]: /url", html: '<p><a href="/url">foo</a></p>\n' },
  { id: 40, section: "images", markdown: '![foo](/url "title")', html: '<p><img src="/url" alt="foo" title="title" /></p>\n' },
  { id: 41, section: "images", markdown: "![foo *bar*](train.jpg)", html: '<p><img src="train.jpg" alt="foo bar" /></p>\n' },
  { id: 42, section: "autolinks", markdown: "<http://foo.bar.baz>", html: '<p><a href="http://foo.bar.baz">http://foo.bar.baz</a></p>\n' },
  { id: 43, section: "autolinks", markdown: "<foo@bar.example.com>", html: '<p><a href="mailto:foo@bar.example.com">foo@bar.example.com</a></p>\n' },
  { id: 44, section: "raw html", markdown: "foo <span>bar</span>", html: "<p>foo <span>bar</span></p>\n" },
  { id: 45, section: "hard line breaks", markdown: "foo  \nbaz", html: "<p>foo<br />\nbaz</p>\n" },
  { id: 46, section: "hard line breaks", markdown: "foo\\\nbaz", html: "<p>foo<br />\nbaz</p>\n" },
  { id: 47, section: "soft line breaks", markdown: "foo\nbaz", html: "<p>foo\nbaz</p>\n" },
  { id: 48, section: "text", markdown: "hello $.;'there", html: "<p>hello $.;'there</p>\n" },
  { id: 49, section: "text", markdown: "Foo &gt; bar", html: "<p>Foo &gt; bar</p>\n" },
  { id: 50, section: "gfm tables", markdown: "| foo | bar |\n| --- | --- |\n| baz | bim |", html: "<table>\n<thead>\n<tr>\n<th>foo</th>\n<th>bar</th>\n</tr>\n</thead>\n<tbody>\n<tr>\n<td>baz</td>\n<td>bim</td>\n</tr>\n</tbody>\n</table>\n" },
  { id: 51, section: "gfm task lists", markdown: "- [x] done\n- [ ] todo", html: '<ul>\n<li><input type="checkbox" disabled="" checked="" /> done</li>\n<li><input type="checkbox" disabled="" /> todo</li>\n</ul>\n' },
  { id: 52, section: "gfm strikethrough", markdown: "~~gone~~", html: "<p><del>gone</del></p>\n" },
  { id: 53, section: "gfm autolinks", markdown: "see https://example.com/path", html: '<p>see <a href="https://example.com/path">https://example.com/path</a></p>\n' },
  { id: 54, section: "code fences", markdown: "```ts\nconst x = 1\n```", html: '<pre><code class="language-ts">const x = 1\n</code></pre>\n' },
  { id: 55, section: "mixed", markdown: "# Title\n\n- item *one*\n- item **two**\n\n> quote with `code`", html: "<h1>Title</h1>\n<ul>\n<li>item <em>one</em></li>\n<li>item <strong>two</strong></li>\n</ul>\n<blockquote>\n<p>quote with <code>code</code></p>\n</blockquote>\n" },
  { id: 56, section: "block quotes", markdown: "> > foo", html: "<blockquote>\n<blockquote>\n<p>foo</p>\n</blockquote>\n</blockquote>\n" },
  { id: 57, section: "list items", markdown: "- a\n\n  b", html: "<ul>\n<li>\n<p>a</p>\n<p>b</p>\n</li>\n</ul>\n" },
  { id: 58, section: "list items", markdown: "1) one\n2) two", html: "<ol>\n<li>one</li>\n<li>two</li>\n</ol>\n" },
  { id: 59, section: "code spans", markdown: "`foo\nbar`", html: "<p><code>foo bar</code></p>\n" },
  { id: 60, section: "emphasis", markdown: "foo_bar_baz", html: "<p>foo_bar_baz</p>\n" },
  { id: 61, section: "emphasis", markdown: "***foo***", html: "<p><em><strong>foo</strong></em></p>\n" },
  { id: 62, section: "html blocks", markdown: "<!-- comment -->", html: "<!-- comment -->\n" },
  { id: 63, section: "links", markdown: "[link](/url 'title')", html: '<p><a href="/url" title="title">link</a></p>\n' },
  { id: 64, section: "gfm tables", markdown: "| a | b |\n| :- | -: |\n| 1 | 2 |", html: '<table>\n<thead>\n<tr>\n<th align="left">a</th>\n<th align="right">b</th>\n</tr>\n</thead>\n<tbody>\n<tr>\n<td align="left">1</td>\n<td align="right">2</td>\n</tr>\n</tbody>\n</table>\n' },
  { id: 65, section: "entity references", markdown: "&#x41;", html: "<p>A</p>\n" },
  { id: 66, section: "autolinks", markdown: "<https://example.com/a?b=c>", html: '<p><a href="https://example.com/a?b=c">https://example.com/a?b=c</a></p>\n' },
  { id: 67, section: "text", markdown: "2 < 3", html: "<p>2 &lt; 3</p>\n" },
  { id: 68, section: "backslash escapes", markdown: "\\!\\\"\\#", html: "<p>!&quot;#</p>\n" },
  { id: 69, section: "indented code blocks", markdown: "    a\n\n    b", html: "<pre><code>a\n\nb\n</code></pre>\n" },
  { id: 70, section: "paragraphs", markdown: "foo\n- bar", html: "<p>foo</p>\n<ul>\n<li>bar</li>\n</ul>\n" },
]

export const specSections = [...new Set(specExamples.map((example) => example.section))]

export function getExample(id: number): SpecExample | undefined {
  return specExamples.find((example) => example.id === id)
}

export function filterExamples(predicate: (example: SpecExample) => boolean): SpecExample[] {
  return specExamples.filter(predicate)
}

export function checkExample(example: SpecExample, renderer: (markdown: string) => string): ExampleResult {
  const actual = renderer(example.markdown)
  return { example, actual, passed: actual === example.html }
}

export interface RunOptions {
  /** Sections to skip, for example `["gfm tables"]` with a strict renderer. */
  readonly skipSections?: readonly string[]
  readonly skipIds?: readonly number[]
}

export function runSpec(renderer: (markdown: string) => string, options: RunOptions = {}): SpecReport {
  const skip = new Set(options.skipSections ?? [])
  const skipIds = new Set(options.skipIds ?? [])
  const results: ExampleResult[] = []
  let skipped = 0
  for (const example of specExamples) {
    if (skip.has(example.section) || skipIds.has(example.id)) {
      skipped++
      continue
    }
    results.push(checkExample(example, renderer))
  }
  const passed = results.filter((result) => result.passed).length
  return {
    total: results.length,
    passed,
    failed: results.filter((result) => !result.passed),
    skipped,
    passRate: results.length === 0 ? 1 : passed / results.length,
  }
}

export function formatReport(report: SpecReport): string {
  const lines = [`CommonMark ${specVersion}: ${report.passed}/${report.total} passed (${Math.round(report.passRate * 100)}%)`]
  for (const failure of report.failed.slice(0, 10)) {
    lines.push(`\n#${failure.example.id} [${failure.example.section}]`)
    lines.push(`markdown: ${JSON.stringify(failure.example.markdown)}`)
    lines.push(`expected: ${JSON.stringify(failure.example.html)}`)
    lines.push(`actual:   ${JSON.stringify(failure.actual)}`)
  }
  if (report.failed.length > 10) lines.push(`\n… ${report.failed.length - 10} more failures`)
  return lines.join("\n")
}
