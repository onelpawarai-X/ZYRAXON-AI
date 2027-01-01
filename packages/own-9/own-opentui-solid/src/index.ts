// Copyright (c) 2027 onelpawarai. All rights reserved.

/**
 * JSX-free component factory and mount helpers that bind the reactive runtime to
 * `@zyraxon-ai/own-opentui-core` renderables.
 *
 * ```ts
 * const App: Component = () => {
 *   const [count] = createSignal(0)
 *   return h(TextRenderable, { text: `count: ${count()}` })
 * }
 * mount(App, { renderer })
 * ```
 */
import {
  BoxRenderable,
  ListRenderable,
  Renderable,
  TextRenderable,
  type LayoutProps,
  type Renderer,
  type Style,
} from '@zyraxon-ai/own-opentui-core'
import { createEffect, createRoot, createSignal, onCleanup, untrack, type Accessor } from './reactive.ts'

export type Child = Node | string | number | boolean | null | undefined | Child[]

export interface Node {
  readonly kind: 'node'
  renderable: Renderable
  children: Node[]
  dispose(): void
}

export interface ComponentProps {
  children?: Child
  [key: string]: unknown
}

export type Component<P extends ComponentProps = ComponentProps> = (props: P) => Child

export type RenderableConstructor = new (options: Record<string, unknown>) => Renderable

function isRenderableConstructor(value: unknown): value is RenderableConstructor {
  return typeof value === 'function' && (value === Renderable || value.prototype instanceof Renderable)
}

function isNode(value: unknown): value is Node {
  return typeof value === 'object' && value !== null && (value as Node).kind === 'node'
}

/** Create a reactive text node. */
export function createText(text: string | Accessor<string>): Node {
  const read = typeof text === 'function' ? text : () => text
  const renderable = new TextRenderable({ text: read(), layout: { width: 'auto', height: 1 } })
  const dispose = createEffect(() => {
    renderable.setText(read())
  })
  return {
    kind: 'node',
    renderable,
    children: [],
    dispose() {
      dispose()
      renderable.parent?.remove(renderable)
    },
  }
}

/**
 * Create an element. `type` is either a component function or a Renderable
 * subclass; props are forwarded, children are appended in order.
 */
export function h<P extends ComponentProps = ComponentProps>(
  type: Component<P> | RenderableConstructor | string,
  props: P = {} as P,
  ...children: Child[]
): Node {
  if (typeof type === 'string') {
    return createText([props.text as string | undefined, ...children.flat().map(stringify)].filter(Boolean).join(''))
  }

  if (isRenderableConstructor(type)) {
    const { children: _ignored, ...rest } = props
    const text = children.length > 0 ? children.flat().map(stringify).join('') : undefined
    if (text !== undefined && text !== '' && type === TextRenderable) (rest as { text?: string }).text = text
    const renderable = new type(rest)
    const node: Node = {
      kind: 'node',
      renderable,
      children: [],
      dispose() {
        for (const child of node.children) child.dispose()
        renderable.parent?.remove(renderable)
      },
    }
    node.children = flattenChildren(children)
    for (const child of node.children) renderable.add(child.renderable)
    return node
  }

  return createRoot((dispose) => {
    const result = type({ ...props, children: children.length > 1 ? children : children[0] })
    const nodes = flattenChildren([result])
    const root = nodes.length === 1 ? nodes[0]! : createFragment(nodes)
    const originalDispose = root.dispose
    root.dispose = () => {
      dispose()
      originalDispose()
    }
    return root
  })
}

function createFragment(nodes: Node[]): Node {
  const renderable = new Renderable({ layout: { width: 'auto', height: 'auto' } })
  for (const node of nodes) renderable.add(node.renderable)
  return {
    kind: 'node',
    renderable,
    children: nodes,
    dispose() {
      for (const node of nodes) node.dispose()
      renderable.parent?.remove(renderable)
    },
  }
}

function stringify(value: Child): string {
  if (value === null || value === undefined || typeof value === 'boolean') return ''
  if (Array.isArray(value)) return value.map(stringify).join('')
  if (typeof value === 'string') return value
  if (typeof value === 'number') return String(value)
  if (isNode(value)) return ''
  return ''
}

