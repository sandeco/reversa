import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const NAV_URL = new URL('../templates/documentation/assets/js/nav.js', import.meta.url);
const NAV_SRC = readFileSync(NAV_URL, 'utf8');

function makeElement(tagName) {
  const attributes = new Map();
  return {
    tagName: tagName.toUpperCase(),
    dataset: {},
    textContent: '',
    classList: { add() {} },
    setAttribute(name, value) { attributes.set(name, String(value)); },
    getAttribute(name) { return attributes.has(name) ? attributes.get(name) : null; },
  };
}

// Executa o nav.js de verdade num DOM mínimo e devolve o que renderNav() gerou.
function renderNav(items) {
  const created = [];
  const innerHTMLWrites = [];
  const nav = {
    children: [],
    querySelector(selector) { return selector === 'a' ? (this.children[0] ?? null) : null; },
    replaceChildren(...nodes) { this.children = nodes; },
    set innerHTML(html) { innerHTMLWrites.push(html); },
  };
  const document = {
    readyState: 'complete',
    body: { getAttribute: () => null, setAttribute() {} },
    querySelector: (selector) => (selector === '.reversa-doc-nav' ? nav : null),
    querySelectorAll: (selector) => (selector === '.reversa-doc-nav a[href]' ? nav.children : []),
    createElement(tagName) {
      const element = makeElement(tagName);
      created.push(element);
      return element;
    },
    addEventListener() {},
  };
  const window = { RV_DATA: { nav: items }, location: { pathname: '/docs/index.html' }, scrollY: 0 };
  const localStorage = { getItem: () => null, setItem() {} };
  vm.runInNewContext(NAV_SRC, { window, document, localStorage }, { filename: NAV_URL.pathname });
  return { links: nav.children, created, innerHTMLWrites };
}

test('renderNav builds anchors with DOM APIs instead of innerHTML', () => {
  assert.doesNotMatch(NAV_SRC, /nav\.innerHTML\s*=/);
  assert.match(NAV_SRC, /document\.createElement\(["']a["']\)/);
  assert.match(NAV_SRC, /textContent/);
});

test('renderNav keeps HTML in label and id as literal text', () => {
  const label = '<img src=x onerror=alert(1)>';
  const id = 'x" onmouseover="alert(1)';
  const { links, created, innerHTMLWrites } = renderNav([{ id, href: 'index.html', label }]);

  assert.deepEqual(innerHTMLWrites, []);
  assert.deepEqual(created.map(e => e.tagName), ['A'], 'no element besides the anchor is created');
  assert.equal(links.length, 1);
  assert.equal(links[0].textContent, label);
  assert.equal(links[0].dataset.pageId, id);
  assert.equal(links[0].getAttribute('href'), 'index.html');
});

test('renderNav neutralizes script-capable hrefs, including obfuscated schemes', () => {
  const hrefs = [
    'javascript:alert(1)',
    '  JavaScript:alert(1)',
    'java\tscript:alert(1)',
    'java\nscript:alert(1)',
    'java\r\nscript:alert(1)',
    '\u0001javascript:alert(1)',
    'vbscript:msgbox(1)',
    'VBScript:msgbox(1)',
    'data:text/html,<script>alert(1)</script>',
    ' DATA:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==',
  ];
  const { links, innerHTMLWrites } = renderNav(hrefs.map((href, i) => ({ id: `p${i}`, href, label: `L${i}` })));

  assert.deepEqual(innerHTMLWrites, []);
  assert.deepEqual(links.map(a => a.getAttribute('href')), hrefs.map(() => '#'));
  assert.deepEqual(links.map(a => a.textContent), hrefs.map((_, i) => `L${i}`));
});

test('renderNav keeps ordinary hrefs as they are', () => {
  const hrefs = ['index.html', 'pages/architecture.html', '#domain', 'https://example.com/docs', 'mailto:team@example.com', 'pages/data-model.html'];
  const { links } = renderNav(hrefs.map((href, i) => ({ id: `p${i}`, href, label: `L${i}` })));

  assert.deepEqual(links.map(a => a.getAttribute('href')), hrefs);
});
