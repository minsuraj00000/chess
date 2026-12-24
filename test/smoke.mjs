// Smoke test: extract the REAL ids from index.html (comments stripped, like a browser),
// stub the DOM, and import the built UI module. Catches init-time crashes such as
// getElementById() returning null for markup that was commented out or removed.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const html = fs.readFileSync(path.join(here, '..', 'index.html'), 'utf8')
  .replace(/<!--[\s\S]*?-->/g, ''); // browsers don't create elements from comments
const realIds = new Set([...html.matchAll(/id="([^"]+)"/g)].map(m => m[1]));

const stubEl = () => {
  const el = {
    tag: 'div',
    children: [],
    dataset: {},
    style: {},
    classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
    setAttribute() {}, getAttribute() { return null; },
    addEventListener() {}, removeEventListener() {},
    appendChild(child) { el.children.push(child); return child; },
    remove() {},
    querySelector() { return stubEl(); },
    querySelectorAll() { return []; },
    getBoundingClientRect() { return { left: 0, top: 0, width: 600, height: 600 }; },
    focus() {}, select() {},
    innerHTML: '', textContent: '', value: '', checked: true, scrollTop: 0, scrollHeight: 0,
  };
  return el;
};
const ids = new Map();
const byId = id => {
  if (!realIds.has(id)) return null; // like a browser: missing element
  if (!ids.has(id)) ids.set(id, stubEl());
  return ids.get(id);
};

globalThis.document = {
  documentElement: stubEl(),
  body: stubEl(),
  getElementById: byId,
  createElement: () => stubEl(),
  execCommand: () => true,
};
const localStorageData = new Map();
globalThis.window = {
  localStorage: {
    getItem: k => (localStorageData.has(k) ? localStorageData.get(k) : null),
    setItem: (k, v) => void localStorageData.set(k, String(v)),
    removeItem: k => void localStorageData.delete(k),
  },
  addEventListener() {}, AudioContext: undefined,
  setInterval: globalThis.setInterval.bind(globalThis),
  setTimeout: globalThis.setTimeout.bind(globalThis),
  clearInterval: globalThis.clearInterval.bind(globalThis),
};
globalThis.navigator = {};

// Ship the user's exact markup through the test — with comments stripped —
// before building, so we know the CURRENT dist works with the CURRENT html.
try {
  await import('../dist/main.js');
  console.log('SMOKE OK — init path executed without errors');
  process.exit(0);
} catch (err) {
  console.error('SMOKE FAILED:', err.message);
  process.exit(1);
}