export function flattenChildren(children: Child[]): Node[] {
  const out: Node[] = []
  for (const child of children) {
    if (child === null || child === undefined || typeof child === 'boolean') continue
    if (Array.isArray(child)) {
      out.push(...flattenChildren(child))
      continue
    }
    if (typeof child === 'string' || typeof child === 'number') {
      out.push(createText(String(child)))
      continue
    }
    if (isNode(child)) out.push(child)
  }
  return out
}

export interface MountOptions {
  renderer: Renderer
  /** Clear the renderer root before mounting (default `true`). */
  clear?: boolean
  /** Repaint after mount (default `true`). */
  paint?: boolean
}

export interface MountResult {
  node: Node
  /** Re-run the root component and replace the tree. */
  update(): void
  unmount(): void
}

/** Mount a component into a renderer and keep it reactive. */
export function mount(component: Component, options: MountOptions): MountResult {
  const { renderer } = options
  let node: Node | undefined
  let disposeEffect: (() => void) | undefined
  let disposeRoot: (() => void) | undefined

  const build = () => {
    createRoot((dispose) => {
      disposeRoot = dispose
      disposeEffect = createEffect(() => {
        node?.dispose()
        node = undefined
        if (options.clear ?? true) {
          for (const child of [...renderer.root.children]) renderer.root.remove(child)
        }
        const nodes = flattenChildren([component({})])
        node = nodes.length === 1 ? nodes[0]! : createFragment(nodes)
        renderer.root.add(node.renderable)
        renderer.requestFrame()
        if (options.paint ?? true) renderer.renderOnce()
      })
    })
  }

  build()

  return {
    get node() {
      return node!
    },
    update() {
      disposeEffect?.()
      disposeRoot?.()
      build()
    },
    unmount() {
      disposeEffect?.()
      disposeRoot?.()
      node?.dispose()
      node = undefined
    },
  }
}

export interface ShowProps extends ComponentProps {
  when: unknown
  fallback?: Child
}

/** Conditional rendering with reactive switching. */
export function Show(props: ShowProps): Child {
  const [current, setCurrent] = createSignal<Child>(props.when ? props.children : props.fallback)
  createEffect(() => {
    const visible = props.when
    untrack(() => setCurrent(visible ? props.children : props.fallback))
  })
  return current()
}

export interface ForProps<T> {
  each: readonly T[]
  fallback?: Child
  children?: Child | ((item: T, index: number) => Child)
  [key: string]: unknown
}

/** Keyed list rendering; returns a reactive array of children. */
export function For<T>(props: ForProps<T>): Child {
  if (props.each.length === 0) return props.fallback ?? null
  return props.each.map((item, index) => {
    const children = props.children
    if (typeof children === 'function') return (children as (item: T, index: number) => Child)(item, index)
    return children ?? null
  }) as Child
}

export interface SwitchProps extends ComponentProps {
  fallback?: Child
}

export interface MatchProps extends ComponentProps {
  when: unknown
}

export function Match(props: MatchProps): Child {
  return props.when ? props.children : null
}

/** Renders the first matching `Match` child, or the fallback. */
export function Switch(props: SwitchProps): Child {
  const children = Array.isArray(props.children) ? props.children : [props.children]
  for (const child of children) {
    if (isNode(child)) continue
    if (typeof child === 'function') {
      const rendered = (child as () => Child)()
      if (rendered) return rendered
      continue
    }
    if (typeof child === 'string' && child !== '') return child
    if (typeof child === 'number') return child
  }
  return props.fallback ?? null
}

export interface StyledTextProps extends ComponentProps {
  text: string | Accessor<string>
  style?: Partial<Style>
  layout?: LayoutProps
}

export function StyledText(props: StyledTextProps): Node {
  return h(TextRenderable, { text: typeof props.text === 'function' ? props.text() : props.text, style: props.style, layout: props.layout })
}

export function Box(props: ComponentProps & { layout?: LayoutProps; border?: string }): Node {
  return h(BoxRenderable, { ...props })
}

export function List(props: ComponentProps & { items: string[]; selected?: number; layout?: LayoutProps }): Node {
  return h(ListRenderable, { items: props.items, selected: props.selected, layout: props.layout })
}

export { createEffect, createMemo, createRoot, createSignal, createStore, onCleanup, untrack, batch } from './reactive.ts'
export type { Accessor, Setter, SignalOptions, Store } from './reactive.ts'
