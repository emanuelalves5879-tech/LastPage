/* LastPage MV3 background: service worker no Chrome, event page no Firefox.
   Persists each URL transition as an independent record, scoped to an internal tab-session ID. */
const STORAGE_KEYS = ['sites', 'records', 'tabSessions', 'settings'];
const SCRIPT_PREFIX = 'lastpage-watch-';
const RETENTION_ALARM = 'lastpage-retention-cleanup';
const RETENTION_CHOICES = new Set(['7', '30', '90', '180', '365', 'never']);
let reconcileChain = Promise.resolve();
let stateMutationChain = Promise.resolve();
let startupRecovery = Promise.resolve();

function storageGet(defaults) {
  return new Promise((resolve, reject) => chrome.storage.local.get(defaults, (result) => {
    if (chrome.runtime.lastError) reject(new Error(chrome.runtime.lastError.message));
    else resolve(result);
  }));
}
function storageSet(values) {
  return new Promise((resolve, reject) => chrome.storage.local.set(values, () => {
    if (chrome.runtime.lastError) reject(new Error(chrome.runtime.lastError.message));
    else resolve();
  }));
}
async function cleanupExpiredClosedRecords(retentionDays) {
  if (retentionDays === 'never') return 0;
  const days = Number(retentionDays);
  if (!Number.isFinite(days) || days <= 0) return 0;
  const data = await storageGet({ records: [] });
  const records = Array.isArray(data.records) ? data.records : [];
  const cutoff = Date.now() - days * 24 * 60 * 60 * 1000;
  const kept = records.filter((record) => {
    if (!record.tabClosedAt) return true;
    const closedAt = Date.parse(record.tabClosedAt);
    return !Number.isFinite(closedAt) || closedAt > cutoff;
  });
  const deleted = records.length - kept.length;
  if (deleted) await storageSet({ records: kept });
  return deleted;
}
async function syncRetentionAlarm() {
  const data = await storageGet({ settings: {} });
  const days = String(data.settings?.retentionDays || 'never');
  if (days === 'never') {
    await chrome.alarms.clear(RETENTION_ALARM);
    return;
  }
  if (RETENTION_CHOICES.has(days)) {
    const existing = await chrome.alarms.get(RETENTION_ALARM);
    if (!existing) chrome.alarms.create(RETENTION_ALARM, { periodInMinutes: 24 * 60 });
  }
}
function queueStateMutation(operation, label) {
  const task = stateMutationChain.then(operation);
  stateMutationChain = task.catch((error) => {
    console.error(`LastPage ${label} failed:`, error);
  });
  return task;
}
function permissionContains(origins) {
  return new Promise((resolve) => chrome.permissions.contains({ origins }, (granted) => {
    resolve(!chrome.runtime.lastError && Boolean(granted));
  }));
}
function getRegisteredScripts() {
  return chrome.scripting.getRegisteredContentScripts();
}
function registerScripts(scripts) {
  return scripts.length ? chrome.scripting.registerContentScripts(scripts) : Promise.resolve();
}
function unregisterScripts(ids) {
  return ids.length ? chrome.scripting.unregisterContentScripts({ ids }) : Promise.resolve();
}
function escapePatternHost(host) {
  return host.toLowerCase();
}
function scriptIdFor(protocol, host) {
  const scheme = protocol === 'https:' ? 'https' : 'http';
  const encodedHost = host.toLowerCase().replace(/[^a-z0-9_-]/g, '-');
  return `${SCRIPT_PREFIX}${scheme}-${encodedHost}`;
}
function matchPatternFor(protocol, host) {
  return `${protocol}//${escapePatternHost(host)}/*`;
}
function ruleOrigins(site) {
  if (Array.isArray(site.monitoringRule?.permissionOrigins)) return site.monitoringRule.permissionOrigins;
  const parsed = new URL(site.url);
  const hosts = [parsed.hostname, ...(site.monitoringRule?.allowedSubdomains || [])];
  return [...new Set(hosts)].map((host) => matchPatternFor(parsed.protocol, host));
}
function ruleMatches(urlString, site) {
  const rule = site.monitoringRule;
  if (!rule) return false;
  let candidate, base;
  try { candidate = new URL(urlString); base = new URL(site.url); } catch { return false; }
  if (!['http:', 'https:'].includes(candidate.protocol) || candidate.protocol !== base.protocol) return false;
  const candidateHost = candidate.hostname.toLowerCase();
  const baseHost = base.hostname.toLowerCase();
  if (candidateHost !== baseHost && !(rule.allowedSubdomains || []).includes(candidateHost)) return false;
  if (rule.scope !== 'path') return true;
  const prefix = rule.pathPrefix || base.pathname || '/';
  const normalized = prefix.length > 1 ? prefix.replace(/\/+$/, '') : '/';
  return normalized === '/' || candidate.pathname === normalized || candidate.pathname.startsWith(`${normalized}/`);
}
function bestMatchingSite(url, sites) {
  return sites.filter((site) => ruleMatches(url, site)).sort((a, b) => {
    const aRule = a.monitoringRule || {}, bRule = b.monitoringRule || {};
    const aSpecificity = (aRule.scope === 'path' ? (aRule.pathPrefix || '/').length : 0) + ((aRule.allowedSubdomains || []).includes(new URL(url).hostname) ? 1 : 0);
    const bSpecificity = (bRule.scope === 'path' ? (bRule.pathPrefix || '/').length : 0) + ((bRule.allowedSubdomains || []).includes(new URL(url).hostname) ? 1 : 0);
    return bSpecificity - aSpecificity;
  })[0] || null;
}

