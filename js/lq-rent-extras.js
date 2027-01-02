/* LeaseQant — kira stopajı / KDV ve iade edilecek depozito.
   - Net kira brüte çevrilir; sözleşmede her zaman brüt ve KDV hariç kira saklanır
     (stopaj kiraya veren adına ödenir, KDV kullanım hakkı bedeli değildir).
   - Depozitonun bugünkü değeri alacak (TFRS 9.5.1.1, B5.1.1), kalanı peşin kira
     niteliğinde kullanım hakkı varlığıdır (TFRS 16.24(b)): kayıtta sözleşmenin
     peşin ödemelerine eklenir, formdaki alanda gösterilmez.
   Sunucu aynı tutarları yeniden hesaplayıp doğrular. */
((global) => {
  "use strict";
  const doc = global.document;
  const el = id => doc.getElementById(id);
  const num = id => Number(el(id)?.value || 0);
  const cents = v => Math.round(v * 100) / 100;
  const money = v => v.toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const isDate = v => /^\d{4}-\d{2}-\d{2}$/.test(v || "");
  const rateOk = (v, max) => v >= 0 && v <= max && Math.abs(v * 100 - Math.round(v * 100)) < 1e-6;

  // Months from commencement to the refund; same rule as the server.
  function termMonths(start, refund) {
    const [y, m, day] = start.split("-").map(Number);
    const at = k => Date.UTC(y, m - 1 + k, Math.min(day, new Date(Date.UTC(y, m + k, 0)).getUTCDate()));
    const until = ms => { let k = 0; while (at(k + 1) <= ms) k++; return k + (ms - at(k)) / (at(k + 1) - at(k)); };
    const end = Date.parse(`${refund}T00:00:00Z`), exact = until(end);
    return Number.isInteger(exact) ? exact : until(end + 86400000);
  }

  function readTax() {
    const basis = el("rentBasis").value, withholdingRate = num("withholdingRate"), vatRate = num("vatRate");
    if (basis !== "NET" && !withholdingRate && !vatRate) return { value: null };
    if (!rateOk(withholdingRate, 99.99)) return { error: "Stopaj oranı 0 ile 99,99 arasında, en çok iki ondalıklı olmalı." };
    if (!rateOk(vatRate, 100)) return { error: "KDV oranı 0 ile 100 arasında, en çok iki ondalıklı olmalı." };
    if (basis === "NET" && el("paymentFrequency").value === "irregular") return { error: "Düzensiz ödemede kira net girilemez; takvime brüt tutarları yazıp \"Brüt\" seçin." };
    return { value: { basis, withholdingRate, vatRate, vatDeductible: el("vatDeductible").value !== "no" } };
  }

  function readDeposit() {
    const amount = num("depositAmount"), refundDate = el("depositRefundDate").value, startDate = el("startDate").value;
    const rateText = el("depositMarketRate").value, marketRate = Number(rateText);
    if (!amount && !refundDate && !rateText) return { value: null };
    if (!(amount > 0)) return { error: "Depozito tutarını girin." };
    if (!isDate(startDate) || !isDate(refundDate) || refundDate <= startDate) return { error: "Depozito için sözleşme başlangıcından sonraki bir iade tarihi girin." };
    if (rateText === "" || !(marketRate >= 0 && marketRate <= 1000)) return { error: "Depozito için yıllık piyasa faiz oranını girin." };
    if (el("shortTermLease").checked || el("lowValueAsset").checked) return { error: "Muaf kiralamada depozito desteklenmiyor; kullanım hakkı varlığı oluşmadığı için ayrıca muhasebeleştirin." };
    if (el("paymentFrequency").value === "irregular") return { error: "Düzensiz ödemeli sözleşmede depozito desteklenmiyor." };
    const rouAddition = cents(amount - amount / Math.pow(1 + marketRate / 100, termMonths(startDate, refundDate) / 12));
    return { value: { amount, refundDate, marketRate, rouAddition } };
  }

  function read() {
    const tax = readTax(), deposit = readDeposit();
    return { rentTax: tax.value || null, refundableDeposit: deposit.value || null, rouAddition: deposit.value?.rouAddition || 0,
      errors: [tax.error, deposit.error].filter(Boolean) };
  }

  function status(id, text, warn) { el(id).textContent = text; el(id).style.color = warn ? "#B45309" : ""; }

  function show() {
    const net = el("rentBasis").value === "NET", tax = readTax(), deposit = readDeposit();
    el("rentNetPaymentField").hidden = !net;
    el("monthlyPayment").readOnly = net;
    let text = "";
    if (tax.value) {
      const gross = num("monthlyPayment"), withheld = cents(gross * tax.value.withholdingRate / 100), vat = cents(gross * tax.value.vatRate / 100);
      text = `Brüt kira ${money(gross)}; stopaj ${money(withheld)}; KDV ${money(vat)}; kiraya verene ödenen ${money(gross - withheld + vat)}. `
        + "Kira yükümlülüğü brüt ve KDV hariç kiradan ölçülür. Sonraki kira değişikliklerini ve tutar olarak girilen artışları brüt yazın.";
    }
    status("rentTaxStatus", tax.error || text, !!tax.error);
    const d = deposit.value;
    status("depositStatus", deposit.error || (d ? `Depozito alacağı ${money(d.amount - d.rouAddition)}; kullanım hakkı varlığına eklenen ${money(d.rouAddition)}. Alacak iade tarihine kadar faiz geliriyle ${money(d.amount)} tutarına ulaşır.` : ""), !!deposit.error);
  }

  function apply(target) {
    if (!el("rentBasis")) return;
    const net = el("rentBasis").value === "NET";
    if (net && target?.id === "rentBasis") {
      if (!el("withholdingRate").value) el("withholdingRate").value = "20";
      if (!num("rentNetPayment")) el("rentNetPayment").value = String(cents(num("monthlyPayment") * (1 - num("withholdingRate") / 100)) || "");
    }
    if (net && ["rentBasis", "rentNetPayment", "withholdingRate"].includes(target?.id) && rateOk(num("withholdingRate"), 99.99)) {
      el("monthlyPayment").value = String(cents(num("rentNetPayment") / (1 - num("withholdingRate") / 100)));
    }
    show();
  }

  // Show a stored contract (or a blank form). Call before the prepaid-rent helper.
  function fill(contract) {
    if (!el("rentBasis")) return;
    const tax = contract?.rentTax, deposit = contract?.refundableDeposit, set = (id, v) => { el(id).value = v ?? ""; };
    set("rentBasis", tax?.basis || "GROSS");
    set("withholdingRate", tax?.withholdingRate || "");
    set("rentNetPayment", tax?.basis === "NET" ? String(cents(num("monthlyPayment") * (1 - tax.withholdingRate / 100))) : "");
    set("vatRate", tax?.vatRate || "");
    set("vatDeductible", tax?.vatDeductible === false ? "no" : "yes");
    set("depositAmount", deposit?.amount); set("depositRefundDate", deposit?.refundDate); set("depositMarketRate", deposit?.marketRate);
    if (deposit) el("prepayments").value = String(Math.max(0, cents(num("prepayments") - deposit.rouAddition)));
    show();
  }

  // Capture phase and loaded first: the gross rent is ready before the
  // prepaid-rent helper and the form's own listeners read it.
  for (const type of ["input", "change"]) doc.addEventListener(type, e => { if (e.target?.closest?.("#contractForm")) apply(e.target); }, true);
  global.LeaseQantRentExtras = Object.freeze({ fill, read });
})(window);
