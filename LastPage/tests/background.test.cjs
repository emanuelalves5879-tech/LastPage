const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

class EventHook {
  listeners = [];
  addListener(listener) { this.listeners.push(listener); }
  fire(...args) { for (const listener of this.listeners) listener(...args); }
}

function createHarness(initial = {}) {
  const state = {
    sites: initial.sites || [],
    records: initial.records || [],
    tabSessions: initial.tabSessions || {},
    settings: initial.settings || {},
  };
  const permissions = new Set(initial.permissions || []);
  const runtimeMessage = new EventHook();
  const tabRemoved = new EventHook();
  const storageChanged = new EventHook();
  const writes = [];
  let failNextWrite = false;
  const chrome = {
    runtime: {
      id: 'test-extension', lastError: null,
      onMessage: runtimeMessage, onInstalled: new EventHook(), onStartup: new EventHook(),
    },
    storage: {
      local: {
        get(defaults, callback) {
          callback(Object.fromEntries(Object.entries(defaults).map(([key, fallback]) => [key, state[key] === undefined ? fallback : state[key]])));
        },
        set(values, callback) {
          if (failNextWrite) {
            failNextWrite = false;
            chrome.runtime.lastError = { message: 'simulated storage failure' };
            callback();
            chrome.runtime.lastError = null;
            return;
          }
          const changes = {};
          for (const [key, value] of Object.entries(values)) {
            changes[key] = { oldValue: state[key], newValue: value };
            state[key] = value;
          }
          writes.push(values);
          callback();
          storageChanged.fire(changes, 'local');
        },
      }, onChanged: storageChanged,
    },
    permissions: {
      contains({ origins }, callback) { callback(origins.every((origin) => permissions.has(origin))); },
      onAdded: new EventHook(), onRemoved: new EventHook(),
    },
    tabs: {
      query: async () => [], onRemoved: tabRemoved, onReplaced: new EventHook(),
      sendMessage: async () => undefined,
    },
    scripting: {
      getRegisteredContentScripts: async () => [], registerContentScripts: async () => undefined,
      unregisterContentScripts: async () => undefined, executeScript: async () => undefined,
    },
    alarms: {
      get: async () => undefined, create: () => undefined, clear: async () => true,
      onAlarm: new EventHook(),
    },
  };
  const context = vm.createContext({
    chrome, URL, Date, Map, Set, Promise, Object, Array, Number, String, console,
    crypto: { randomUUID: (() => { let id = 0; return () => `uuid-${++id}`; })() },
  });
  const source = fs.readFileSync(path.join(__dirname, '..', 'background.js'), 'utf8');
  vm.runInContext(`${source}\nglobalThis.testApi = { ruleMatches };`, context, { filename: 'background.js' });
  return {
    state, writes, runtimeMessage, ruleMatches: context.testApi.ruleMatches,
    request(message) {
      const listener = runtimeMessage.listeners[0];
      return new Promise((resolve) => listener(message, { id: 'test-extension' }, resolve));
    },
    setFailNextWrite() { failNextWrite = true; },
  };
}

const site = {
  id: 'site-1', name: 'Example', url: 'https://example.com/study',
  monitoringRule: { scope: 'path', pathPrefix: '/study', allowedSubdomains: ['learn.example.com'] },
};

test('regra por caminho usa limites de segmento e host exato/subdomínio explicitamente permitido', () => {
  const { ruleMatches } = createHarness();
  assert.equal(ruleMatches('https://example.com/study', site), true);
  assert.equal(ruleMatches('https://example.com/study/lesson', site), true);
  assert.equal(ruleMatches('https://example.com/study-old', site), false);
  assert.equal(ruleMatches('https://learn.example.com/study/lesson', site), true);
  assert.equal(ruleMatches('https://other.example.com/study/lesson', site), false);
  assert.equal(ruleMatches('https://evil-example.com/study/lesson', site), false);
  assert.equal(ruleMatches('http://example.com/study/lesson', site), false);
});