async function reconcileContentScripts() {
  const data = await storageGet({ sites: [] });
  const required = new Map();
  for (const site of Array.isArray(data.sites) ? data.sites : []) {
    if (!site.monitoringRule) continue;
    let base;
    try { base = new URL(site.url); } catch { continue; }
    const hosts = [base.hostname, ...(site.monitoringRule.allowedSubdomains || [])];
    for (const host of new Set(hosts)) {
      const pattern = matchPatternFor(base.protocol, host);
      if (!(await permissionContains([pattern]))) continue;
      const id = scriptIdFor(base.protocol, host);
      required.set(id, { id, matches: [pattern], js: ['content.js'], runAt: 'document_start', persistAcrossSessions: true, allFrames: false, world: 'ISOLATED' });
    }
  }

  const existing = await getRegisteredScripts();
  const current = new Map(existing.filter((script) => script.id.startsWith(SCRIPT_PREFIX)).map((script) => [script.id, script]));
  const staleIds = [...current.keys()].filter((id) => !required.has(id));
  if (staleIds.length) {
    await unregisterScripts(staleIds);
    // Unregistering prevents future injection. Stop any observer already running in an open tab too.
    const openTabs = await chrome.tabs.query({});
    await Promise.all(openTabs.filter((tab) => typeof tab.id === 'number').map((tab) =>
      chrome.tabs.sendMessage(tab.id, { type: 'LASTPAGE_STOP_OBSERVER' }).catch(() => undefined)));
  }
  const toRegister = [...required.values()].filter((script) => !current.has(script.id));
  if (toRegister.length) await registerScripts(toRegister);

  // Newly granted rules should also begin working in already-open authorized tabs.
  const tabs = await chrome.tabs.query({});
  const eligiblePatterns = [...required.values()].flatMap((script) => script.matches);
  for (const tab of tabs) {
    if (typeof tab.id !== 'number' || typeof tab.url !== 'string') continue;
    let tabUrl;
    try { tabUrl = new URL(tab.url); } catch { continue; }
    const exactPattern = matchPatternFor(tabUrl.protocol, tabUrl.hostname);
    if (!eligiblePatterns.includes(exactPattern)) continue;
    try { await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['content.js'] }); }
    catch { /* Browser-internal and restricted tabs cannot receive scripts. */ }
  }
}
function queueReconcile() {
  reconcileChain = reconcileChain.then(reconcileContentScripts).catch((error) => console.error('LastPage script reconciliation failed:', error));
  return reconcileChain;
}

