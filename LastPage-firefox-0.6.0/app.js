/* LastPage — comportamento do popup e painel.
   Os registros de sites ficam em chrome.storage.local; nenhum endereço é enviado para um servidor. */
(() => {
  const root = document.documentElement;
  const t = (text, params) => window.lastPageI18n?.t(text, params) || text;
  const languageSelect = document.querySelector('#language-select');
  if (languageSelect && window.lastPageI18n) {
    languageSelect.value = window.lastPageI18n.getLanguage();
    languageSelect.addEventListener('change', async () => {
      window.lastPageI18n.setLanguage(languageSelect.value);
      updateThemeLabels();
      await refreshSites();
    });
  }
  const themeButtons = document.querySelectorAll('.theme-toggle');
  const themeSelect = document.querySelector('#theme-select');
  const savedTheme = localStorage.getItem('lastpage-theme');
  const systemDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
  root.dataset.theme = savedTheme || (systemDark ? 'dark' : 'light');
  if (themeSelect) themeSelect.value = root.dataset.theme;

  const updateThemeLabels = () => {
    const label = t(root.dataset.theme === 'dark' ? 'Ativar tema claro' : 'Ativar tema escuro');
    themeButtons.forEach((button) => {
      button.setAttribute('aria-label', label);
      button.setAttribute('title', label);
    });
  };
  themeButtons.forEach((button) => button.addEventListener('click', () => {
    root.dataset.theme = root.dataset.theme === 'dark' ? 'light' : 'dark';
    localStorage.setItem('lastpage-theme', root.dataset.theme);
    if (themeSelect) themeSelect.value = root.dataset.theme;
    updateThemeLabels();
  }));
  themeSelect?.addEventListener('change', () => {
    root.dataset.theme = themeSelect.value === 'dark' ? 'dark' : 'light';
    localStorage.setItem('lastpage-theme', root.dataset.theme);
    updateThemeLabels();
  });
  updateThemeLabels();

  const popupMessage = document.querySelector('#popup-message');
  const dashboardMessage = document.querySelector('#dashboard-message');
  let messageTimer;
  let currentCategories = [];

  function showMessage(text, kind = 'success') {
    const target = dashboardMessage || popupMessage;
    if (!target) return;
    target.textContent = text;
    target.dataset.kind = kind === 'error' ? 'error' : 'success';
    target.hidden = false;
    clearTimeout(messageTimer);
    messageTimer = setTimeout(() => { target.hidden = true; }, 5000);
  }

  function parseWebAddress(rawValue) {
    const raw = rawValue.trim();
    if (!raw) throw new Error(t('Informe o endereço do site.'));
    // Não completamos esquemas implicitamente: exigir protocolo deixa o alvo visível e inequívoco.
    if (!/^https?:\/\//i.test(raw)) {
      throw new Error(t('O endereço deve começar com http:// ou https://.'));
    }
    let parsed;
    try { parsed = new URL(raw); } catch { throw new Error(t('Esse endereço não parece ser uma URL válida.')); }
    if (!['http:', 'https:'].includes(parsed.protocol) || !parsed.hostname || parsed.hostname.includes(' ')) {
      throw new Error(t('Use um endereço completo de site começando com http:// ou https://.'));
    }
    if (parsed.username || parsed.password) {
      throw new Error(t('Por segurança, URLs com usuário ou senha não podem ser cadastradas.'));
    }
    // Fragmentos (#...) não identificam o site monitorável, mas mantemos a URL digitada na lista.
    const href = parsed.href;
    return { href, hostname: parsed.hostname.toLowerCase() };
  }

  function safeGetSites() {
    return new Promise((resolve, reject) => {
      chrome.storage.local.get({ sites: [] }, (result) => {
        if (chrome.runtime.lastError) return reject(new Error(chrome.runtime.lastError.message));
        resolve(Array.isArray(result.sites) ? result.sites : []);
      });
    });
  }

  function saveLocal(values) {
    return new Promise((resolve, reject) => {
      chrome.storage.local.set(values, () => {
        if (chrome.runtime.lastError) return reject(new Error(chrome.runtime.lastError.message));
        resolve();
      });
    });
  }

  function saveSites(sites) { return saveLocal({ sites }); }
  function safeGetCategories() {
    return new Promise((resolve, reject) => {
      chrome.storage.local.get({ categories: [] }, (result) => {
        if (chrome.runtime.lastError) return reject(new Error(chrome.runtime.lastError.message));
        resolve(Array.isArray(result.categories) ? result.categories : []);
      });
    });
  }
  function saveCategories(categories) { return saveLocal({ categories }); }

  function safeGetRecords() {
    return new Promise((resolve, reject) => {
      chrome.storage.local.get({ records: [], tabSessions: {} }, (result) => {
        if (chrome.runtime.lastError) return reject(new Error(chrome.runtime.lastError.message));
        resolve({ records: Array.isArray(result.records) ? result.records : [], tabSessions: result.tabSessions || {} });
      });
    });
  }

  function makeRecordItem(record, compact = false, openSessionIds = new Set(), categoryLabel = t('Sem categoria')) {
    const item = document.createElement('li');
    item.className = compact ? 'popup-record-item' : 'record-card';
    const copy = document.createElement('span');
    copy.className = 'record-copy';
    const domain = document.createElement('strong');
    domain.textContent = record.hostname || t('Página monitorada');
    const url = document.createElement('span');
    url.className = 'record-url';
    url.textContent = record.url;
    const meta = document.createElement('span');
    meta.className = 'record-meta';
    const dateLocale = window.lastPageI18n?.getLanguage() === 'en' ? 'en-US' : 'pt-BR';
    const when = Number.isFinite(Date.parse(record.visitedAt)) ? new Date(record.visitedAt).toLocaleString(dateLocale) : t('Data indisponível');
    const tabState = openSessionIds.has(record.tabSessionId) ? t('Aba ainda aberta') : t('Aba fechada');
    meta.textContent = `${when} · ${tabState}`;
    const category = document.createElement('span');
    category.className = 'record-category';
    category.textContent = categoryLabel;
    copy.append(domain, url, meta, category);
    const actions = document.createElement('span');
    actions.className = 'record-actions';
    if (!compact) {
      const edit = document.createElement('button');
      edit.type = 'button'; edit.className = 'site-action'; edit.dataset.editRecord = record.id; edit.textContent = t('Editar');
      edit.setAttribute('aria-label', `Editar categoria do registro de ${record.url}`);
      actions.append(edit);
    }
    const button = document.createElement('button');
    button.type = 'button';
    button.className = compact ? 'record-open-button' : 'button button-secondary button-small record-open-button';
    button.dataset.openRecord = record.id;
    button.textContent = compact ? '↗' : t('Abrir em nova aba');
    button.setAttribute('aria-label', `Abrir ${record.url} em uma nova aba`);
    actions.append(button);
    if (!compact) {
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'site-action delete record-delete-button';
      remove.dataset.deleteRecord = record.id;
      remove.textContent = t('Excluir');
      remove.setAttribute('aria-label', `Excluir registro de ${record.url}`);
      actions.append(remove);
    }
    item.append(copy, actions);
    return item;
  }

  async function renderRecords(sites = [], categories = []) {
    const dashboardList = document.querySelector('#record-list');
    const popupList = document.querySelector('#popup-record-list');
    if (!dashboardList && !popupList) return;
    try {
      const { records, tabSessions } = await safeGetRecords();
      const sorted = records.slice().sort((a, b) => Date.parse(b.visitedAt) - Date.parse(a.visitedAt));
      const openSessionIds = new Set(Object.values(tabSessions).map((session) => session.sessionId));
      const siteById = new Map(sites.map((site) => [site.id, site]));
      const categoryById = new Map(categories.map((category) => [category.id, category.name]));
      const categoryForRecord = (record) => {
        const categoryId = Object.prototype.hasOwnProperty.call(record, 'categoryId') ? record.categoryId : siteById.get(record.siteId)?.categoryId;
        return categoryById.get(categoryId) || t('Sem categoria');
      };
      const dashboardCount = document.querySelector('#records-count');
      if (dashboardCount) dashboardCount.textContent = String(records.length);
      const dashboardEmpty = document.querySelector('#records-empty');
      if (dashboardEmpty) dashboardEmpty.hidden = records.length > 0;
      if (dashboardList) {
        dashboardList.replaceChildren();
        sorted.forEach((record) => dashboardList.append(makeRecordItem(record, false, openSessionIds, categoryForRecord(record))));
      }
      const popupCount = document.querySelector('#popup-record-count');
      if (popupCount) popupCount.textContent = String(records.length);
      const popupEmpty = document.querySelector('#popup-record-empty');
      if (popupEmpty) popupEmpty.hidden = records.length > 0;
      if (popupList) {
        popupList.replaceChildren();
        sorted.slice(0, 4).forEach((record) => popupList.append(makeRecordItem(record, true, openSessionIds, categoryForRecord(record))));
      }
    } catch (error) { showMessage(t('Não foi possível carregar as páginas: {error}', { error: error.message }), 'error'); }
  }

  document.querySelectorAll('[data-open-dashboard]').forEach((link) => {
    link.addEventListener('click', (event) => {
      // Use the Tabs API explicitly; the href remains as a graceful fallback.
      event.preventDefault();
      chrome.tabs.create({ url: chrome.runtime.getURL('dashboard.html'), active: true }, () => {
        if (chrome.runtime.lastError) showMessage(t('Não foi possível abrir o painel: {error}', { error: chrome.runtime.lastError.message }), 'error');
      });
    });
  });

  function sendBackgroundMutation(message) {
    return new Promise((resolve, reject) => {
      chrome.runtime.sendMessage(message, (response) => {
        if (chrome.runtime.lastError) return reject(new Error(chrome.runtime.lastError.message));
        if (!response?.ok) return reject(new Error(t(response?.error || 'A alteração não pôde ser concluída.')));
        resolve(response);
      });
    });
  }

  function requestRecordDeletion(recordId) {
    return sendBackgroundMutation({ type: 'LASTPAGE_DELETE_RECORD', recordId });
  }

  document.addEventListener('click', (event) => {
    const edit = event.target.closest('button[data-edit-record]');
    if (edit) {
      Promise.all([safeGetRecords(), safeGetSites()]).then(([{ records }, sites]) => {
        const record = records.find((item) => item.id === edit.dataset.editRecord);
        if (!record) throw new Error(t('Este registro não foi encontrado.'));
        openRecordDialog(record, sites.find((site) => site.id === record.siteId) || null);
      }).catch((error) => showMessage(t(error.message), 'error'));
      return;
    }
    const remove = event.target.closest('button[data-delete-record]');
    if (remove) {
      const recordId = remove.dataset.deleteRecord;
      if (!window.confirm(t('Excluir este registro de página? Essa ação não fecha a aba nem apaga outros registros.'))) return;
      requestRecordDeletion(recordId).then(async () => {
        await refreshSites();
        showMessage(t('Registro excluído. A aba e os demais registros não foram alterados.'));
      }).catch((error) => showMessage(t(error.message), 'error'));
      return;
    }
    const button = event.target.closest('button[data-open-record]');
    if (!button) return;
    safeGetRecords().then(({ records }) => {
      const record = records.find((item) => item.id === button.dataset.openRecord);
      if (!record) throw new Error(t('Este registro não foi encontrado.'));
      const url = new URL(record.url);
      if (!['http:', 'https:'].includes(url.protocol)) throw new Error(t('Este endereço não pode ser reaberto por segurança.'));
      chrome.tabs.create({ url: url.href, active: true }, () => {
        if (chrome.runtime.lastError) showMessage(t('Não foi possível abrir a página: {error}', { error: chrome.runtime.lastError.message }), 'error');
      });
    }).catch((error) => showMessage(t(error.message), 'error'));
  });

  function createSite({ name, url, title = '', categoryId = null }) {
    const parsed = parseWebAddress(url);
    const displayName = (name || '').trim() || (title || '').trim() || parsed.hostname;
    return {
      id: crypto.randomUUID(),
      name: displayName.slice(0, 80),
      url: parsed.href,
      hostname: parsed.hostname,
      categoryId: categoryId || null,
      createdAt: new Date().toISOString(),
      monitoringEnabled: false
    };
  }

  function renderPopupSites(sites, categories = []) {
    const list = document.querySelector('#popup-site-list');
    if (!list) return;
    const count = document.querySelector('#site-count');
    const empty = document.querySelector('#popup-empty');
    if (count) count.textContent = String(sites.length);
    if (empty) empty.hidden = sites.length > 0;
    list.replaceChildren();
    sites.slice().sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 3).forEach((site) => {
      const item = document.createElement('li');
      item.className = 'popup-site-item';
      const icon = document.createElement('span');
      icon.className = 'site-favicon';
      icon.setAttribute('aria-hidden', 'true');
      icon.textContent = (site.name || site.hostname || '?').trim().charAt(0).toUpperCase();
      const text = document.createElement('span');
      text.className = 'site-text';
      const name = document.createElement('strong');
      name.textContent = site.name;
      const host = document.createElement('span');
      host.textContent = site.hostname;
      const category = document.createElement('span');
      category.className = 'site-category-text';
      category.textContent = categories.find((item) => item.id === site.categoryId)?.name || t('Sem categoria');
      text.append(name, host, category);
      const tag = document.createElement('span');
      tag.className = 'pending-tag';
      tag.textContent = site.monitoringRule ? t('Regra salva') : t('Sem regra');
      item.append(icon, text, tag);
      list.append(item);
    });
  }

  function ruleOriginsFor(site, allowedSubdomains = []) {
    const base = new URL(site.url);
    const hosts = [base.hostname, ...allowedSubdomains];
    return [...new Set(hosts)].map((host) => `${base.protocol}//${host}/*`);
  }

  function parseAllowedSubdomains(rawValue, site) {
    const baseHost = new URL(site.url).hostname.toLowerCase();
    const entries = rawValue.split(/[\n,;]+/).map((host) => host.trim().toLowerCase().replace(/\.$/, '')).filter(Boolean);
    const normalized = [];
    for (const host of entries) {
      if (host.includes('://') || /[\s/?#@]/.test(host) || host.includes(':')) {
        throw new Error(t('“{host}” não parece ser apenas um hostname. Informe, por exemplo, drive.{baseHost}.', { host, baseHost }));
      }
      let parsed;
      try { parsed = new URL(`https://${host}/`); } catch { throw new Error(t('O subdomínio “{host}” não é válido.', { host })); }
      const canonicalHost = parsed.hostname.toLowerCase();
      if (canonicalHost === baseHost || !canonicalHost.endsWith(`.${baseHost}`)) {
        throw new Error(t('“{host}” não é um subdomínio de {baseHost}. Informe o hostname completo que termina em .{baseHost}.', { host, baseHost }));
      }
      normalized.push(canonicalHost);
    }
    return [...new Set(normalized)];
  }

  function permissionContains(origins) {
    return new Promise((resolve) => {
      chrome.permissions.contains({ origins }, (granted) => {
        resolve(!chrome.runtime.lastError && Boolean(granted));
      });
    });
  }

  async function renderDashboardSites(sites, categories = []) {
    const list = document.querySelector('#site-list');
    if (!list) return;
    const empty = document.querySelector('#dashboard-empty');
    const count = document.querySelector('#dashboard-site-count');
    if (empty) empty.hidden = sites.length > 0;
    if (count) count.textContent = `${sites.length} ${t(sites.length === 1 ? 'site' : 'sites')}`;
    list.replaceChildren();
    for (const site of sites.slice().sort((a, b) => b.createdAt.localeCompare(a.createdAt))) {
      const item = document.createElement('li'); item.className = 'site-card';
      const icon = document.createElement('span'); icon.className = 'site-favicon'; icon.setAttribute('aria-hidden', 'true');
      icon.textContent = (site.name || site.hostname || '?').trim().charAt(0).toUpperCase();
      const text = document.createElement('span'); text.className = 'site-text';
      const title = document.createElement('strong'); title.textContent = site.name;
      const address = document.createElement('span'); address.textContent = site.url;
      const meta = document.createElement('span'); meta.className = 'site-meta';
      const hostChip = document.createElement('span'); hostChip.textContent = site.hostname;
      const categoryChip = document.createElement('span');
      categoryChip.className = 'site-category-chip';
      categoryChip.textContent = categories.find((item) => item.id === site.categoryId)?.name || t('Sem categoria');
      const rule = site.monitoringRule;
      const stateChip = document.createElement('span');
      if (!rule) { stateChip.textContent = t('Regra não configurada'); }
      else {
        const origins = rule.permissionOrigins || ruleOriginsFor(site, rule.allowedSubdomains || []);
        const granted = await permissionContains(origins);
        stateChip.textContent = granted ? t('Captura ativa') : t('Regra salva · acesso pendente');
        stateChip.className = granted ? 'permission-granted' : 'permission-missing';
      }
      meta.append(hostChip, stateChip, categoryChip); text.append(title, address, meta);
      const actions = document.createElement('span'); actions.className = 'site-actions';
      const configure = document.createElement('button'); configure.type = 'button'; configure.className = 'site-action configure';
      configure.dataset.action = 'configure'; configure.dataset.siteId = site.id; configure.textContent = rule ? t('Regras') : t('Configurar');
      configure.setAttribute('aria-label', t('Configurar monitoramento de {name}', { name: site.name }));
      const edit = document.createElement('button'); edit.type = 'button'; edit.className = 'site-action'; edit.dataset.action = 'edit'; edit.dataset.siteId = site.id;
      edit.textContent = t('Editar'); edit.setAttribute('aria-label', t('Editar {name}', { name: site.name }));
      const remove = document.createElement('button'); remove.type = 'button'; remove.className = 'site-action delete'; remove.dataset.action = 'delete'; remove.dataset.siteId = site.id;
      remove.textContent = t('Remover'); remove.setAttribute('aria-label', t('Remover {name}', { name: site.name }));
      actions.append(configure, edit, remove); item.append(icon, text, actions); list.append(item);
    }
  }

  function renderCategories(categories, sites) {
    const list = document.querySelector('#category-list');
    if (!list) return;
    const empty = document.querySelector('#category-empty');
    const count = document.querySelector('#category-count');
    const navCount = document.querySelector('#category-nav-count');
    if (empty) empty.hidden = categories.length > 0;
    if (count) count.textContent = `${categories.length} ${t(categories.length === 1 ? 'categoria' : 'categorias')}`;
    if (navCount) navCount.textContent = String(categories.length);
    list.replaceChildren();
    for (const category of categories.slice().sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'))) {
      const item = document.createElement('li'); item.className = 'category-card';
      const copy = document.createElement('span'); copy.className = 'category-copy';
      const title = document.createElement('strong'); title.textContent = category.name;
      const total = sites.filter((site) => site.categoryId === category.id).length;
      const detail = document.createElement('span'); detail.textContent = `${total} ${t(total === 1 ? 'site associado' : 'sites associados')}`;
      copy.append(title, detail);
      const actions = document.createElement('span'); actions.className = 'category-actions';
      const edit = document.createElement('button'); edit.type = 'button'; edit.className = 'site-action'; edit.dataset.categoryAction = 'edit'; edit.dataset.categoryId = category.id; edit.textContent = t('Editar');
      const remove = document.createElement('button'); remove.type = 'button'; remove.className = 'site-action delete'; remove.dataset.categoryAction = 'delete'; remove.dataset.categoryId = category.id; remove.textContent = t('Excluir');
      actions.append(edit, remove); item.append(copy, actions); list.append(item);
    }
  }

  async function refreshSites() {
    try {
      const [sites, categories] = await Promise.all([safeGetSites(), safeGetCategories()]);
      currentCategories = categories;
      renderPopupSites(sites, categories);
      await renderDashboardSites(sites, categories);
      await renderPermissionSettings(sites);
      renderCategories(categories, sites);
      await renderRecords(sites, categories);
    } catch (error) {
      showMessage(t('Não foi possível carregar os sites e categorias: {error}', { error: error.message }), 'error');
    }
  }

  async function getCurrentTab() {
    return new Promise((resolve, reject) => {
      chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
        if (chrome.runtime.lastError) return reject(new Error(chrome.runtime.lastError.message));
        if (!tabs || !tabs[0]) return reject(new Error(t('Não consegui identificar a aba atual.')));
        resolve(tabs[0]);
      });
    });
  }

  async function addCurrentPage() {
    try {
      const tab = await getCurrentTab();
      if (!tab.url) throw new Error(t('O Chrome não forneceu o endereço desta aba.'));
      const site = createSite({ name: '', url: tab.url, title: tab.title || '' });
      const sites = await safeGetSites();
      if (sites.some((existing) => existing.url === site.url)) {
        showMessage(t('Esse endereço exato já está cadastrado.'), 'error');
        return;
      }
      await saveSites([site, ...sites]);
      await refreshSites();
      showMessage(t('“{name}” foi adicionado. O monitoramento ainda não está ativo.', { name: site.name }));
    } catch (error) {
      showMessage(t(error.message || 'Não foi possível adicionar esta página. Tente cadastrar um endereço https:// manualmente.'), 'error');
    }
  }

  const addCurrentButtons = [document.querySelector('#add-current-page'), document.querySelector('#add-current-dashboard')].filter(Boolean);
  addCurrentButtons.forEach((button) => button.addEventListener('click', addCurrentPage));

  const dialog = document.querySelector('#site-dialog');
  const form = document.querySelector('#site-form');
  const nameInput = document.querySelector('#site-name');
  const categorySelect = document.querySelector('#site-category');
  const urlInput = document.querySelector('#site-url');
  const formError = document.querySelector('#form-error');
  let editingId = null;

  function clearFormError() {
    if (!formError) return;
    formError.hidden = true;
    formError.textContent = '';
    urlInput?.removeAttribute('aria-invalid');
  }

  function openDialog(site = null) {
    if (!dialog || !form) return;
    editingId = site?.id || null;
    form.reset();
    clearFormError();
    if (categorySelect) {
      categorySelect.replaceChildren(new Option(t('Sem categoria'), ''));
      currentCategories.forEach((category) => {
        const option = document.createElement('option'); option.value = category.id; option.textContent = category.name; categorySelect.append(option);
      });
      categorySelect.value = site?.categoryId || '';
    }
    document.querySelector('#dialog-title').textContent = site ? t('Editar site') : t('Adicionar site');
    document.querySelector('#save-site').textContent = site ? t('Salvar alterações') : t('Salvar site');
    nameInput.value = site?.name || '';
    urlInput.value = site?.url || '';
    dialog.showModal();
    (site ? nameInput : urlInput).focus();
  }

  document.querySelectorAll('#open-add-site, #empty-add-site').forEach((button) => button.addEventListener('click', () => openDialog()));
  document.querySelector('.dialog-close')?.addEventListener('click', () => dialog.close());
  document.querySelector('#cancel-dialog')?.addEventListener('click', () => dialog.close());
  dialog?.addEventListener('click', (event) => {
    if (event.target === dialog) dialog.close();
  });
  dialog?.addEventListener('close', clearFormError);
  urlInput?.addEventListener('input', clearFormError);

  form?.addEventListener('submit', async (event) => {
    event.preventDefault();
    clearFormError();
    let parsed;
    try { parsed = parseWebAddress(urlInput.value); }
    catch (error) {
      formError.textContent = error.message;
      formError.hidden = false;
      urlInput.setAttribute('aria-invalid', 'true');
      urlInput.focus();
      return;
    }
    try {
      const sites = await safeGetSites();
      const duplicate = sites.find((site) => site.url === parsed.href && site.id !== editingId);
      if (duplicate) {
        formError.textContent = t('Esse endereço exato já está cadastrado. Edite o cadastro existente ou informe outro endereço.');
        formError.hidden = false;
        urlInput.setAttribute('aria-invalid', 'true');
        urlInput.focus();
        return;
      }
      const name = nameInput.value.trim() || parsed.hostname;
      if (editingId) {
        const previousSite = sites.find((site) => site.id === editingId);
        const addressChanged = previousSite && previousSite.url !== parsed.href;
        const previousOrigins = addressChanged ? (previousSite.monitoringRule?.permissionOrigins || []) : [];
        const updated = sites.map((site) => site.id === editingId ? { ...site, name: name.slice(0, 80), url: parsed.href, hostname: parsed.hostname, categoryId: categorySelect?.value || null, updatedAt: new Date().toISOString(), ...(addressChanged ? { monitoringRule: null, monitoringEnabled: false } : {}) } : site);
        await saveSites(updated);
        if (addressChanged) await removeUnusedSiteOrigins(updated, previousOrigins);
        showMessage(addressChanged ? t('“{name}” foi atualizado. A regra anterior foi removida porque o endereço mudou.', { name }) : t('“{name}” foi atualizado.', { name }));
      } else {
        const site = createSite({ name, url: parsed.href, categoryId: categorySelect?.value || null });
        await saveSites([site, ...sites]);
        showMessage(t('“{name}” foi cadastrado. O monitoramento ainda não está ativo.', { name: site.name }));
      }
      dialog.close();
      await refreshSites();
    } catch (error) {
      formError.textContent = t('Não foi possível salvar: {error}', { error: error.message });
      formError.hidden = false;
    }
  });

  const categoryDialog = document.querySelector('#category-dialog');
  const categoryForm = document.querySelector('#category-form');
  const categoryNameInput = document.querySelector('#category-name');
  const categoryError = document.querySelector('#category-error');
  let editingCategoryId = null;

  function openCategoryDialog(category = null) {
    if (!categoryDialog || !categoryForm) return;
    editingCategoryId = category?.id || null;
    categoryForm.reset();
    categoryError.hidden = true; categoryError.textContent = '';
    document.querySelector('#category-dialog-title').textContent = category ? t('Editar categoria') : t('Nova categoria');
    document.querySelector('#save-category').textContent = category ? t('Salvar alterações') : t('Salvar categoria');
    categoryNameInput.value = category?.name || '';
    categoryDialog.showModal();
    categoryNameInput.focus();
  }

  document.querySelector('#open-add-category')?.addEventListener('click', () => openCategoryDialog());
  document.querySelector('.category-dialog-close')?.addEventListener('click', () => categoryDialog.close());
  document.querySelector('#cancel-category')?.addEventListener('click', () => categoryDialog.close());
  categoryNameInput?.addEventListener('input', () => { categoryError.hidden = true; categoryError.textContent = ''; });
  categoryDialog?.addEventListener('click', (event) => { if (event.target === categoryDialog) categoryDialog.close(); });
  categoryForm?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const name = categoryNameInput.value.trim();
    const duplicate = currentCategories.find((item) => item.id !== editingCategoryId && item.name.toLocaleLowerCase('pt-BR') === name.toLocaleLowerCase('pt-BR'));
    if (!name) { categoryError.textContent = t('Informe um nome para a categoria.'); categoryError.hidden = false; return; }
    if (name.toLocaleLowerCase('pt-BR') === 'sem categoria') { categoryError.textContent = t('“Sem categoria” é reservado para sites e registros sem classificação.'); categoryError.hidden = false; return; }
    if (duplicate) { categoryError.textContent = t('Já existe uma categoria com esse nome.'); categoryError.hidden = false; return; }
    try {
      const categories = editingCategoryId
        ? currentCategories.map((item) => item.id === editingCategoryId ? { ...item, name, updatedAt: new Date().toISOString() } : item)
        : [...currentCategories, { id: crypto.randomUUID(), name, createdAt: new Date().toISOString() }];
      await saveCategories(categories);
      categoryDialog.close();
      await refreshSites();
      showMessage(t(editingCategoryId ? 'Categoria atualizada.' : 'Categoria criada.'));
    } catch (error) { categoryError.textContent = t('Não foi possível salvar: {error}', { error: error.message }); categoryError.hidden = false; }
  });

  const recordDialog = document.querySelector('#record-dialog');
  const recordForm = document.querySelector('#record-form');
  const recordCategorySelect = document.querySelector('#record-category');
  const recordEditUrl = document.querySelector('#record-edit-url');
  const recordError = document.querySelector('#record-error');
  let editingRecordId = null;

  function openRecordDialog(record, site) {
    if (!recordDialog || !recordForm || !recordCategorySelect) return;
    editingRecordId = record.id;
    recordError.hidden = true; recordError.textContent = '';
    recordEditUrl.textContent = record.url;
    recordCategorySelect.replaceChildren();
    const inherit = document.createElement('option'); inherit.value = '__site'; inherit.textContent = t('Usar categoria do site'); recordCategorySelect.append(inherit);
    const uncategorized = document.createElement('option'); uncategorized.value = ''; uncategorized.textContent = t('Sem categoria'); recordCategorySelect.append(uncategorized);
    currentCategories.forEach((category) => {
      const option = document.createElement('option'); option.value = category.id; option.textContent = category.name; recordCategorySelect.append(option);
    });
    if (Object.prototype.hasOwnProperty.call(record, 'categoryId')) recordCategorySelect.value = record.categoryId || '';
    else recordCategorySelect.value = site?.categoryId || '__site';
    recordDialog.showModal();
    recordCategorySelect.focus();
  }

  document.querySelector('.record-dialog-close')?.addEventListener('click', () => recordDialog.close());
  document.querySelector('#cancel-record')?.addEventListener('click', () => recordDialog.close());
  recordDialog?.addEventListener('click', (event) => { if (event.target === recordDialog) recordDialog.close(); });
  recordForm?.addEventListener('submit', async (event) => {
    event.preventDefault();
    const value = recordCategorySelect.value;
    try {
      await sendBackgroundMutation({
        type: 'LASTPAGE_UPDATE_RECORD_CATEGORY',
        recordId: editingRecordId,
        mode: value === '__site' ? 'inherit' : 'explicit',
        categoryId: value || null
      });
      recordDialog.close();
      await refreshSites();
      showMessage(t('Categoria do registro atualizada. O endereço e a data da visita foram mantidos.'));
    } catch (error) { recordError.textContent = t(error.message); recordError.hidden = false; }
  });

  document.querySelector('#category-list')?.addEventListener('click', async (event) => {
    const button = event.target.closest('button[data-category-action]');
    if (!button) return;
    const category = currentCategories.find((item) => item.id === button.dataset.categoryId);
    if (!category) { await refreshSites(); return; }
    if (button.dataset.categoryAction === 'edit') { openCategoryDialog(category); return; }
    const confirmed = window.confirm(t('Excluir a categoria “{name}”? Os sites associados serão movidos para “Sem categoria”. Os sites e registros não serão excluídos.', { name: category.name }));
    if (!confirmed) return;
    try {
      await sendBackgroundMutation({ type: 'LASTPAGE_DELETE_CATEGORY', categoryId: category.id });
      await refreshSites();
      showMessage(t('Categoria removida. Sites e registros foram mantidos sem categoria.'));
    } catch (error) { showMessage(t('Não foi possível excluir a categoria: {error}', { error: error.message }), 'error'); }
  });

  document.querySelector('#site-list')?.addEventListener('click', async (event) => {
    const button = event.target.closest('button[data-action]');
    if (!button) return;
    const sites = await safeGetSites();
    const site = sites.find((item) => item.id === button.dataset.siteId);
    if (!site) { await refreshSites(); return; }
    if (button.dataset.action === 'configure') { openRuleDialog(site); return; }
    if (button.dataset.action === 'edit') { openDialog(site); return; }
    if (button.dataset.action === 'delete') {
      const confirmed = window.confirm(t('Remover “{name}” da lista de sites cadastrados? Esta ação não apaga outros dados.', { name: site.name }));
      if (!confirmed) return;
      try {
        const remaining = sites.filter((item) => item.id !== site.id);
        await saveSites(remaining);
        await removeUnusedSiteOrigins(remaining, site.monitoringRule?.permissionOrigins || []);
        await refreshSites();
        showMessage(t('“{name}” foi removido.', { name: site.name }));
      } catch (error) { showMessage(t('Não foi possível remover o site: {error}', { error: error.message }), 'error'); }
    }
  });

  function safeGetSettings() {
    return new Promise((resolve, reject) => {
      chrome.storage.local.get({ settings: {} }, (result) => {
        if (chrome.runtime.lastError) return reject(new Error(chrome.runtime.lastError.message));
        resolve(result.settings && typeof result.settings === 'object' ? result.settings : {});
      });
    });
  }

  const retentionSelect = document.querySelector('#retention-select');
  const retentionStatus = document.querySelector('#retention-status');
  if (retentionSelect) {
    safeGetSettings().then((settings) => {
      retentionSelect.value = ['7', '30', '90', '180', '365', 'never'].includes(String(settings.retentionDays))
        ? String(settings.retentionDays) : 'never';
    }).catch((error) => { if (retentionStatus) retentionStatus.textContent = t('Não foi possível carregar a retenção: {error}', { error: error.message }); });

    document.querySelector('#save-retention')?.addEventListener('click', async () => {
      const retentionDays = retentionSelect.value;
      try {
        const [settings, data] = await Promise.all([
          safeGetSettings(),
          new Promise((resolve, reject) => chrome.storage.local.get({ records: [] }, (result) => {
            if (chrome.runtime.lastError) reject(new Error(chrome.runtime.lastError.message));
            else resolve(result);
          }))
        ]);
        if (String(settings.retentionDays || 'never') === retentionDays) {
          if (retentionStatus) retentionStatus.textContent = t('Essa opção já está selecionada.');
          return;
        }
        const days = retentionDays === 'never' ? 0 : Number(retentionDays);
        const cutoff = days ? Date.now() - days * 24 * 60 * 60 * 1000 : Infinity;
        const wouldDelete = days ? (Array.isArray(data.records) ? data.records : []).filter((record) => {
          if (!record.tabClosedAt) return false;
          const closedAt = Date.parse(record.tabClosedAt);
          return Number.isFinite(closedAt) && closedAt <= cutoff;
        }).length : 0;
        if (wouldDelete && !window.confirm(t('A retenção escolhida removerá permanentemente {count} registro(s) de abas fechadas que ultrapassaram {days} dias. Registros de abas abertas serão preservados. Deseja continuar?', { count: wouldDelete, days }))) return;
        const result = await sendBackgroundMutation({ type: 'LASTPAGE_SAVE_RETENTION', retentionDays, confirmedDeleteCount: wouldDelete });
        if (retentionStatus) retentionStatus.textContent = result.deletedCount
          ? t('Retenção salva. {count} registro(s) expirado(s) foram excluídos.', { count: result.deletedCount })
          : t('Retenção salva. Nenhum registro precisou ser excluído agora.');
      } catch (error) {
        if (retentionStatus) retentionStatus.textContent = t('Não foi possível salvar a retenção: {error}', { error: error.message });
      }
    });
  }

  async function renderPermissionSettings(sites) {
    const list = document.querySelector('#permission-list');
    const empty = document.querySelector('#permissions-empty');
    if (!list || !empty) return;
    const entries = new Map();
    for (const site of sites) {
      if (!site.monitoringRule) continue;
      const origins = site.monitoringRule.permissionOrigins || ruleOriginsFor(site, site.monitoringRule.allowedSubdomains || []);
      for (const origin of origins) {
        if (!entries.has(origin)) entries.set(origin, []);
        entries.get(origin).push(site.name);
      }
    }
    list.replaceChildren();
    empty.hidden = entries.size > 0;
    for (const [origin, siteNames] of entries) {
      const granted = await permissionContains([origin]);
      const item = document.createElement('li'); item.className = 'permission-card';
      const copy = document.createElement('span'); copy.className = 'permission-copy';
      let hostLabel = origin;
      try { hostLabel = new URL(origin.replace(/\*$/, '')).host; } catch { /* Keep the declared permission pattern visible. */ }
      const host = document.createElement('strong'); host.textContent = hostLabel;
      const usedBy = document.createElement('span'); usedBy.textContent = t('Configurado para: {names}', { names: siteNames.join(', ') });
      copy.append(host, usedBy);
      const status = document.createElement('span'); status.className = granted ? 'permission-status granted' : 'permission-status missing';
      status.textContent = granted ? t('Acesso concedido') : t('Acesso não concedido');
      const action = document.createElement('button'); action.type = 'button'; action.className = granted ? 'site-action delete' : 'site-action configure';
      action.dataset.permissionOrigin = origin; action.dataset.permissionAction = granted ? 'remove' : 'request';
      action.textContent = granted ? t('Revogar acesso') : t('Conceder acesso');
      item.append(copy, status, action); list.append(item);
    }
  }

  document.querySelector('#permission-list')?.addEventListener('click', (event) => {
    const button = event.target.closest('button[data-permission-origin]');
    if (!button) return;
    const origin = button.dataset.permissionOrigin;
    if (button.dataset.permissionAction === 'request') {
      // Keep the permission request directly within the user's click gesture, as required by Chrome.
      const request = new Promise((resolve, reject) => chrome.permissions.request({ origins: [origin] }, (granted) => {
        if (chrome.runtime.lastError) reject(new Error(chrome.runtime.lastError.message));
        else resolve(Boolean(granted));
      }));
      request.then(async (granted) => {
        showMessage(t(granted ? 'Acesso concedido para este host.' : 'O acesso não foi concedido. Nenhuma página será capturada neste host.'), granted ? 'success' : 'error');
        await refreshSites();
      }).catch((error) => showMessage(t('Não foi possível solicitar o acesso: {error}', { error: error.message }), 'error'));
      return;
    }
    const host = (() => { try { return new URL(origin.replace(/\*$/, '')).host; } catch { return origin; } })();
    if (!window.confirm(t('Revogar o acesso a {host}? A captura será interrompida para todos os sites que usam esta permissão. Regras e registros existentes serão mantidos.', { host }))) return;
    chrome.permissions.remove({ origins: [origin] }, async (removed) => {
      if (chrome.runtime.lastError || !removed) {
        showMessage(t('Não foi possível revogar a permissão: {error}', { error: chrome.runtime.lastError?.message || t('o Chrome não confirmou a revogação.') }), 'error');
        return;
      }
      showMessage(t('Acesso revogado para {host}. Regras e registros existentes foram mantidos.', { host }));
      await refreshSites();
    });
  });


  async function removeUnusedSiteOrigins(remainingSites, candidateOrigins) {
    if (!candidateOrigins?.length) return;
    const stillUsed = new Set(remainingSites.flatMap((site) => site.monitoringRule?.permissionOrigins || []));
    const unused = [...new Set(candidateOrigins)].filter((origin) => !stillUsed.has(origin));
    if (!unused.length) return;
    await new Promise((resolve) => chrome.permissions.remove({ origins: unused }, () => resolve(Boolean(!chrome.runtime.lastError))));
  }

  function pathPrefixFromInput(value) {
    const path = value.trim();
    if (!path.startsWith('/') || path.startsWith('//') || /[?#]/.test(path)) {
      throw new Error(t('O caminho deve começar com uma única / e não pode incluir ?consulta ou #fragmento.'));
    }
    let normalized;
    try { normalized = new URL(path, 'https://lastpage.invalid').pathname; }
    catch { throw new Error(t('Informe um caminho válido.')); }
    return normalized.length > 1 ? normalized.replace(/\/+$/, '') : '/';
  }

  function candidateMatchesRule(candidateValue, site, rule) {
    const candidate = new URL(candidateValue);
    const base = new URL(site.url);
    if (!['http:', 'https:'].includes(candidate.protocol) || candidate.protocol !== base.protocol) return false;
    const baseHost = base.hostname.toLowerCase();
    const candidateHost = candidate.hostname.toLowerCase();
    const exactHost = candidateHost === baseHost;
    const explicitlyAllowed = (rule.allowedSubdomains || []).includes(candidateHost);
    if (!exactHost && !explicitlyAllowed) return false;
    if (rule.scope === 'domain') return true;
    const prefix = rule.pathPrefix || base.pathname;
    const cleanPrefix = prefix.length > 1 ? prefix.replace(/\/+$/, '') : '/';
    return cleanPrefix === '/' || candidate.pathname === cleanPrefix || candidate.pathname.startsWith(`${cleanPrefix}/`);
  }

  const ruleDialog = document.querySelector('#rule-dialog');
  const ruleForm = document.querySelector('#rule-form');
  const rulePath = document.querySelector('#rule-path');
  const pathConfig = document.querySelector('#path-config');
  const ruleError = document.querySelector('#rule-error');
  const ruleTestUrl = document.querySelector('#rule-test-url');
  const ruleTestResult = document.querySelector('#rule-test-result');
  let ruleSiteId = null;
  let activeRuleSite = null;

  function selectedRuleScope() {
    return ruleForm?.querySelector('input[name="scope"]:checked')?.value || 'domain';
  }

  function openRuleDialog(site) {
    if (!ruleDialog || !ruleForm) return;
    ruleSiteId = site.id;
    activeRuleSite = site;
    ruleForm.reset();
    ruleError.hidden = true;
    ruleError.textContent = '';
    document.querySelector('#rule-site-name').textContent = site.name;
    document.querySelector('#rule-site-host').textContent = site.hostname;
    const rule = site.monitoringRule;
    ruleForm.querySelector(`input[name="scope"][value="${rule?.scope || 'domain'}"]`).checked = true;
    document.querySelector('#authorized-subdomains').value = (rule?.allowedSubdomains || []).join('\n');
    const parsedBase = new URL(site.url);
    rulePath.value = rule?.pathPrefix || (parsedBase.pathname === '/' ? '' : parsedBase.pathname);
    pathConfig.hidden = selectedRuleScope() !== 'path';
    ruleTestUrl.value = '';
    ruleTestResult.textContent = t('A verificação acontece localmente, sem abrir nem enviar o endereço.');
    ruleTestResult.className = 'field-help';
    ruleDialog.showModal();
  }

  ruleForm?.querySelectorAll('input[name="scope"]').forEach((radio) => radio.addEventListener('change', () => {
    pathConfig.hidden = selectedRuleScope() !== 'path';
  }));
  document.querySelector('.rule-dialog-close')?.addEventListener('click', () => ruleDialog.close());
  document.querySelector('#cancel-rule')?.addEventListener('click', () => ruleDialog.close());
  ruleDialog?.addEventListener('click', (event) => { if (event.target === ruleDialog) ruleDialog.close(); });

  document.querySelector('#test-rule')?.addEventListener('click', () => {
    try {
      if (!ruleTestUrl.value.trim()) throw new Error(t('Digite um endereço para testar.'));
      const candidate = parseWebAddress(ruleTestUrl.value);
      safeGetSites().then((allSites) => {
        const site = allSites.find((item) => item.id === ruleSiteId);
        if (!site) throw new Error(t('O site não está mais na lista.'));
        const scope = selectedRuleScope();
        const rule = { scope, allowedSubdomains: parseAllowedSubdomains(document.querySelector('#authorized-subdomains').value, site),
          pathPrefix: scope === 'path' ? pathPrefixFromInput(rulePath.value || new URL(site.url).pathname) : '/' };
        const matched = candidateMatchesRule(candidate.href, site, rule);
        ruleTestResult.textContent = t(matched ? 'Corresponde: o endereço passa por esta regra.' : 'Não corresponde: este endereço fica fora desta regra.');
        ruleTestResult.className = `field-help ${matched ? 'match-yes' : 'match-no'}`;
      }).catch((error) => { ruleTestResult.textContent = t(error.message); ruleTestResult.className = 'field-help match-no'; });
    } catch (error) { ruleTestResult.textContent = t(error.message); ruleTestResult.className = 'field-help match-no'; }
  });

  function requestHostPermission(origins) {
    // Esta chamada ocorre diretamente no submit acionado pelo usuário, como exige Chrome.
    return new Promise((resolve, reject) => {
      chrome.permissions.request({ origins }, (granted) => {
        if (chrome.runtime.lastError) reject(new Error(chrome.runtime.lastError.message));
        else resolve(Boolean(granted));
      });
    });
  }

  ruleForm?.addEventListener('submit', async (event) => {
    event.preventDefault();
    ruleError.hidden = true; ruleError.textContent = '';
    try {
      const site = activeRuleSite;
      if (!site) throw new Error(t('Este site não está mais cadastrado. Feche e reabra a configuração.'));
      const scope = selectedRuleScope();
      const pathPrefix = scope === 'path' ? pathPrefixFromInput(rulePath.value || new URL(site.url).pathname) : '/';
      const allowedSubdomains = parseAllowedSubdomains(document.querySelector('#authorized-subdomains').value, site);
      const permissionOrigins = ruleOriginsFor(site, allowedSubdomains);
      // Chamada imediatamente no submit, antes de qualquer await, para preservar o gesto do usuário.
      const accessPromise = requestHostPermission(permissionOrigins);
      let accessGranted = false;
      let permissionError = '';
      try { accessGranted = await accessPromise; }
      catch (error) { permissionError = error.message; }
      const sites = await safeGetSites();
      const updatedSites = sites.map((item) => item.id === site.id ? {
        ...item,
        monitoringEnabled: false,
        monitoringRule: { scope, pathPrefix, allowedSubdomains, permissionOrigins, configuredAt: new Date().toISOString() }
      } : item);
      await saveSites(updatedSites);
      await removeUnusedSiteOrigins(updatedSites, site.monitoringRule?.permissionOrigins || []);
      ruleDialog.close();
      await refreshSites();
      if (accessGranted) {
        showMessage(t('Regra salva e acesso concedido. As URLs dentro do escopo configurado serão registradas localmente.'));
      } else {
        showMessage(t('Regra salva, mas sem permissão do Chrome; nada será acompanhado. {message}', { message: permissionError || t('Você pode autorizar novamente ao editar a regra.') }), 'error');
      }
    } catch (error) {
      ruleError.textContent = t(error.message || 'Não foi possível salvar a regra.');
      ruleError.hidden = false;
    }
  });

  chrome.permissions?.onAdded?.addListener(() => refreshSites());
  chrome.permissions?.onRemoved?.addListener(() => refreshSites());

  chrome.storage?.onChanged?.addListener((changes, areaName) => {
    if (areaName === 'local' && (changes.sites || changes.records || changes.tabSessions || changes.categories || changes.settings)) refreshSites();
  });
  refreshSites();
})();
