/* LeaseQant — peşin ödenen kiralar.
   Tek soru ("baştan / sondan kaç kira peşin ödendi?") iki alanı birlikte doldurur:
   - Peşin ödemeler: tutar kullanım hakkı varlığının maliyetine girer (TFRS 16.24(b)),
   - Kira ücretsiz dönemler: bu kiralar yükümlülükten çıkar (TFRS 16.26-27).
   Ölçüm yapmaz; hesap sunucudadır. Dönem başı ödemede ilk kira zaten başlangıçta
   ödenir ve sunucu onu ayrıca ele alır: burada sayılır ama ikinci kez eklenmez. */
((global) => {
  "use strict";
  const TAG = "Peşin ödendi";
  const INTERVAL = { monthly: 1, quarterly: 3, semiannual: 6, annual: 12 };
  const DEPENDS = ["prepaidFirstCount", "prepaidLastCount", "startDate", "endDate", "paymentFrequency", "paymentTiming", "monthlyPayment"];
  const cents = v => Math.round(v * 100) / 100;
  const iso = d => d.toISOString().slice(0, 10);
  // k months after the start, kept on the start day (or the month's last day).
  function anchored(start, k) {
    const [y, m, day] = start.split("-").map(Number);
    return new Date(Date.UTC(y, m - 1 + k, Math.min(day, new Date(Date.UTC(y, m + k, 0)).getUTCDate())));
  }
  const dayBefore = d => new Date(d.getTime() - 86400000);

  // Payment periods of the contract: [start, end] of each rent, or an error.
  function periodsOf({ startDate, endDate, paymentFrequency }) {
    if (paymentFrequency === "irregular") return { error: "Düzensiz ödemede peşin ödenen tutarları ödeme takviminden çıkarıp \"Peşin ödemeler\" alanına yazın." };
    const step = INTERVAL[paymentFrequency || "monthly"];
    const date = /^\d{4}-\d{2}-\d{2}$/;
    if (!step || !date.test(startDate || "") || !date.test(endDate || "") || endDate <= startDate) return { error: "Önce sözleşme başlangıç ve bitiş tarihlerini girin." };
    let term = null;
    for (let n = 1; n <= 1200 && term === null; n++) {
      const next = anchored(startDate, n);
      if (iso(next) === endDate || iso(dayBefore(next)) === endDate) term = n;
      else if (iso(dayBefore(next)) > endDate) break;
    }
    if (term === null || term % step) return { error: "Kira süresi tam ödeme dönemlerinden oluşmuyor; peşin kiraları aşağıdaki alanlara elle girin." };
    return { periods: Array.from({ length: term / step }, (_, i) => ({ start: iso(anchored(startDate, i * step)), end: iso(dayBefore(anchored(startDate, (i + 1) * step))) })) };
  }

  function derive(input) {
    const first = Number(input.first || 0), last = Number(input.last || 0);
    if (![first, last].every(n => Number.isInteger(n) && n >= 0)) return { error: "Kira sayısı tam sayı olmalı." };
    const { periods, error } = periodsOf(input);
    if (error) return { error };
    if (first + last > periods.length) return { error: `Sözleşmede ${periods.length} kira var; peşin ödenen kira sayısı bundan fazla olamaz.` };
    const atStart = input.paymentTiming === "advance" ? 1 : 0;
    const paid = periods.map((_, i) => i).filter(i => i >= atStart && (i < first || i >= periods.length - last));
    const rows = [];
    paid.forEach((i, k) => {
      if (k && paid[k - 1] === i - 1) rows[rows.length - 1].endDate = periods[i].end;
      else rows.push({ startDate: periods[i].start, endDate: periods[i].end, description: TAG });
    });
    return { rows, count: paid.length, amount: cents(paid.length * (Number(input.payment) || 0)) };
  }

  const doc = global.document;
  const el = id => doc?.getElementById(id);
  const num = id => Number(el(id)?.value || 0);
  const inputs = () => ({ startDate: el("startDate")?.value, endDate: el("endDate")?.value, paymentFrequency: el("paymentFrequency")?.value,
    paymentTiming: el("paymentTiming")?.value, payment: num("monthlyPayment"), first: num("prepaidFirstCount"), last: num("prepaidLastCount") });
  const key = () => DEPENDS.map(id => el(id)?.value || "").join("|");
  const lines = () => String(el("rentFreePeriods")?.value || "").split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  const parts = line => line.split("|").map(p => p.trim());
  const isTagged = line => parts(line)[2] === TAG;
  const state = { key: "", auto: 0 };

  const MONTHS = ["Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran", "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"];
  const month = date => `${MONTHS[Number(date.slice(5, 7)) - 1]} ${date.slice(0, 4)}`;
  const money = v => v.toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  function showStatus() {
    const box = el("prepaidRentStatus");
    if (!box) return;
    const data = inputs(), asked = data.first || data.last, result = asked ? derive(data) : { rows: [] };
    let text = "", warn = false;
    if (result.error) { text = result.error; warn = true; }
    else if (asked && !result.rows.length) text = "Dönem başı ödemede ilk kira zaten başlangıçta ödenir ve otomatik dikkate alınır; ek bir giriş gerekmez.";
    else if (asked) {
      text = `Peşin ödenen kiralar: ${result.rows.map(r => (month(r.startDate) === month(r.endDate) ? month(r.startDate) : `${month(r.startDate)} – ${month(r.endDate)}`)).join(", ")}. `
        + `Aşağıdaki iki alan otomatik dolduruldu: peşin ödeme ${money(num("prepayments"))}, bu aylarda ödeme yok. Güncel kira üzerinden hesaplanır; farklı bir tutar ödediyseniz "Peşin ödemeler" alanını düzeltin.`
        + (data.paymentTiming === "advance" ? " Başlangıç günü ödenen ilk kira bu tutara dahil değildir, sistem onu ayrıca ekler." : "");
    } else if (num("prepayments") > 0 && !lines().length) {
      text = "Peşin ödeme tutarı var ama hangi kiralara ait olduğu seçilmedi. Bu tutar sözleşmedeki kiralardan biriyse yukarıda belirtin; yoksa aynı kira iki kez sayılır (hem varlıkta hem yükümlülükte).";
      warn = true;
    }
    box.textContent = text;
    box.style.color = warn ? "#B45309" : "";
  }

  function apply() {
    if (!el("prepaidFirstCount")) return;
    if (key() !== state.key) {
      state.key = key();
      const data = inputs(), tagged = lines().some(isTagged);
      const result = data.first || data.last ? derive(data) : { rows: [], amount: 0 };
      if (!result.error && (tagged || state.auto || result.rows.length)) {
        el("rentFreePeriods").value = lines().filter(l => !isTagged(l)).concat(result.rows.map(r => `${r.startDate} | ${r.endDate} | ${TAG}`)).join("\n");
        el("prepayments").value = String(Math.max(0, cents(num("prepayments") - state.auto + result.amount)));
        state.auto = result.amount;
      }
    }
    showStatus();
  }

  // Read the answer back from a stored contract; stored values stay as they are.
  function sync() {
    if (!el("prepaidFirstCount")) return;
    const rows = lines().filter(isTagged).map(parts), data = inputs();
    const { periods = [] } = periodsOf(data);
    const paid = periods.map(p => { const d = data.paymentTiming === "advance" ? p.start : p.end; return rows.some(r => d >= r[0] && d <= r[1]); });
    const atStart = data.paymentTiming === "advance" ? 1 : 0;
    let first = 0, last = 0;
    while (paid[atStart + first]) first++;
    while (last < periods.length - atStart - first && paid[periods.length - 1 - last]) last++;
    const known = first + last === paid.filter(Boolean).length;
    el("prepaidFirstCount").value = String(known && first ? first + atStart : 0);
    el("prepaidLastCount").value = String(known ? last : 0);
    state.key = key();
    state.auto = rows.length ? Math.min(num("prepayments"), derive(inputs()).amount ?? 0) : 0;
    showStatus();
  }

  if (doc) {
    // Capture phase: both fields are filled before the form's own listeners read them.
    for (const type of ["input", "change"]) doc.addEventListener(type, e => { if (e.target?.closest?.("#contractForm")) apply(); }, true);
  }
  global.LeaseQantPrepaidRents = Object.freeze({ derive, sync });
})(window);
