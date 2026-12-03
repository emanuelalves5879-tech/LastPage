/* LastPage capture agent.
   Runs only on explicitly authorized hosts. Sends URL changes only; it does not inspect DOM, forms, or page text. */
(() => {
  const guard = '__lastpageCaptureAgentV1__';
  if (globalThis[guard]) return;
  globalThis[guard] = true;

  let lastSent = '';
  let timer = 0;
  let stopped = false;

  function reportCurrentUrl() {
    if (stopped) return;
    const url = window.location.href;
    if (url === lastSent) return;
    lastSent = url;
    // Do not even forward the URL unless a saved rule includes this exact host and path.
    chrome.storage.local.get({ sites: [] }, (data) => {
      if (chrome.runtime.lastError) return;
      let candidate;
      try { candidate = new URL(url); } catch { return; }
      const matches = (Array.isArray(data.sites) ? data.sites : []).some((site) => {
        if (!site.monitoringRule) return false;
        let base;
        try { base = new URL(site.url); } catch { return false; }
        if (candidate.protocol !== base.protocol) return false;
        const host = candidate.hostname.toLowerCase();
        const baseHost = base.hostname.toLowerCase();
        if (host !== baseHost && !(site.monitoringRule.allowedSubdomains || []).includes(host)) return false;
        if (site.monitoringRule.scope !== 'path') return true;
        const prefix = site.monitoringRule.pathPrefix || base.pathname || '/';
        const normalized = prefix.length > 1 ? prefix.replace(/\/+$/, '') : '/';
        return normalized === '/' || candidate.pathname === normalized || candidate.pathname.startsWith(`${normalized}/`);
      });
      if (!matches) return;
      chrome.runtime.sendMessage({ type: 'LASTPAGE_URL_CHANGED', url }, () => {
        // Ignore a closed/reloaded extension context; the next navigation will report again.
        void chrome.runtime.lastError;
      });
    });
  }

  function scheduleReport() {
    if (stopped) return;
    window.clearTimeout(timer);
    timer = window.setTimeout(reportCurrentUrl, 60);
  }

  function stopObserving() {
    stopped = true;
    window.clearTimeout(timer);
    if (window.navigation?.removeEventListener) window.navigation.removeEventListener('currententrychange', scheduleReport);
    window.removeEventListener('popstate', scheduleReport);
    window.removeEventListener('hashchange', scheduleReport);
    chrome.runtime.onMessage.removeListener(onControlMessage);
    delete globalThis[guard];
  }

  function onControlMessage(message) {
    if (message?.type === 'LASTPAGE_STOP_OBSERVER') stopObserving();
  }
  chrome.runtime.onMessage.addListener(onControlMessage);

  // Initial document URL. The background validates the site rule before storing it.
  reportCurrentUrl();

  // currententrychange covers History API and same-document navigations in current Chrome.
  if (window.navigation?.addEventListener) {
    window.navigation.addEventListener('currententrychange', scheduleReport);
  }

  // Fallback signals cover hash traversal and older browser behavior where available.
  window.addEventListener('popstate', scheduleReport, { passive: true });
  window.addEventListener('hashchange', scheduleReport, { passive: true });
})();