test('registra URL autorizada e mantém IDs próprios e sessão por aba', async () => {
  const harness = createHarness({ sites: [site], permissions: ['https://example.com/*'] });
  harness.runtimeMessage.fire({ type: 'LASTPAGE_URL_CHANGED', url: 'https://example.com/study/lesson?unit=1' },
    { tab: { id: 7 }, frameId: 0, url: 'https://example.com/study/lesson?unit=1' });
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(harness.state.records.length, 1);
  assert.equal(harness.state.records[0].url, 'https://example.com/study/lesson?unit=1');
  assert.equal(harness.state.records[0].tabId, 7);
  assert.ok(harness.state.records[0].id);
  assert.ok(harness.state.records[0].tabSessionId);
  assert.equal(harness.state.tabSessions['7'].lastUrl, harness.state.records[0].url);
});

test('ignora host/caminho fora da regra, frame secundário e URL forjada de outra origem', async () => {
  const harness = createHarness({ sites: [site], permissions: ['https://example.com/*'] });
  const send = (url, senderUrl = url, frameId = 0) => harness.runtimeMessage.fire(
    { type: 'LASTPAGE_URL_CHANGED', url }, { tab: { id: 8 }, frameId, url: senderUrl });
  send('https://evil-example.com/study/a');
  send('https://example.com/study-old');
  send('https://example.com/study/a', 'https://example.com/study/a', 2);
  send('https://example.com/study/a', 'https://attacker.invalid/');
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(harness.state.records.length, 0);
});

test('não cria duplicata consecutiva idêntica na mesma aba; nova aba permanece independente', async () => {
  const harness = createHarness({ sites: [site], permissions: ['https://example.com/*'] });
  const url = 'https://example.com/study/same';
  const send = (tabId) => harness.runtimeMessage.fire({ type: 'LASTPAGE_URL_CHANGED', url },
    { tab: { id: tabId }, frameId: 0, url });
  send(11); send(11); send(12);
  await new Promise((resolve) => setTimeout(resolve, 30));
  assert.equal(harness.state.records.length, 2);
  assert.notEqual(harness.state.records[0].tabSessionId, harness.state.records[1].tabSessionId);
});

test('falha de armazenamento não grava parcialmente nem quebra a cadeia de mutações', async () => {
  const harness = createHarness({ sites: [site], permissions: ['https://example.com/*'] });
  harness.setFailNextWrite();
  const url = 'https://example.com/study/one';
  const send = (value) => harness.runtimeMessage.fire({ type: 'LASTPAGE_URL_CHANGED', url: value },
    { tab: { id: 15 }, frameId: 0, url: value });
  send(url);
  await new Promise((resolve) => setTimeout(resolve, 20));
  send('https://example.com/study/two');
  await new Promise((resolve) => setTimeout(resolve, 30));
  assert.equal(harness.state.records.length, 1);
  assert.equal(harness.state.records[0].url, 'https://example.com/study/two');
});

test('retenção exige confirmação exata e preserva registros de abas abertas', async () => {
  const oldClosed = { id: 'old', tabClosedAt: new Date(Date.now() - 10 * 86400000).toISOString() };
  const recentClosed = { id: 'recent', tabClosedAt: new Date(Date.now() - 2 * 86400000).toISOString() };
  const open = { id: 'open', tabClosedAt: null };
  const harness = createHarness({ records: [oldClosed, recentClosed, open], settings: { retentionDays: 'never' } });
  const mismatch = await harness.request({ type: 'LASTPAGE_SAVE_RETENTION', retentionDays: '7', confirmedDeleteCount: 0 });
  assert.equal(mismatch.ok, false);
  assert.equal(harness.state.records.length, 3);
  const saved = await harness.request({ type: 'LASTPAGE_SAVE_RETENTION', retentionDays: '7', confirmedDeleteCount: 1 });
  assert.equal(saved.ok, true);
  assert.deepEqual(harness.state.records.map((record) => record.id), ['recent', 'open']);
});

test('exclusão de registro remove somente o ID solicitado e rejeita ID inexistente', async () => {
  const harness = createHarness({ records: [{ id: 'keep' }, { id: 'delete-me' }] });
  const result = await harness.request({ type: 'LASTPAGE_DELETE_RECORD', recordId: 'delete-me' });
  assert.equal(result.ok, true);
  assert.deepEqual(harness.state.records.map((record) => record.id), ['keep']);
  const missing = await harness.request({ type: 'LASTPAGE_DELETE_RECORD', recordId: 'missing' });
  assert.equal(missing.ok, false);
  assert.deepEqual(harness.state.records.map((record) => record.id), ['keep']);
});
