// Copyright (c) 2026 onelpawarai. All rights reserved.

import { describe, expect, test } from 'bun:test'
import { createRoot, createSignal, provideContext } from '@zyraxon-ai/own-reactive'
import {
  createBase,
  createHead,
  createLink,
  createMeta,
  createStyle,
  createTitle,
  escapeHtml,
  provideHead,
  serializeTag,
  useHead,
  type HeadDocumentLike,
} from '../src/index.ts'

/** Minimal document implementation capturing head mutations. */
function fakeDocument() {
  const created: any[] = []
  const headChildren: any[] = []
  const doc: HeadDocumentLike & { headChildren: any[]; created: any[] } = {
    created,
    headChildren,
    createElement(tag: string) {
      const attributes = new Map<string, string>()
      const element = {
        tagName: tag.toUpperCase(),
        textContent: '',
        attributes,
        setAttribute(name: string, value: string) {
          attributes.set(name, value)
        },
        removeAttribute(name: string) {
          attributes.delete(name)
        },
        getAttribute(name: string) {
          return attributes.get(name) ?? null
        },
      }
      created.push(element)
      return element
    },
    head: {
      appendChild(element: any) {
        headChildren.push(element)
      },
      removeChild(element: any) {
        const index = headChildren.indexOf(element)
        if (index < 0) throw new Error('not attached')
        headChildren.splice(index, 1)
      },
    },
  }
  return doc
}

describe('serialization', () => {
  test('escapes attributes and text', () => {
    expect(escapeHtml('<script>&"\'')).toBe('&lt;script&gt;&amp;&quot;&#39;')
    expect(serializeTag({ tag: 'meta', props: { name: 'description', content: 'a "b" <c>' } })).toBe(
      '<meta name="description" content="a &quot;b&quot; &lt;c&gt;">',
    )
    expect(serializeTag({ tag: 'title', props: {}, children: 'A & B' })).toBe('<title>A &amp; B</title>')
    expect(serializeTag({ tag: 'link', props: { rel: 'stylesheet', href: '/a.css' } })).toBe(
      '<link rel="stylesheet" href="/a.css">',
    )
  })

  test('camelCase props become kebab-case attributes', () => {
    expect(serializeTag({ tag: 'meta', props: { httpEquiv: 'refresh', content: '5' } })).toBe(
      '<meta http-equiv="refresh" content="5">',
    )
    expect(serializeTag({ tag: 'meta', props: { charSet: 'utf-8' } })).toBe('<meta charset="utf-8">')
  })

  test('boolean attributes serialize without values', () => {
    expect(serializeTag({ tag: 'script', props: { defer: true, src: '/app.js' } })).toBe(
      '<script defer src="/app.js"></script>',
    )
  })
})

describe('createHead', () => {
  test('orders tags by priority and de-duplicates', () => {
    const head = createRoot(() => createHead())
    head.addScript({ src: '/app.js' })
    head.addMeta({ name: 'description', content: 'one' })
    head.addMeta({ name: 'description', content: 'two' })
    head.addLink({ rel: 'stylesheet', href: '/a.css' })
    head.setTitle('Home')
    const rendered = head.render().split('\n')
    expect(rendered[0]).toBe('<title>Home</title>')
    expect(rendered[1]).toBe('<meta name="description" content="two">')
    expect(rendered[2]).toBe('<link rel="stylesheet" href="/a.css">')
    expect(rendered[3]).toBe('<script src="/app.js"></script>')
    expect(head.tags().filter((tag) => tag.tag === 'meta').length).toBe(1)
  })

  test('applies the title template', () => {
    const head = createRoot(() => createHead({ titleTemplate: '%s — ZYRAXON' }))
    head.setTitle('Settings')
    expect(head.title()).toBe('Settings')
    expect(head.render()).toBe('<title>Settings — ZYRAXON</title>')
  })

  test('remove and clear drop tags', () => {
    const head = createRoot(() => createHead())
    const disposeMeta = head.addMeta({ name: 'robots', content: 'index' })
    head.addStyle('body{color:red}')
    expect(head.tags().length).toBe(2)
    disposeMeta()
    expect(head.tags().length).toBe(1)
    head.clear()
    expect(head.tags()).toEqual([])
    expect(head.render()).toBe('')
  })

  test('renderHead wraps the tags', () => {
    const head = createRoot(() => createHead())
    head.setTitle('X')
    expect(head.renderHead()).toBe('<head>\n<title>X</title>\n</head>')
  })

  test('onChange fires for every mutation (streaming SSR)', () => {
    const events: number[] = []
    const head = createRoot(() => createHead({ onChange: (tags) => events.push(tags.length) }))
    head.setTitle('A')
    head.addMeta({ name: 'a', content: '1' })
    head.remove('meta:name:a')
    expect(events).toEqual([1, 2, 1])
  })

  test('reactive title and meta update the head', () => {
    const [title, setTitle] = createSignal('First')
    const [description, setDescription] = createSignal('one')
    const head = createRoot(() => createHead())
    createRoot(() => {
      createTitle(title, head)
      createMeta({ name: 'description', content: description }, head)
    })
    expect(head.render()).toBe('<title>First</title>\n<meta name="description" content="one">')
    setTitle('Second')
    setDescription('two')
    expect(head.render()).toBe('<title>Second</title>\n<meta name="description" content="two">')
  })

  test('style and link helpers register tags', () => {
    const head = createRoot(() => createHead())
    createStyle('.a{color:red}', head)
    createLink({ rel: 'canonical', href: 'https://example.com/' }, head)
    createBase({ href: '/' }, head)
    expect(head.render()).toContain('<base href="/">')
    expect(head.render()).toContain('<link rel="canonical" href="https://example.com/">')
    expect(head.render()).toContain('<style>.a{color:red}</style>')
  })
})

describe('client commit', () => {
  test('creates, updates and removes DOM elements', () => {
    const doc = fakeDocument()
    const head = createRoot(() => createHead({ document: doc }))
    head.setTitle('Page')
    head.addMeta({ name: 'description', content: 'one' })
    head.commit()
    expect(doc.headChildren.length).toBe(2)
    const metaElement = doc.headChildren.find((element) => element.tagName === 'META')
    expect(metaElement.getAttribute('content')).toBe('one')
    head.addMeta({ name: 'description', content: 'two' })
    head.commit()
    expect(doc.headChildren.length).toBe(2)
    expect(metaElement.getAttribute('content')).toBe('two')
    head.remove('meta:name:description')
    head.commit()
    expect(doc.headChildren.length).toBe(1)
    head.clear()
    expect(doc.headChildren.length).toBe(0)
  })

  test('commit without a document is a no-op', () => {
    const head = createRoot(() => createHead())
    head.setTitle('x')
    expect(() => head.commit()).not.toThrow()
  })
})

describe('context', () => {
  test('useHead resolves the provided manager', () => {
    const head = createRoot(() => createHead())
    let resolved: any = null
    createRoot(() => {
      provideHead(head)
      resolved = useHead()
    })
    expect(resolved).toBe(head)
  })

  test('useHead falls back to a shared manager', () => {
    let first: any = null
    let second: any = null
    createRoot(() => {
      first = useHead()
    })
    createRoot(() => {
      second = useHead()
    })
    expect(first).toBe(second)
  })
})