async function handleUrlChange(message, sender) {
  await startupRecovery;
  if (!sender.tab || typeof sender.tab.id !== 'number' || sender.frameId !== 0 || typeof sender.url !== 'string' || typeof message.url !== 'string') return;
  let candidate, senderUrl;
  try { candidate = new URL(message.url); senderUrl = new URL(sender.url); } catch { return; }
  if (!['http:', 'https:'].includes(candidate.protocol) || candidate.origin !== senderUrl.origin) return;

  const data = await storageGet({ sites: [], records: [], tabSessions: {} });
  const sites = Array.isArray(data.sites) ? data.sites : [];
  const site = bestMatchingSite(candidate.href, sites);
  if (!site) return;
  // Enforce current host permission even if a content-script instance remains in an open tab after revocation.
  const permitted = await permissionContains([matchPatternFor(candidate.protocol, candidate.hostname)]);
  if (!permitted) return;
  const sessionMap = data.tabSessions && typeof data.tabSessions === 'object' ? data.tabSessions : {};
  const tabKey = String(sender.tab.id);
  const previousSession = sessionMap[tabKey];
  if (previousSession?.lastUrl === candidate.href && previousSession?.siteId === site.id) return;

  const now = new Date().toISOString();
  const sessionId = previousSession?.sessionId || crypto.randomUUID();
  const record = {
    id: crypto.randomUUID(),
    tabSessionId: sessionId,
    tabId: sender.tab.id,
    siteId: site.id,
    siteName: site.name,
    hostname: candidate.hostname.toLowerCase(),
    url: candidate.href,
    visitedAt: now,
    tabClosedAt: null
  };
  const records = Array.isArray(data.records) ? data.records : [];
  sessionMap[tabKey] = { sessionId, siteId: site.id, lastUrl: candidate.href, updatedAt: now };
  await storageSet({ records: [...records, record], tabSessions: sessionMap });
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type === 'LASTPAGE_URL_CHANGED') {
    queueStateMutation(() => handleUrlChange(message, sender), 'URL record').catch(() => undefined);
    return;
  }
  if (message?.type === 'LASTPAGE_DELETE_RECORD') {
    if (sender.id !== chrome.runtime.id || typeof message.recordId !== 'string') {
      sendResponse({ ok: false, error: 'Solicitação de exclusão inválida.' });
      return;
    }
    queueStateMutation(async () => {
      const data = await storageGet({ records: [] });
      const records = Array.isArray(data.records) ? data.records : [];
      if (!records.some((record) => record.id === message.recordId)) throw new Error('Esse registro não existe mais.');
      await storageSet({ records: records.filter((record) => record.id !== message.recordId) });
    }, 'record deletion').then(
      () => sendResponse({ ok: true }),
      (error) => sendResponse({ ok: false, error: error.message || 'Não foi possível excluir o registro.' })
    );
    return true;
  }
  if (message?.type === 'LASTPAGE_UPDATE_RECORD_CATEGORY') {
    if (sender.id !== chrome.runtime.id || typeof message.recordId !== 'string' || !['inherit', 'explicit'].includes(message.mode)) {
      sendResponse({ ok: false, error: 'Solicitação de edição inválida.' });
      return;
    }
    queueStateMutation(async () => {
      const data = await storageGet({ records: [], categories: [] });
      const records = Array.isArray(data.records) ? data.records : [];
      if (!records.some((record) => record.id === message.recordId)) throw new Error('Esse registro não existe mais.');
      const categoryId = message.categoryId;
      if (message.mode === 'explicit' && typeof categoryId === 'string' && !(data.categories || []).some((category) => category.id === categoryId)) {
        throw new Error('A categoria escolhida não existe mais. Atualize o painel e tente novamente.');
      }
      const updated = records.map((record) => {
        if (record.id !== message.recordId) return record;
        if (message.mode === 'inherit') {
          const { categoryId: _categoryId, ...withoutOverride } = record;
          return withoutOverride;
        }
        return { ...record, categoryId: typeof categoryId === 'string' && categoryId ? categoryId : null };
      });
      await storageSet({ records: updated });
    }, 'record category update').then(
      () => sendResponse({ ok: true }),
      (error) => sendResponse({ ok: false, error: error.message || 'Não foi possível atualizar a categoria do registro.' })
    );
    return true;
  }
  if (message?.type === 'LASTPAGE_DELETE_CATEGORY') {
    if (sender.id !== chrome.runtime.id || typeof message.categoryId !== 'string') {
      sendResponse({ ok: false, error: 'Solicitação de exclusão de categoria inválida.' });
      return;
    }
    queueStateMutation(async () => {
      const data = await storageGet({ categories: [], sites: [], records: [] });
      const categories = Array.isArray(data.categories) ? data.categories : [];
      if (!categories.some((category) => category.id === message.categoryId)) throw new Error('Essa categoria não existe mais.');
      const sites = (Array.isArray(data.sites) ? data.sites : []).map((site) =>
        site.categoryId === message.categoryId ? { ...site, categoryId: null, updatedAt: new Date().toISOString() } : site);
      const records = (Array.isArray(data.records) ? data.records : []).map((record) =>
        record.categoryId === message.categoryId ? { ...record, categoryId: null } : record);
      await storageSet({ categories: categories.filter((category) => category.id !== message.categoryId), sites, records });
    }, 'category deletion').then(
      () => sendResponse({ ok: true }),
      (error) => sendResponse({ ok: false, error: error.message || 'Não foi possível excluir a categoria.' })
    );
    return true;
  }
  if (message?.type === 'LASTPAGE_SAVE_RETENTION') {
    const retentionDays = String(message.retentionDays);
    if (sender.id !== chrome.runtime.id || !RETENTION_CHOICES.has(retentionDays)) {
      sendResponse({ ok: false, error: 'Período de retenção inválido.' });
      return;
    }
    queueStateMutation(async () => {
      const data = await storageGet({ settings: {}, records: [] });
      const settings = { ...(data.settings || {}), retentionDays };
      const records = Array.isArray(data.records) ? data.records : [];
      const days = retentionDays === 'never' ? 0 : Number(retentionDays);
      const cutoff = days ? Date.now() - days * 24 * 60 * 60 * 1000 : Infinity;
      const kept = days ? records.filter((record) => {
        if (!record.tabClosedAt) return true;
        const closedAt = Date.parse(record.tabClosedAt);
        return !Number.isFinite(closedAt) || closedAt > cutoff;
      }) : records;
      const deletedCount = records.length - kept.length;
      if (!Number.isInteger(message.confirmedDeleteCount) || message.confirmedDeleteCount !== deletedCount) {
        throw new Error('A quantidade de registros elegíveis mudou. Confira novamente o aviso antes de salvar.');
      }
      await storageSet({ settings, records: kept });
      await syncRetentionAlarm();
      return deletedCount;
    }, 'retention setting update').then(
      (deletedCount) => sendResponse({ ok: true, deletedCount }),
      (error) => sendResponse({ ok: false, error: error.message || 'Não foi possível salvar a retenção.' })
    );
    return true;
  }
});

