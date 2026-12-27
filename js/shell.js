/**
 * GK Finance — TFRS 16 SaaS shell
 * Lightweight UI bridge: navigation, toasts, mobile menu, KPI helpers.
 * Does not replace the calculation engine; only frames it.
 */
(function () {
  "use strict";

// Cross-site cookies can be blocked in private browsers; use the login response token for this tab.
const _gkFetch = window.fetch.bind(window);
window.fetch = (input, init = {}) => {
  const url = typeof input === "string" ? input : (input && input.url) || "";
  if (url.startsWith("https://api.leaseqant.com")) {
    const headers = new Headers(init.headers || (input instanceof Request ? input.headers : undefined));
    const token = sessionStorage.getItem("gk_session_token") || localStorage.getItem("access_token") || localStorage.getItem("gk_backend_jwt");
    if (token && !headers.has("Authorization")) headers.set("Authorization", "Bearer " + token);
    return _gkFetch(input, { ...init, headers, credentials: init.credentials || "include" });
  }
  return _gkFetch(input, init);
};

  const isProtectedEnginePage = /\/tfrs16\.html$/i.test(window.location.pathname);

  // Engine pages must never render their local cache without a valid backend
  // session. The redirect runs before the UI runtime script is loaded.
  if (isProtectedEnginePage) {
    document.documentElement.style.visibility = "hidden";
    // A locally stored token is only a credential candidate, never proof of login.
    // Keep the protected page hidden until the backend confirms the session.
    window.__GK_AUTH_READY__ = fetch("https://api.leaseqant.com/api/auth/me", { credentials: "include", cache: "no-store" })
      .then(response => {
        if (!response.ok) throw new Error("invalid_session");
        document.documentElement.style.visibility = "visible";
        return true;
      })
      .catch(() => {
        // Discard stale credentials and user-specific cached data on auth failure.
        [
          "access_token", "gk_backend_jwt", "current_user",
          "gk_tfrs16_v21_session_v1", "gk_tfrs16_contracts_v7",
          "gk_tfrs16_active_company_v1"
        ].forEach(key => { try { localStorage.removeItem(key); } catch (_) {} });
        try { sessionStorage.removeItem("gk_session_token"); } catch (_) {}
        window.location.replace("login.html");
        return false;
      });
  }

  window.logout = function logout() {
    // The token is read before the keys are cleared and sent with the logout
    // request, so the server can revoke the session even when the browser
    // blocks the third-party session cookie.
    let token = "";
    try {
      token = sessionStorage.getItem("gk_session_token") || localStorage.getItem("access_token")
        || localStorage.getItem("gk_backend_jwt") || "";
    } catch (_) {}
    // Unsent audit events go out first, while the session is still valid.
    const data = window.LeaseQantBrowserData;
    const sent = data?.hasPending() ? Promise.race([data.sendPending(token), new Promise(r => setTimeout(r, 3000))]) : null;
    // Sunucu çerezi (gk_session) ve sekmedeki oturum anahtarı da silinmeli;
    // aksi halde aynı sekmede korumalı sayfaya dönülünce oturum açık kalır.
    [
      "access_token",
      "gk_backend_jwt",
      "current_user",
      "gk_tfrs16_v21_session_v1",
      "gk_tfrs16_contracts_v7",
      "gk_tfrs16_active_company_v1"
    ].forEach(key => { try { localStorage.removeItem(key); } catch (_) {} });
    try { sessionStorage.removeItem("gk_session_token"); } catch (_) {}
    const done = () => window.location.replace("login.html");
    const headers = token ? { Authorization: "Bearer " + token } : {};
    const closeSession = () => {
      const timer = setTimeout(done, 3000);
      _gkFetch("https://api.leaseqant.com/api/auth/logout", { method: "POST", credentials: "include", headers })
        .catch(() => {})
        .finally(() => { clearTimeout(timer); done(); });
    };
    if (sent) sent.finally(closeSession); else closeSession();
  };

  const VIEW_TITLES = {
    contracts: { title: "Sözleşmeler", subtitle: "Kiralama portföyü" },
    close: { title: "Kapanış Paneli", subtitle: "Ay sonu kapanış kontrolü" },
    accountingCenter: { title: "Yevmiye", subtitle: "TFRS 16 dönem yevmiyesi" },
    financialReporting: { title: "Finansal Raporlama", subtitle: "Backend rapor paketi" },
    footnotes: { title: "Dipnotlar", subtitle: "Varlık · Yükümlülük · Likidite" },
    modification: { title: "Modifikasyon & Reassessment", subtitle: "Sözleşme değişiklikleri" },
    slb: { title: "Satış ve Geri Kiralama", subtitle: "TFRS 16.98–103" },
    sublease: { title: "Alt Kiralama", subtitle: "TFRS 16.B58" },
    riskControls: { title: "Risk & Kontroller", subtitle: "Portföy kontrolleri" },
    accountMapping: { title: "Hesap Planı", subtitle: "Şirket bazlı hesap kodları" },
    fxRates: { title: "Döviz Kurları", subtitle: "TMS 21 kur yönetimi" },
    inflation: { title: "Enflasyon Endeksleri", subtitle: "TMS 29 — salt okunur" },
    companies: { title: "Şirket Yönetimi", subtitle: "Holding yapısı" },
    audit: { title: "Denetim İzi", subtitle: "Olay kaydı" }
  };

  /* ---------- Toasts / alerts (engine may call showToast / showAlert) ---------- */
  function ensureToastHost() {
    return document.getElementById("toastHost");
  }

  window.showToast = function (message, type, _duration) {
    const host = ensureToastHost();
    if (!host) {
      window.alert(String(message || ""));
      return;
    }
    const el = document.createElement("div");
    el.className = "toast " + (type === "error" ? "error" : type === "warning" ? "warning" : "success");
    el.textContent = String(message || "");
    host.appendChild(el);
    const ms = typeof _duration === "number" ? _duration : 3200;
    setTimeout(() => {
      el.style.opacity = "0";
      el.style.transition = "opacity 0.25s";
      setTimeout(() => el.remove(), 260);
    }, ms);
  };

  window.showAlert = function (message) {
    window.showToast(message, "warning", 4500);
  };

  window.showConfirm = function (message, opts) {
    return Promise.resolve(window.confirm(String(message || "Emin misiniz?")));
  };

  /* ---------- Mobile sidebar ---------- */
  function initMobileMenu() {
    const toggle = document.getElementById("menuToggle");
    const sidebar = document.getElementById("sidebar");
    if (!toggle || !sidebar) return;
    toggle.addEventListener("click", () => sidebar.classList.toggle("open"));
    document.addEventListener("click", (e) => {
      if (window.innerWidth > 900) return;
      if (!sidebar.classList.contains("open")) return;
      if (sidebar.contains(e.target) || toggle.contains(e.target)) return;
      sidebar.classList.remove("open");
    });
  }

  /* ---------- Navigation ---------- */
  function setActiveNav(key) {
    document.querySelectorAll(".nav-item").forEach((btn) => {
      const open = btn.getAttribute("data-open") || "";
      const view = btn.getAttribute("data-view");
      const isActive =
        (view === "contracts" && key === "contracts") ||
        (view === "page" && open === key);
      btn.classList.toggle("active", isActive);
    });
  }

  function setTitle(key) {
    const meta = VIEW_TITLES[key] || VIEW_TITLES.contracts;
    const t = document.getElementById("pageTitle");
    const s = document.getElementById("pageSubtitle");
    if (t) t.textContent = meta.title;
    if (s) s.textContent = meta.subtitle;
  }

  function closeLegacyV191Modal() {
    try {
      const m = document.getElementById("v191FunctionalModal");
      if (m) m.classList.add("hidden");
    } catch (_) {}
  }

  function showContractsView() {
    closeLegacyV191Modal();
    const contracts = document.getElementById("contractsView");
    const host = document.getElementById("v26PageHost");
    if (window.LeaseQantMainView) window.LeaseQantMainView.activate("contracts");
    else {
      const dash = document.getElementById("lqDashboard");
      if (dash) { dash.hidden = true; dash.style.display = "none"; }
      if (contracts) contracts.style.display = "";
      if (host) host.style.display = "none";
    }
    if (host) {
      host.innerHTML = "";
    }
    setActiveNav("contracts");
    setTitle("contracts");
    if (typeof window.refresh === "function") {
      try { window.refresh(); } catch (_) {}
    }
  }

  function openEnginePage(key) {
    closeLegacyV191Modal();
    if (window.LeaseQantMainView) window.LeaseQantMainView.activate(key);
    else {
      const dash = document.getElementById('lqDashboard');
      if (dash) { dash.hidden = true; dash.style.display = 'none'; }
      const contracts = document.getElementById("contractsView");
      if (contracts) contracts.style.display = "none";
    }

    setActiveNav(key);
    setTitle(key);

    // Prefer UI-runtime deep-link API (injected by tfrs16-ui)
    if (typeof window.__gkOpenInMainByKey === "function") {
      window.__gkOpenInMainByKey(key);
      const host = document.getElementById("v26PageHost");
      if (host && !window.LeaseQantMainView) host.style.display = "block";
      // Period-picker etc. may reopen the old V19.1 popup — close it.
      setTimeout(closeLegacyV191Modal, 0);
      setTimeout(closeLegacyV191Modal, 250);
      return;
    }

    // Fallback: wait briefly for engine init
    let tries = 0;
    const timer = setInterval(() => {
      if (window.LeaseQantMainView && window.LeaseQantMainView.current() !== key) {
        clearInterval(timer);
        return;
      }
      tries += 1;
      if (typeof window.__gkOpenInMainByKey === "function") {
        clearInterval(timer);
        window.__gkOpenInMainByKey(key);
        const host = document.getElementById("v26PageHost");
        if (host && !window.LeaseQantMainView) host.style.display = "block";
        closeLegacyV191Modal();
      } else if (tries > 20) {
        clearInterval(timer);
        window.showToast("Modül henüz yüklenmedi. Sayfayı yenileyin.", "error");
        showContractsView();
      }
    }, 150);
  }

  function initNav() {
    document.querySelectorAll(".nav-item").forEach((btn) => {
      btn.addEventListener("click", () => {
        const view = btn.getAttribute("data-view");
        const open = btn.getAttribute("data-open") || "";
        document.getElementById("sidebar")?.classList.remove("open");
        if (view === "contracts") showContractsView();
        else if (view === "page" && open) openEnginePage(open);
      });
    });
  }

  /* ---------- Detail modal close helpers ---------- */
  function initDetailClose() {
    const close = () => {
      document.getElementById("detailModal")?.classList.add("hidden");
    };
    document.getElementById("closeDetailModal")?.addEventListener("click", close);
    document.getElementById("closeDetailModalFooter")?.addEventListener("click", close);
  }

  /* ---------- KPI bridge: engine's updateKPIs may write to different IDs;
     we expose a simple formatter and try to sync after refresh ---------- */
  function formatTry(n) {
    if (n == null || !Number.isFinite(Number(n))) return "—";
    try {
      return new Intl.NumberFormat("tr-TR", {
        style: "currency",
        currency: "TRY",
        maximumFractionDigits: 0
      }).format(Number(n));
    } catch (_) {
      return String(Math.round(Number(n)));
    }
  }

  const legacyShellUpdateKpis = function (metrics) {
    if (!metrics) return;
    const set = (id, val) => {
      const el = document.getElementById(id);
      if (el) el.textContent = val;
    };
    if (metrics.count != null) set("kpiContractCount", String(metrics.count));
    if (metrics.liability != null) set("kpiLiability", formatTry(metrics.liability));
    if (metrics.rou != null) set("kpiRou", formatTry(metrics.rou));
    if (metrics.current != null) set("kpiCurrent", formatTry(metrics.current));
  };

  // REPORT-AUTH-R1: this bridge cannot accept caller-calculated balances.
  window.__shellUpdateKpis = function () {
    const ui = window.LeaseQantReportingAuthorityUi;
    if (ui) return ui.dashboard();
    ["kpiContractCount","kpiLiability","kpiRou","kpiCurrent"].forEach(id => {
      const el=document.getElementById(id);if(el)el.textContent="Veri alınamadı";
    });
  };

  /* ---------- Session display (token / role if present) ---------- */
  function refreshUserChip() {
    try {
      const token =
        localStorage.getItem("access_token") || sessionStorage.getItem("gk_session_token") ||
        localStorage.getItem("gk_backend_jwt");
      const nameEl = document.getElementById("userName");
      const roleEl = document.getElementById("userRole");
      const av = document.getElementById("userAvatar");
      if (!token) {
        if (nameEl) nameEl.textContent = "Misafir";
        if (roleEl) roleEl.textContent = "Giriş yapılmadı";
        if (av) av.textContent = "?";
        return;
      }
      let user = null;
      try {
        user = JSON.parse(localStorage.getItem("current_user") || "null");
      } catch (_) {}
      const displayName = String(
        user?.displayName || user?.name || user?.username || "Oturum açık"
      ).trim();
      const role = String(user?.role || user?.roleName || "JWT aktif").trim();
      if (nameEl) nameEl.textContent = displayName || "Oturum açık";
      if (roleEl) roleEl.textContent = role || "JWT aktif";
      if (av) av.textContent = (displayName || "U").slice(0, 1).toUpperCase();
      // Yönetim paneli yalnızca ADMIN'e açık (checkAdminAuth varsayılanı).
      const adminLink = document.getElementById("adminPanelLink");
      if (adminLink) adminLink.hidden = role.toUpperCase() !== "ADMIN";
    } catch (_) {}
  }

  /* ---------- Active company bridge ----------
     The engine owns the company context. The shell only mirrors it into the
     topbar selector and the legacy contract filter, so existing calculations
     and API paths remain untouched. */
  function syncCompanySelector() {
    const select = document.getElementById("v26ActiveCompanySelect");
    if (!select) return;
    const api = window.GK_TFRS16;
    const reportingScope = window.__GK_TFRS16_REPORTING_COMPANIES__;
    const options = Array.isArray(reportingScope) ? reportingScope
      : api && typeof api.getUnifiedCompanyOptions === "function" ? api.getUnifiedCompanyOptions() : [];
    const active = api && typeof api.getActiveCompanyId === "function"
      ? api.getActiveCompanyId()
      : "ALL";
    const signature = [active].concat(options.map(c => `${c.id}:${c.name}`)).join("|");
    if (select.dataset.signature !== signature) {
      select.innerHTML = `<option value="ALL">Tüm Şirketler</option>`;
      options.forEach(company => {
        const option = document.createElement("option");
        option.value = String(company.id);
        option.textContent = String(company.name || company.id);
        select.appendChild(option);
      });
      select.dataset.signature = signature;
    }
    select.value = Array.from(select.options).some(option => option.value === active) ? active : "ALL";
  }

  function initCompanySelector() {
    const select = document.getElementById("v26ActiveCompanySelect");
    if (!select || select.dataset.bound === "true") return;
    select.dataset.bound = "true";
    select.addEventListener("change", () => {
      const api = window.GK_TFRS16;
      if (api && typeof api.setActiveCompanyId === "function") {
        api.setActiveCompanyId(select.value);
      }
      const legacyFilter = document.getElementById("companyFilter");
      if (legacyFilter) {
        const selected = select.options[select.selectedIndex];
        legacyFilter.value = selected?.value === "ALL" ? "all" : (selected?.textContent || "all");
        legacyFilter.dispatchEvent(new Event("change", { bubbles: true }));
      } else if (typeof window.refresh === "function") {
        try { window.refresh(); } catch (_) {}
      }
    });
    syncCompanySelector();
  }

  /**
   * Engine still has V19.1 floating modals (v191Show). In SaaS shell we prefer
   * in-page views via __gkOpenInMainByKey. Redirect known openers so period
   * pickers / legacy links do not stack a second broken popup.
   */
  function rewireLegacyOpeners() {
    const map = {
      // Reporting openers share the authenticated report page.
      v191OpenFinancialReporting: "financialReporting",
      v191OpenRiskControls: "riskControls",
      v191OpenMonthEndClose: "close",
      v191OpenCfoDashboard: "financialReporting"
    };
    Object.keys(map).forEach((fnName) => {
      const key = map[fnName];
      const wrap = () => {
        closeLegacyV191Modal();
        openEnginePage(key);
      };
      try {
        if (typeof window[fnName] === "function") window[fnName] = wrap;
        if (window.GK_TFRS16 && typeof window.GK_TFRS16[fnName] === "function") {
          window.GK_TFRS16[fnName] = wrap;
        }
      } catch (_) {}
    });
    // Observe late-created V19 modal and keep it closed when page host is active
    try {
      const obs = new MutationObserver(() => {
        const host = document.getElementById("v26PageHost");
        const modal = document.getElementById("v191FunctionalModal");
        if (!modal || modal.classList.contains("hidden")) return;
        if (host && host.style.display !== "none" && host.innerHTML.trim()) {
          modal.classList.add("hidden");
        }
      });
      obs.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["class"] });
    } catch (_) {}
  }

  /* ---------- Boot ---------- */
  const __gkShellBoot = () => {
    initMobileMenu();
    initNav();
    initDetailClose();
    refreshUserChip();
    initCompanySelector();
    window.addEventListener("gk-backend-hydrated", syncCompanySelector);
    window.addEventListener("gk-reporting-companies-ready", syncCompanySelector);

    // Soft-hook: after engine hydrates, try to fill KPIs from global GK_TFRS16
    setTimeout(() => {
      try {
        rewireLegacyOpeners();
        syncCompanySelector();
        window.__shellUpdateKpis();
      } catch (_) {}
    }, 2500);
  };

  const bootAfterAuth = async () => {
    if (isProtectedEnginePage) {
      let authorized = false;
      try { authorized = (await window.__GK_AUTH_READY__) === true; } catch (_) {}
      if (!authorized) return;
    }
    __gkShellBoot();
  };
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", bootAfterAuth, { once: true });
  } else {
    void bootAfterAuth();
  }

  // Expose for engine / debugging
  window.__GK_SHELL__ = {
    showContractsView,
    openEnginePage,
    setTitle
  };
})();
