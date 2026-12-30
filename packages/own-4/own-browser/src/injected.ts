// Copyright (c) 2026 onelpawarai. All rights reserved.

/**
 * The in-page engine. Installed once per document (and re-installed on
 * navigation via Page.addScriptToEvaluateOnNewDocument) so every resolve,
 * actionability check and accessibility snapshot runs inside the renderer
 * instead of crossing the CDP boundary per element.
 */
export const ENGINE_GLOBAL = "__zyraxonEngine"

export const ENGINE_SOURCE = String.raw`
(() => {
  if (window.__zyraxonEngine) return;
  const MAX_REGISTRY = 2000;
  const registry = new Map();
  let nextId = 1;

  const norm = (value) => String(value == null ? "" : value).replace(/\s+/g, " ").trim();
  const isElement = (node) => node && node.nodeType === 1;

  const IMPLICIT_ROLES = {
    a: (el) => (el.hasAttribute("href") ? "link" : null),
    button: () => "button",
    input: (el) => {
      const type = (el.getAttribute("type") || "text").toLowerCase();
      if (type === "checkbox") return "checkbox";
      if (type === "radio") return "radio";
      if (type === "range") return "slider";
      if (type === "button" || type === "submit" || type === "reset" || type === "image") return "button";
      if (type === "search") return "searchbox";
      return "textbox";
    },
    textarea: () => "textbox",
    select: (el) => (el.multiple ? "listbox" : "combobox"),
    h1: () => "heading", h2: () => "heading", h3: () => "heading", h4: () => "heading", h5: () => "heading", h6: () => "heading",
    img: () => "img",
    nav: () => "navigation",
    main: () => "main",
    header: () => "banner",
    footer: () => "contentinfo",
    form: () => "form",
    table: () => "table",
    ul: () => "list", ol: () => "list", li: () => "listitem",
    dialog: () => "dialog",
    summary: () => "button",
  };

  function implicitRole(el) {
    const explicit = el.getAttribute && el.getAttribute("role");
    if (explicit) return explicit.trim().split(/\s+/)[0];
    const fn = IMPLICIT_ROLES[el.tagName ? el.tagName.toLowerCase() : ""];
    return fn ? fn(el) : null;
  }

  function labelText(el) {
    const parts = [];
    if (el.labels) for (const label of el.labels) parts.push(label.innerText || label.textContent || "");
    const labelledBy = el.getAttribute && el.getAttribute("aria-labelledby");
    if (labelledBy) {
      for (const id of labelledBy.split(/\s+/)) {
        const target = el.ownerDocument.getElementById(id);
        if (target) parts.push(target.innerText || target.textContent || "");
      }
    }
    return norm(parts.join(" "));
  }

  function accessibleName(el) {
    const aria = el.getAttribute && el.getAttribute("aria-label");
    if (aria) return norm(aria);
    const by = labelText(el);
    if (by) return by;
    const tag = el.tagName ? el.tagName.toLowerCase() : "";
    if (tag === "img" || tag === "area" || tag === "input") {
      const alt = el.getAttribute("alt");
      if (alt) return norm(alt);
    }
    if (tag === "input") {
      const placeholder = el.getAttribute("placeholder");
      if (placeholder) return norm(placeholder);
      const value = el.getAttribute("value");
      if (value && (el.type === "submit" || el.type === "button")) return norm(value);
    }
    const title = el.getAttribute && el.getAttribute("title");
    if (title) return norm(title);
    const text = el.innerText || el.textContent;
    return norm(text).slice(0, 300);
  }

  function ownText(el) {
    let text = "";
    for (const node of el.childNodes) {
      if (node.nodeType === 3) text += " " + node.nodeValue;
    }
    return norm(text);
  }

  function deepAll(root, selector) {
    const found = [];
    const walk = (node) => {
      if (!node || !node.querySelectorAll) return;
      for (const el of node.querySelectorAll(selector)) found.push(el);
      for (const el of node.querySelectorAll("*")) {
        if (el.shadowRoot) walk(el.shadowRoot);
      }
    };
    walk(root);
    return found;
  }

  function allElements() {
    const doc = document;
    const result = Array.from(doc.querySelectorAll("*"));
    const walk = (root) => {
      for (const el of root.querySelectorAll("*")) {
        if (el.shadowRoot) {
          result.push(...el.shadowRoot.querySelectorAll("*"));
          walk(el.shadowRoot);
        }
      }
    };
    walk(doc);
    return result;
  }

  function rectOf(el) {
    const rect = el.getBoundingClientRect();
    return { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
  }

  function isVisible(el) {
    if (!el.isConnected) return false;
    const style = getComputedStyle(el);
    if (style.display === "none" || style.visibility === "hidden" || style.visibility === "collapse") return false;
    if (Number(style.opacity) === 0) return false;
    if (el.hasAttribute && el.hasAttribute("hidden")) return false;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return false;
    if (style.contentVisibility === "hidden") return false;
    return true;
  }

  function register(el) {
    for (const [id, value] of registry) {
      if (value === el) return id;
    }
    const id = nextId++;
    registry.set(id, el);
    if (registry.size > MAX_REGISTRY) {
      const oldest = registry.keys().next().value;
      registry.delete(oldest);
    }
    return id;
  }

  function describe(el) {
    const id = register(el);
    const rect = rectOf(el);
    return {
      id,
      tag: el.tagName ? el.tagName.toLowerCase() : "",
      role: implicitRole(el),
      name: accessibleName(el),
      text: norm(el.innerText || el.textContent).slice(0, 200),
      id_attr: el.id || null,
      testid: el.getAttribute ? el.getAttribute("data-testid") || el.getAttribute("data-test") || null : null,
      visible: isVisible(el),
      rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
      disabled: !!(el.disabled || (el.getAttribute && el.getAttribute("aria-disabled") === "true")),
    };
  }

  function matchText(value, expected, exact) {
    const a = norm(value);
    const b = norm(expected);
    if (!b) return false;
    return exact ? a === b : a.includes(b);
  }

  function applySpec(spec, roots) {
    const out = [];
    for (const root of roots) {
      switch (spec.kind) {
        case "css":
          out.push(...deepAll(root, spec.value));
          break;
        case "id":
          out.push(...deepAll(root, '[id="' + String(spec.value).replace(/"/g, '\\"') + '"]'));
          break;
        case "testid":
          out.push(...deepAll(root, '[data-testid="' + String(spec.value).replace(/"/g, '\\"') + '"]'));
          break;
        case "text": {
          const candidates = [];
          for (const el of allElements()) {
            const tag = el.tagName ? el.tagName.toLowerCase() : "";
            if (tag === "html" || tag === "body" || tag === "script" || tag === "style" || tag === "head") continue;
            if (matchText(el.innerText || el.textContent, spec.value, spec.exact)) candidates.push(el);
          }
          // Prefer the innermost element that owns the text so a page-level
          // container never wins over the button or label the user meant.
          const own = candidates.filter((el) => matchText(ownText(el), spec.value, spec.exact));
          out.push(...(own.length > 0 ? own : candidates));
          break;
        }
        case "role": {
          for (const el of allElements()) {
            if (implicitRole(el) !== spec.role) continue;
            if (spec.name && !matchText(accessibleName(el), spec.name, spec.exact !== false)) continue;
            out.push(el);
          }
          break;
        }
        case "label":
          for (const el of allElements()) {
            if (matchText(labelText(el), spec.value, spec.exact)) out.push(el);
          }
          break;
        case "placeholder":
          for (const el of allElements()) {
            if (matchText(el.getAttribute && el.getAttribute("placeholder"), spec.value, spec.exact)) out.push(el);
          }
          break;
        case "alt":
          for (const el of allElements()) {
            if (matchText(el.getAttribute && el.getAttribute("alt"), spec.value, spec.exact)) out.push(el);
          }
          break;
        case "title":
          for (const el of allElements()) {
            if (matchText(el.getAttribute && el.getAttribute("title"), spec.value, spec.exact)) out.push(el);
          }
          break;
        case "xpath": {
          const doc = root.ownerDocument || root;
          const snapshot = doc.evaluate(spec.value, root, null, XPathResult.ORDERED_NODE_SNAPSHOT_TYPE, null);
          for (let i = 0; i < snapshot.snapshotLength; i += 1) {
            const node = snapshot.snapshotItem(i);
            if (isElement(node)) out.push(node);
          }
          break;
        }
        default:
          break;
      }
    }
    const unique = [];
    const seen = new Set();
    for (const el of out) {
      if (!seen.has(el)) {
        seen.add(el);
        unique.push(el);
      }
    }
    return unique;
  }

  function resolveStrategy(strategy, roots) {
    let current = roots;
    for (const step of strategy.steps) {
      const matches = applySpec(step, current);
      if (matches.length === 0) return { matches: [], step };
      current = matches;
    }
    return { matches: current, step: strategy.steps[strategy.steps.length - 1] };
  }

  function resolve(selector) {
    return resolveIn([document], selector);
  }

  function resolveIn(roots, selector) {
    const strategies = selector.strategies || [];
    let healed = false;
    for (let index = 0; index < strategies.length; index += 1) {
      const result = resolveStrategy(strategies[index], roots);
      if (result.matches.length > 0) {
        const matches = result.matches.filter((el) => isElement(el));
        if (matches.length === 0) continue;
        healed = index > 0;
        const visible = matches.filter(isVisible);
        const ordered = (visible.length > 0 ? visible : matches).map(describe);
        return {
          total: matches.length,
          strategy: strategies[index].name,
          healed,
          matches: ordered,
        };
      }
    }
    return { total: 0, strategy: null, healed: false, matches: [] };
  }

  function element(id) {
    const el = registry.get(id);
    if (!el || !el.isConnected) return null;
    return el;
  }

  function actionability(id, options) {
    const el = element(id);
    if (!el) return { ok: false, reasons: ["detached"], box: null };
    const reasons = [];
    if (options.visible !== false && !isVisible(el)) reasons.push("not-visible");
    if (options.enabled !== false && (el.disabled || (el.getAttribute && el.getAttribute("aria-disabled") === "true"))) reasons.push("disabled");
    if (options.editable && !(el.isContentEditable || el.tagName === "TEXTAREA" || el.tagName === "INPUT" || el.tagName === "SELECT")) reasons.push("not-editable");
    if (options.receivesEvents) {
      const rect = el.getBoundingClientRect();
      const x = rect.x + rect.width / 2;
      const y = rect.y + rect.height / 2;
      if (rect.width === 0 || rect.height === 0) reasons.push("empty-box");
      else {
        const hit = document.elementFromPoint(x, y);
        if (hit && hit !== el && !el.contains(hit)) reasons.push("obscured");
      }
    }
    const rect = el.getBoundingClientRect();
    return { ok: reasons.length === 0, reasons, box: { x: rect.x, y: rect.y, width: rect.width, height: rect.height } };
  }

  function scrollIntoView(id) {
    const el = element(id);
    if (!el) return false;
    el.scrollIntoView({ block: "center", inline: "center", behavior: "instant" });
    return true;
  }

  function point(id) {
    const el = element(id);
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return null;
    const candidates = [
      [rect.x + rect.width / 2, rect.y + rect.height / 2],
      [rect.x + Math.min(8, rect.width / 4), rect.y + Math.min(8, rect.height / 4)],
      [rect.x + rect.width - Math.min(8, rect.width / 4), rect.y + rect.height - Math.min(8, rect.height / 4)],
    ];
    for (const [x, y] of candidates) {
      const hit = document.elementFromPoint(x, y);
      if (hit && (hit === el || el.contains(hit))) return { x, y };
    }
    return { x: candidates[0][0], y: candidates[0][1] };
  }

  function nativeSetter(el, value) {
    const proto = el.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : el.tagName === "SELECT" ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
    const descriptor = Object.getOwnPropertyDescriptor(proto, "value");
    if (descriptor && descriptor.set) descriptor.set.call(el, value);
    else el.value = value;
  }

  function fire(el, type) {
    el.dispatchEvent(new Event(type, { bubbles: true, composed: true }));
  }

  function focusElement(id) {
    const el = element(id);
    if (!el) return false;
    el.focus({ preventScroll: true });
    return document.activeElement === el || el.contains(document.activeElement);
  }

  function fill(id, value) {
    const el = element(id);
    if (!el) return false;
    el.focus({ preventScroll: true });
    if (el.isContentEditable) {
      el.textContent = value;
      fire(el, "input");
      return true;
    }
    nativeSetter(el, value);
    fire(el, "input");
    fire(el, "change");
    return true;
  }

  function selectOptions(id, values, multiple) {
    const el = element(id);
    if (!el || el.tagName !== "SELECT") return { ok: false, selected: [] };
    const wanted = values.map((value) => norm(value));
    const selected = [];
    for (const option of Array.from(el.options)) {
      const label = norm(option.label || option.textContent);
      const matches = wanted.some((value) => value === norm(option.value) || value === label);
      if (matches) {
        option.selected = true;
        selected.push(option.value);
      } else if (!multiple) {
        option.selected = false;
      }
    }
    fire(el, "input");
    fire(el, "change");
    return { ok: selected.length === values.length, selected };
  }

  function setChecked(id, checked) {
    const el = element(id);
    if (!el) return false;
    if (!!el.checked === !!checked) return true;
    el.click();
    return !!el.checked === !!checked;
  }

  function textContent(id) {
    const el = element(id);
    return el ? norm(el.innerText || el.textContent) : null;
  }

  function attribute(id, name) {
    const el = element(id);
    return el ? el.getAttribute(name) : null;
  }

  function box(id) {
    const el = element(id);
    return el ? rectOf(el) : null;
  }

  function property(id, name) {
    const el = element(id);
    return el ? el[name] : null;
  }

  function visible(id) {
    const el = element(id);
    return el ? isVisible(el) : false;
  }

  function count(selector) {
    return resolve(selector).total;
  }

  function snapshot(options) {
    const opts = options || {};
    const maxNodes = opts.maxNodes || 2500;
    const interesting = new Set(["button", "link", "textbox", "searchbox", "checkbox", "radio", "combobox", "listbox", "slider", "heading", "img", "dialog", "listitem", "tab", "menuitem", "switch", "option", "table", "navigation", "main", "form", "banner", "contentinfo", "paragraph"]);
    let count = 0;
    const refs = {};
    const build = (el, depth) => {
      if (count >= maxNodes) return null;
      if (!isElement(el)) return null;
      const style = getComputedStyle(el);
      if (style.display === "none" || style.visibility === "hidden") return null;
      const role = implicitRole(el);
      const name = accessibleName(el);
      const children = [];
      for (const child of el.children) {
        const node = build(child, depth + 1);
        if (node) children.push(node);
      }
      const text = ownText(el);
      const isInteresting = (role && interesting.has(role)) || (text && children.length === 0);
      if (!isInteresting && children.length === 0) return null;
      count += 1;
      const id = register(el);
      const ref = "e" + count;
      refs[ref] = { id, role, name };
      return {
        ref,
        role,
        name: name.slice(0, 120),
        text: text.slice(0, 160) || undefined,
        value: el.value !== undefined && el.value !== "" ? String(el.value).slice(0, 80) : undefined,
        checked: typeof el.checked === "boolean" ? el.checked : undefined,
        disabled: !!(el.disabled || (el.getAttribute && el.getAttribute("aria-disabled") === "true")),
        visible: isVisible(el),
        box: rectOf(el),
        children: children.length > 0 ? children : undefined,
      };
    };
    const tree = build(document.body || document.documentElement, 0);
    return { tree, refs, count };
  }

  function waitForSelector(selector, options) {
    const opts = options || {};
    const deadline = Date.now() + (opts.timeoutMs || 30000);
    return new Promise((resolvePromise) => {
      const check = () => {
        const result = resolve(selector);
        const ok = opts.state === "detached" ? result.total === 0 : result.total > 0;
        if (ok) return resolvePromise(result);
        if (Date.now() > deadline) return resolvePromise(result);
        setTimeout(check, 50);
      };
      check();
    });
  }

  window.__zyraxonEngine = {
    resolve,
    actionability,
    scrollIntoView,
    point,
    fill,
    focus: focusElement,
    selectOptions,
    setChecked,
    textContent,
    attribute,
    property,
    box,
    visible,
    count,
    snapshot,
    describe: (id) => {
      const el = element(id);
      return el ? describe(el) : null;
    },
    element: (id) => !!element(id),
    handle: (id) => element(id),
    release: (id) => registry.delete(id),
    resolveWithin: (id, selector) => {
      const el = element(id);
      if (!el) return { total: 0, strategy: null, healed: false, matches: [] };
      return resolveIn([el], selector);
    },
  };
})();
`

export const ENGINE_VERSION = 1