async function markTabSessionClosed(tabId) {
  const data = await storageGet({ records: [], tabSessions: {} });
  const tabKey = String(tabId);
  const session = data.tabSessions?.[tabKey];
  if (!session) return;
  const now = new Date().toISOString();
  const records = (Array.isArray(data.records) ? data.records : []).map((record) =>
    record.tabSessionId === session.sessionId && !record.tabClosedAt ? { ...record, tabClosedAt: now } : record);
  const sessions = { ...(data.tabSessions || {}) };
  delete sessions[tabKey];
  await storageSet({ records, tabSessions: sessions });
  const settings = await storageGet({ settings: {} });
  await cleanupExpiredClosedRecords(String(settings.settings?.retentionDays || 'never'));
}

async function recoverPersistedSessions() {
  const [data, tabs] = await Promise.all([
    storageGet({ records: [], tabSessions: {}, settings: {} }),
    chrome.tabs.query({})
  ]);
  const openTabs = new Map(tabs.filter((tab) => typeof tab.id === 'number').map((tab) => [String(tab.id), tab]));
  const sessions = {};
  const sessionsToClose = new Set();
  for (const [tabKey, session] of Object.entries(data.tabSessions || {})) {
    const tab = openTabs.get(tabKey);
    // Tab IDs are temporary. Keep a session only when its current tab still has
    // the exact saved URL; otherwise close the old session and let navigation
    // create a fresh internal session ID.
    if (tab && typeof tab.url === 'string' && tab.url === session.lastUrl) sessions[tabKey] = session;
    else if (session?.sessionId) sessionsToClose.add(session.sessionId);
  }
  const now = new Date().toISOString();
  const records = (Array.isArray(data.records) ? data.records : []).map((record) =>
    sessionsToClose.has(record.tabSessionId) && !record.tabClosedAt ? { ...record, tabClosedAt: now } : record);
  await storageSet({ records, tabSessions: sessions });
  await cleanupExpiredClosedRecords(String(data.settings?.retentionDays || 'never'));
}

chrome.tabs.onRemoved.addListener((tabId) => {
  queueStateMutation(() => markTabSessionClosed(tabId), 'tab close handling').catch(() => undefined);
});

// tabs.onReplaced is not implemented by every browser (including Firefox).
// Guard it so an unavailable optional event cannot prevent the background from starting.
if (typeof chrome.tabs.onReplaced?.addListener === 'function') {
  chrome.tabs.onReplaced.addListener((addedTabId, removedTabId) => {
    queueStateMutation(async () => {
      const data = await storageGet({ tabSessions: {} });
      const sessions = { ...(data.tabSessions || {}) };
      const oldKey = String(removedTabId), newKey = String(addedTabId);
      if (sessions[oldKey]) { sessions[newKey] = sessions[oldKey]; delete sessions[oldKey]; await storageSet({ tabSessions: sessions }); }
    }, 'tab replacement handling').catch(() => undefined);
  });
}

chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName === 'local' && changes.sites) queueReconcile();
});
chrome.permissions.onAdded.addListener(() => queueReconcile());
chrome.permissions.onRemoved.addListener(() => queueReconcile());
chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name !== RETENTION_ALARM) return;
  queueStateMutation(async () => {
    const data = await storageGet({ settings: {} });
    return cleanupExpiredClosedRecords(String(data.settings?.retentionDays || 'never'));
  }, 'scheduled retention cleanup').catch(() => undefined);
});
chrome.runtime.onInstalled.addListener(() => {
  queueReconcile();
  syncRetentionAlarm().catch((error) => console.error('LastPage retention alarm setup failed:', error));
});
chrome.runtime.onStartup.addListener(() => {
  startupRecovery = queueStateMutation(async () => {
    await recoverPersistedSessions();
    await syncRetentionAlarm();
  }, 'browser startup recovery').catch(() => undefined);
  queueReconcile();
});
syncRetentionAlarm().catch((error) => console.error('LastPage retention alarm setup failed:', error));
queueReconcile();
