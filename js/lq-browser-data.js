/* What LeaseQant leaves in the browser after a session.
   Contract data has its home on the server; the only thing worth keeping is
   the queue of audit events that could not be sent yet. */
((global) => {
  "use strict";
  const API = "https://api.leaseqant.com";
  const PENDING = "gk_tfrs16_audit_pending_sync_v1";
  const REJECTED = "gk_tfrs16_audit_rejected_sync_v1";
  const KEEP = new Set([PENDING, REJECTED, "gk_tfrs16_reporting_currency_v1"]);

  const store = () => global.localStorage;
  function list(key) {
    try { const value = JSON.parse(store().getItem(key) || "[]"); return Array.isArray(value) ? value : []; } catch (_) { return []; }
  }
  function save(key, value) { try { store().setItem(key, JSON.stringify(value)); } catch (_) {} }

  // The signed-in user, as stamped on queued events (queuedBy).
  function ownerId() {
    try { const user = JSON.parse(store().getItem("current_user") || "null"); return String(user?.id ?? user?.username ?? "") || null; } catch (_) { return null; }
  }
  // The server records the sender as the actor, so an event may only be sent
  // by the user who caused it. Events from before the stamp have no owner.
  const isMine = (event, owner = ownerId()) => !event?.queuedBy || event.queuedBy === owner;
  const payload = ({ queuedBy: _queuedBy, ...event }) => event;

  // An event the server refused for good: what happened stays, the contract
  // contents (names) do not.
  const withoutValues = ({ oldValue: _old, newValue: _new, ...event }) => event;
  function reject(event, status, reason) {
    save(REJECTED, [...list(REJECTED), { event: withoutValues(event), rejectedAt: new Date().toISOString(), status, reason }].slice(-500));
  }

  async function sendPending(token) {
    const owner = ownerId();
    await Promise.all(list(PENDING).filter(event => event?.id && isMine(event, owner)).map(async event => {
      try {
        const response = await global.fetch(`${API}/api/audit`, { method: "POST", credentials: "include",
          headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(payload(event)) });
        const refused = response.status === 403 || response.status === 404;
        if (!response.ok && !refused) return;
        if (refused) reject(event, response.status, "");
        // Read again: an event may have been queued meanwhile.
        save(PENDING, list(PENDING).filter(item => item?.id !== event.id));
      } catch (_) { /* Not sent: stays queued for its owner. */ }
    }));
  }

  function clearLeftovers() {
    try {
      Object.keys(store()).filter(key => key.startsWith("gk_tfrs16_") && !KEEP.has(key)).forEach(key => store().removeItem(key));
      if (store().getItem(REJECTED)) save(REJECTED, list(REJECTED).map(item => ({ ...item, event: withoutValues(item?.event || {}) })));
    } catch (_) { /* Storage may be blocked; nothing is kept then. */ }
  }

  global.LeaseQantBrowserData = Object.freeze({ ownerId, isMine, payload, withoutValues, sendPending, clearLeftovers, hasPending: () => list(PENDING).some(event => isMine(event)) });
})(window);
