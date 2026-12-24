"use strict";

const API_BASE_URL = "https://asfaar-nawa-api.jamillameess.workers.dev";
const $ = id => document.getElementById(id);

// نسب توزيع الأرباح الثابتة – تُعدّل من هذا المكان فقط
const PROFIT_SHARES = Object.freeze({ branch: 50, developer: 15, center: 35 });
let pricingSettings = null;
let toastTimer = null;

async function apiRequest(path, options = {}) {
    let response;
    try {
        response = await fetch(`${API_BASE_URL}${path}`, {
            ...options,
            headers: {
                Accept: "application/json",
                ...(options.body ? { "Content-Type": "application/json" } : {}),
                ...((path.startsWith("/api/financial-cycles") || path.startsWith("/api/financial-reports")) && sessionStorage.getItem("asfaar_nawa_finance_token")
                    ? { Authorization: `Bearer ${sessionStorage.getItem("asfaar_nawa_finance_token")}` }
                    : {}),
                ...(options.headers || {})
            },
            cache: "no-store"
        });
    } catch { throw new Error("تعذر الاتصال بخادم فرع نوى. تحقق من الإنترنت."); }
    let result;
    try { result = await response.json(); } catch { throw new Error(`استجابة غير صالحة (HTTP ${response.status}).`); }
    if (!response.ok || result?.success === false) throw new Error(result?.error?.message || result?.message || `فشل الطلب (HTTP ${response.status}).`);
    return result?.data ?? result;
}

function showToast(message, isError = false) {
    const el = $("toast");
    el.textContent = message;
    el.classList.toggle("error", isError);
    el.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove("show"), 4000);
}

function setStatus(id, message, error = false) {
    const el = $(id); el.textContent = message; el.classList.toggle("error-text", error);
}

function setupTabs() {
    document.querySelectorAll(".tab-button").forEach(button => button.addEventListener("click", () => {
        document.querySelectorAll(".tab-button").forEach(item => item.classList.toggle("active", item === button));
        document.querySelectorAll(".tab-panel").forEach(panel => panel.classList.toggle("active", panel.id === `tab-${button.dataset.tab}`));
    }));
}

const GULF_COUNTRIES_UI = ["الإمارات", "الكويت", "السعودية", "قطر"];
const GULF_CATEGORY_LABELS = {
    oil: "الزيت", food: "الغذائيات", clothes: "الألبسة",
    soap: "الصابون", honey: "العسل", ghee: "السمن"
};

function pricingNumber(value, label, allowBlank = false) {
    if (allowBlank && String(value ?? "").trim() === "") return null;
    const number = Number(value);
    if (!Number.isFinite(number) || number < 0) throw new Error(`تحقق من قيمة «${label}»؛ يجب أن تكون رقماً لا يقل عن صفر.`);
    return number;
}

function pricingInput(value, attrs = "") {
    const safe = value === null || value === undefined ? "" : String(value);
    return `<input type="number" ${attrs} value="${safe}">`;
}

function renderPricingEditor(settings) {
    $("pricingEuropeBaseRate").value = settings.europeBaseRate ?? "";
    $("pricingFoodFee").value = settings.foodFee ?? "";
    $("pricingEurUsd").value = settings.eurUsd ?? "";
    $("pricingUsdSyp").value = settings.usdSyp ?? "";
    $("gulfOilWeight").value = settings.gulfPricing?.oilWeight ?? 17;

    const syria = settings.syriaRates || {};
    const syriaEntries = Object.entries(syria);
    $("syriaRatesBody").innerHTML = syriaEntries.length ? syriaEntries.map(([country, rate]) => `
        <tr data-syria-country="${financeEscape(country)}">
            <td><strong>${financeEscape(country)}</strong></td>
            <td>${pricingInput(rate.europe, 'data-syria-field="europe" min="0" step="0.01"')}</td>
            <td>${pricingInput(rate.syria, 'data-syria-field="syria" min="0" step="0.01"')}</td>
            <td><button class="btn btn-secondary btn-small" type="button" data-remove-syria="${financeEscape(country)}">حذف</button></td>
        </tr>`).join("") : '<tr><td colspan="4" class="pricing-empty">لا توجد دول في جدول أسعار سوريا. أضف دولة للبدء.</td></tr>';

    const europe = settings.europeTiers || {};
    const countries = Object.keys(europe);
    $("europeTiersEditor").innerHTML = countries.length ? countries.map(country => {
        const tiers = Array.isArray(europe[country]) ? europe[country] : [];
        return `<section class="europe-country-card" data-europe-country="${financeEscape(country)}">
            <div class="europe-country-heading"><h4>${financeEscape(country)}</h4>
                <div><button class="btn btn-secondary btn-small" type="button" data-add-tier="${financeEscape(country)}">إضافة شريحة</button>
                <button class="btn btn-secondary btn-small" type="button" data-remove-europe="${financeEscape(country)}">حذف الدولة</button></div>
            </div>
            <div class="pricing-table-wrap"><table class="pricing-table">
                <thead><tr><th>من وزن (كغ)</th><th>إلى وزن (كغ)</th><th>الزيادة (€)</th><th>إجراء</th></tr></thead>
                <tbody>${tiers.map((tier, index) => `<tr data-tier-index="${index}">
                    <td>${pricingInput(tier.min, 'data-tier-field="min" min="0.01" step="0.01"')}</td>
                    <td>${pricingInput(tier.max, 'data-tier-field="max" min="0.01" step="0.01" placeholder="مفتوح"')}</td>
                    <td>${pricingInput(tier.extra, 'data-tier-field="extra" min="0" step="0.01"')}</td>
                    <td><button class="btn btn-secondary btn-small" type="button" data-remove-tier="${index}">حذف</button></td>
                </tr>`).join("") || '<tr><td colspan="4" class="pricing-empty">لا توجد شرائح لهذه الدولة.</td></tr>'}</tbody>
            </table></div>
        </section>`;
    }).join("") : '<div class="pricing-empty">لا توجد دول ضمن شرائح أوروبا. أضف دولة للبدء.</div>';

    const gulf = settings.gulfPricing || {};
    $("gulfPricingEditor").innerHTML = Object.entries(GULF_CATEGORY_LABELS).map(([category, label]) => `
        <section class="gulf-category-card">
            <h4>${label}</h4>
            <div class="pricing-general-grid gulf-country-grid">
                ${GULF_COUNTRIES_UI.map(country => `<label class="field"><span>${country} (${category === "soap" ? "AED" : "USD"})</span>
                    ${pricingInput(gulf[category]?.[country], `data-gulf-category="${category}" data-gulf-country="${country}" min="0.0001" step="0.01" placeholder="غير محدد"`)}
                </label>`).join("")}
            </div>
        </section>`).join("");
}

function readPricingEditor() {
    const settings = {
        syriaRates: {},
        europeTiers: {},
        europeBaseRate: pricingNumber($("pricingEuropeBaseRate").value, "سعر أوروبا الأساسي"),
        foodFee: pricingNumber($("pricingFoodFee").value, "رسم تغليف الغذائيات"),
        eurUsd: pricingNumber($("pricingEurUsd").value, "سعر صرف اليورو مقابل الدولار", true),
        usdSyp: pricingNumber($("pricingUsdSyp").value, "سعر صرف الدولار مقابل الليرة", true),
        gulfPricing: { oilWeight: pricingNumber($("gulfOilWeight").value, "وزن تنكة الزيت") }
    };

    document.querySelectorAll("#syriaRatesBody tr[data-syria-country]").forEach(row => {
        const country = row.dataset.syriaCountry;
        const europe = pricingNumber(row.querySelector('[data-syria-field="europe"]').value, `سعر أوروبا - ${country}`);
        const syria = pricingNumber(row.querySelector('[data-syria-field="syria"]').value, `سعر سوريا - ${country}`);
        if (syria <= 0) throw new Error(`سعر سوريا في ${country} يجب أن يكون أكبر من صفر.`);
        settings.syriaRates[country] = { europe, syria };
    });

    document.querySelectorAll("#europeTiersEditor [data-europe-country]").forEach(card => {
        const country = card.dataset.europeCountry;
        settings.europeTiers[country] = [];
        card.querySelectorAll("tbody tr[data-tier-index]").forEach(row => {
            const min = pricingNumber(row.querySelector('[data-tier-field="min"]').value, `الحد الأدنى - ${country}`);
            const maxRaw = row.querySelector('[data-tier-field="max"]').value.trim();
            const max = maxRaw === "" ? null : pricingNumber(maxRaw, `الحد الأعلى - ${country}`);
            const extra = pricingNumber(row.querySelector('[data-tier-field="extra"]').value, `الزيادة السعرية - ${country}`);
            if (min <= 0 || (max !== null && max < min)) throw new Error(`حدود الوزن غير صحيحة في ${country}.`);
            settings.europeTiers[country].push({ min, max, extra });
        });
    });

    Object.keys(GULF_CATEGORY_LABELS).forEach(category => {
        settings.gulfPricing[category] = {};
        GULF_COUNTRIES_UI.forEach(country => {
            const input = document.querySelector(`[data-gulf-category="${category}"][data-gulf-country="${country}"]`);
            settings.gulfPricing[category][country] = pricingNumber(input?.value, `سعر ${GULF_CATEGORY_LABELS[category]} - ${country}`, true);
        });
    });
    return settings;
}

function addSyriaCountry() {
    const input = $("newSyriaCountry");
    const country = input.value.trim();
    if (!country) return showToast("اكتب اسم الدولة أولاً.", true);
    if (document.querySelector(`#syriaRatesBody tr[data-syria-country="${CSS.escape(country)}"]`)) return showToast("الدولة موجودة مسبقاً.", true);
    const empty = $("syriaRatesBody").querySelector(".pricing-empty");
    if (empty) $("syriaRatesBody").innerHTML = "";
    $("syriaRatesBody").insertAdjacentHTML("beforeend", `<tr data-syria-country="${financeEscape(country)}">
        <td><strong>${financeEscape(country)}</strong></td>
        <td>${pricingInput("", 'data-syria-field="europe" min="0" step="0.01"')}</td>
        <td>${pricingInput("", 'data-syria-field="syria" min="0.01" step="0.01"')}</td>
        <td><button class="btn btn-secondary btn-small" type="button" data-remove-syria="${financeEscape(country)}">حذف</button></td>
    </tr>`);
    input.value = "";
}

function addEuropeCountry() {
    const input = $("newEuropeCountry");
    const country = input.value.trim();
    if (!country) return showToast("اكتب اسم الدولة أولاً.", true);
    if ([...document.querySelectorAll("#europeTiersEditor [data-europe-country]")].some(el => el.dataset.europeCountry === country)) return showToast("الدولة موجودة مسبقاً.", true);
    const empty = $("europeTiersEditor").querySelector(".pricing-empty");
    if (empty) $("europeTiersEditor").innerHTML = "";
    $("europeTiersEditor").insertAdjacentHTML("beforeend", `<section class="europe-country-card" data-europe-country="${financeEscape(country)}">
        <div class="europe-country-heading"><h4>${financeEscape(country)}</h4><div>
        <button class="btn btn-secondary btn-small" type="button" data-add-tier="${financeEscape(country)}">إضافة شريحة</button>
        <button class="btn btn-secondary btn-small" type="button" data-remove-europe="${financeEscape(country)}">حذف الدولة</button></div></div>
        <div class="pricing-table-wrap"><table class="pricing-table"><thead><tr><th>من وزن (كغ)</th><th>إلى وزن (كغ)</th><th>الزيادة (€)</th><th>إجراء</th></tr></thead><tbody></tbody></table></div>
    </section>`);
    addEuropeTier(country);
    input.value = "";
}

function addEuropeTier(country) {
    const card = [...document.querySelectorAll("#europeTiersEditor [data-europe-country]")].find(el => el.dataset.europeCountry === country);
    if (!card) return;
    const tbody = card.querySelector("tbody");
    const empty = tbody.querySelector(".pricing-empty");
    if (empty) tbody.innerHTML = "";
    const index = tbody.querySelectorAll("tr[data-tier-index]").length;
    tbody.insertAdjacentHTML("beforeend", `<tr data-tier-index="${index}">
        <td>${pricingInput("", 'data-tier-field="min" min="0.01" step="0.01"')}</td>
        <td>${pricingInput("", 'data-tier-field="max" min="0.01" step="0.01" placeholder="مفتوح"')}</td>
        <td>${pricingInput("", 'data-tier-field="extra" min="0" step="0.01"')}</td>
        <td><button class="btn btn-secondary btn-small" type="button" data-remove-tier="${index}">حذف</button></td>
    </tr>`);
}

async function loadPricing() {
    $("reloadPricing").disabled = true;
    setStatus("pricingStatus", "جارٍ تحميل الأسعار...");
    try {
        const data = await apiRequest("/api/pricing");
        if (!data?.settings || typeof data.settings !== "object") throw new Error("لم يُرجع الخادم كائن إعدادات التسعير.");
        pricingSettings = data.settings;
        renderPricingEditor(pricingSettings);
        $("pricingJson").value = JSON.stringify(pricingSettings, null, 2);
        setStatus("pricingStatus", "تم تحميل الأسعار المركزية.");
    } catch (error) {
        setStatus("pricingStatus", error.message, true);
        showToast(error.message, true);
    } finally {
        $("reloadPricing").disabled = false;
    }
}

async function savePricing() {
    let parsed;
    try {
        parsed = readPricingEditor();
    } catch (error) {
        setStatus("pricingStatus", error.message, true);
        showToast(error.message, true);
        return;
    }
    $("savePricing").disabled = true;
    $("savePricingBottom").disabled = true;
    try {
        const data = await apiRequest("/api/pricing", { method: "PUT", body: JSON.stringify({ settings: parsed }) });
        pricingSettings = data.settings;
        renderPricingEditor(pricingSettings);
        $("pricingJson").value = JSON.stringify(pricingSettings, null, 2);
        setStatus("pricingStatus", "تم حفظ جميع الأسعار في قاعدة بيانات فرع نوى بنجاح.");
        showToast("تم حفظ الأسعار المركزية.");
    } catch (error) {
        setStatus("pricingStatus", error.message, true);
        showToast(error.message, true);
    } finally {
        $("savePricing").disabled = false;
        $("savePricingBottom").disabled = false;
    }
}

function setupPricingEditor() {
    $("savePricingBottom").addEventListener("click", savePricing);
    $("addSyriaCountry").addEventListener("click", addSyriaCountry);
    $("addEuropeCountry").addEventListener("click", addEuropeCountry);
    $("newSyriaCountry").addEventListener("keydown", event => { if (event.key === "Enter") addSyriaCountry(); });
    $("newEuropeCountry").addEventListener("keydown", event => { if (event.key === "Enter") addEuropeCountry(); });

    $("syriaRatesBody").addEventListener("click", event => {
        const button = event.target.closest("[data-remove-syria]");
        if (button) button.closest("tr").remove();
    });
    $("europeTiersEditor").addEventListener("click", event => {
        const add = event.target.closest("[data-add-tier]");
        const removeCountry = event.target.closest("[data-remove-europe]");
        const removeTier = event.target.closest("[data-remove-tier]");
        if (add) addEuropeTier(add.dataset.addTier);
        if (removeCountry) removeCountry.closest("[data-europe-country]").remove();
        if (removeTier) removeTier.closest("tr").remove();
    });
}

document.addEventListener("DOMContentLoaded", () => {
    setupTabs();
    $("reloadPricing").addEventListener("click", loadPricing);
    $("savePricing").addEventListener("click", savePricing);
    setupPricingEditor();
    loadPricing();
    setupFinance();
});


/* =========================================================
   SPLIT MONTHLY FINANCE: OFFICE / EUROPE COD
========================================================= */
let currentFinanceReport = null;
const pendingCodTransfers = new Set();

function financeMoney(value) {
    return `${Number(value || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;
}
function financeEscape(value) {
    return String(value ?? "").replace(/[&<>"']/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);
}
function currentMonthKey() {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
}
function financeStatusLabel(status) {
    const labels = { pending_receiver: "بانتظار المستلم", ready: "جاهزة", sent: "تم الإرسال", arrived: "وصلت", delivery: "قيد التسليم", delivered: "تم التسليم", cancelled: "ملغاة" };
    return labels[status] || status || "غير محدد";
}
function financeShareCards(shares) {
    const names = { branch: "الفرع", developer: "المطور", owner: "المركز" };
    return (shares || []).map(item => `<div class="finance-share-card"><span>${names[item.beneficiary] || financeEscape(item.beneficiary)}</span><strong>${Number(item.percent).toFixed(2)}%</strong><b>${financeMoney(item.amountEur)}</b></div>`).join("") || '<div class="empty-finance">لا توجد مبالغ قابلة للتوزيع.</div>';
}
function financeSummaryCards(summary, type) {
    const cards = [
        ["عدد الشحنات", `${summary.shipmentCount || 0} (${summary.cancelledShipmentCount || 0} ملغاة)`],
        ["قيمة المبيعات", financeMoney(summary.salesTotalEur)],
        [type === "cod" ? "المبالغ المحصلة مركزياً" : "المبالغ المحصلة في المكتب", financeMoney(summary.collectedTotalEur)],
        ["المبالغ المستحقة", financeMoney(summary.outstandingTotalEur)],
        ["رأس المال", financeMoney(summary.capitalTotalEur)],
        ["المصاريف", financeMoney(summary.expensesTotalEur)],
        ["صافي النتيجة", financeMoney(summary.netProfitEur)]
    ];
    return cards.map(([label, value], index) => `<div class="finance-card ${index === 6 ? "finance-profit" : ""}"><span>${label}</span><strong>${value}</strong></div>`).join("");
}
function renderOfficeRows(items, closed) {
    const body = $("officeShipmentsBody");
    $("officeShipmentsCount").textContent = `${items.length} شحنة`;
    if (!items.length) { body.innerHTML = '<tr><td colspan="10" class="empty-finance">لا توجد شحنات مدفوعة في المكتب خلال هذا الشهر.</td></tr>'; return; }
    body.innerHTML = items.map(item => `<tr class="${item.cancelled ? "cancelled-row" : ""}">
        <td>${financeEscape((item.createdAt || "").slice(0, 10))}</td>
        <td><strong>${financeEscape(item.shipmentNumber)}</strong><small>${financeEscape(item.country)}</small></td>
        <td>${financeStatusLabel(item.status)}</td><td>${financeMoney(item.totalEur)}</td><td>${financeMoney(item.collectedEur)}</td><td>${financeMoney(item.outstandingEur)}</td>
        <td><input class="finance-row-input" type="number" min="0" step="0.01" value="${Number(item.capitalEur || 0).toFixed(2)}" data-capital="${financeEscape(item.id)}" ${closed || item.cancelled ? "disabled" : ""}></td>
        <td><input class="finance-row-input" type="number" min="0" step="0.01" value="${Number(item.expensesEur || 0).toFixed(2)}" data-expenses="${financeEscape(item.id)}" ${closed || item.cancelled ? "disabled" : ""}></td>
        <td class="${Number(item.netProfitEur) < 0 ? "negative-money" : "positive-money"}">${financeMoney(item.netProfitEur)}</td>
        <td><button class="btn btn-secondary btn-small" data-save-office-shipment="${financeEscape(item.id)}" ${closed || item.cancelled ? "disabled" : ""}>حفظ</button></td>
    </tr>`).join("");
}
function renderCodRows(items, closed) {
    const body = $("codShipmentsBody");
    $("codShipmentsCount").textContent = `${items.length} شحنة`;
    if (!items.length) { body.innerHTML = '<tr><td colspan="11" class="empty-finance">لا توجد شحنات COD خلال هذا الشهر.</td></tr>'; return; }
    body.innerHTML = items.map(item => {
        const collected = item.collectionStatus === "collected";
        const notRequired = item.collectionStatus === "not_required";
        const transferred = item.transferStatus === "transferred";
        const amountDefault = Number(item.expectedCodEur || item.totalEur || 0);
        return `<tr class="${item.cancelled ? "cancelled-row" : ""}">
            <td>${financeEscape((item.createdAt || "").slice(0, 10))}</td><td><strong>${financeEscape(item.shipmentNumber)}</strong><small>${financeEscape(item.country)}</small></td>
            <td>${financeMoney(item.totalEur)}</td><td>${financeMoney(item.settlementAmountEur ?? item.collectedEur)}</td><td>${financeMoney(Math.max(0, Number(item.expectedCodEur ?? item.totalEur ?? 0) - Number(item.settlementAmountEur ?? item.collectedEur)))}</td>
            <td><input class="finance-row-input" type="number" min="0" step="0.01" value="${Number(item.capitalEur || 0).toFixed(2)}" data-capital="${financeEscape(item.id)}" ${closed || item.cancelled ? "disabled" : ""}></td>
            <td><input class="finance-row-input" type="number" min="0" step="0.01" value="${Number(item.expensesEur || 0).toFixed(2)}" data-expenses="${financeEscape(item.id)}" ${closed || item.cancelled ? "disabled" : ""}></td>
            <td class="${Number(item.netProfitEur) < 0 ? "negative-money" : "positive-money"}">${financeMoney(item.netProfitEur)}</td>
            <td><span class="settlement-state ${collected || notRequired ? "state-done" : "state-pending"}">${notRequired ? "لا يوجد مبلغ للتحصيل" : (collected ? "تم التحصيل" : "بانتظار التحصيل")}</span>${!collected && !notRequired ? `<input class="finance-row-input cod-collect-input" type="number" min="0.01" step="0.01" value="${amountDefault.toFixed(2)}" data-cod-amount="${financeEscape(item.id)}" aria-label="مبلغ التحصيل">` : ""}</td>
            <td><span class="settlement-state ${transferred ? "state-done" : "state-pending"}">${transferred ? `تم التحويل · ${financeMoney(item.transferredAmountEur)}` : "لم يتم التحويل"}</span></td>
            <td class="cod-actions"><button class="btn btn-secondary btn-small" data-save-cod-shipment="${financeEscape(item.id)}" ${closed || item.cancelled ? "disabled" : ""}>حفظ التكاليف</button>
            ${!collected && !notRequired ? `<button class="btn btn-primary btn-small" data-record-cod-collection="${financeEscape(item.id)}" ${item.cancelled ? "disabled" : ""}>تأكيد التحصيل</button>` : ""}
            ${collected && !transferred && closed ? `<button class="btn btn-primary btn-small" data-record-cod-transfer="${financeEscape(item.id)}">تأكيد تحويل حصة نوى</button>` : ""}</td>
        </tr>`;
    }).join("");
}
function renderLateSettlements(items) {
    const body = $("lateCodSettlementsBody");
    if (!items?.length) { body.innerHTML = '<tr><td colspan="6" class="empty-finance">لا توجد تسويات لشحنات من دورات سابقة خلال هذا الشهر.</td></tr>'; return; }
    body.innerHTML = items.map(item => `<tr><td><strong>${financeEscape(item.shipmentNumber)}</strong><small>${financeEscape(item.country)}</small></td>
        <td>${financeEscape((item.createdAt || "").slice(0, 7))}</td><td>${financeEscape((item.collectedAt || "").slice(0, 10))}</td><td>${financeMoney(item.amountEur)}</td>
        <td><span class="settlement-state ${item.transferStatus === "transferred" ? "state-done" : "state-pending"}">${item.transferStatus === "transferred" ? "تم التحويل" : "بانتظار تحويل حصة نوى"}</span></td>
        <td>${financeMoney(item.transferredAmountEur)}
            ${item.transferStatus === "pending" ? `<button class="btn btn-primary btn-small late-cod-transfer-btn" type="button" data-record-late-cod-transfer="${financeEscape(item.shipmentId)}">تأكيد تحويل حصة نوى</button>` : ""}
        </td></tr>`).join("");
}
function renderFinanceCycle(report) {
    currentFinanceReport = report;
    const closed = report.cycle.status === "closed";
    $("financeCycleStatus").textContent = `${closed ? "دورة مغلقة ومعتمدة" : "دورة مفتوحة"} · ${report.cycle.periodStart.slice(0, 10)} إلى ${report.cycle.periodEnd}`;
    $("financeCycleStatus").classList.toggle("closed", closed);
    $("legacyFinanceNotice").hidden = !report.cycle.legacyClosed;
    const unavailable = Boolean(report.cycle.legacyClosed);
    const policy = document.querySelector(".finance-policy-notice");
    if (policy) policy.textContent = `نسب التوزيع ثابتة: الفرع ${PROFIT_SHARES.branch}%، المطور ${PROFIT_SHARES.developer}%، المركز ${PROFIT_SHARES.center}%. لا يتم توزيع أي خسارة. شحنات COD تُسجّل إيراداتها في دورة إنشاء الشحنة؛ والتحصيل اللاحق تسوية فقط لا تعيد فتح دورة مغلقة ولا تكرر الإيراد أو الربح.`;
    if (unavailable) {
        $("officeSummary").innerHTML = '<div class="empty-finance">لا تتوفر لقطة تفصيلية للدفع المكتبي في هذه الدورة التاريخية.</div>';
        $("codSummary").innerHTML = '<div class="empty-finance">لا تتوفر لقطة تفصيلية لشحنات COD في هذه الدورة التاريخية.</div>';
        $("officeShares").innerHTML = '<div class="empty-finance">لا يمكن إعادة توزيع دورة مغلقة سابقة.</div>';
        $("codShares").innerHTML = '<div class="empty-finance">لا يمكن إعادة توزيع دورة مغلقة سابقة.</div>';
        $("officeShipmentsBody").innerHTML = '<tr><td colspan="10" class="empty-finance">التفصيل غير متاح للدورات القديمة المغلقة.</td></tr>';
        $("codShipmentsBody").innerHTML = '<tr><td colspan="11" class="empty-finance">التفصيل غير متاح للدورات القديمة المغلقة.</td></tr>';
    }
    for (const [type, prefix] of [["office", "office"], ["cod", "cod"]]) {
        const segment = report[type];
        if (!unavailable) $(`${prefix}Summary`).innerHTML = financeSummaryCards(segment.summary, type);
        $(`${prefix}GeneralExpenses`).value = Number(segment.generalExpensesEur || 0).toFixed(2);
        $(`${prefix}FinanceNotes`).value = segment.notes || "";
        $(`${prefix}GeneralExpenses`).disabled = closed || unavailable;
        $(`${type === "office" ? "saveOfficeExpenses" : "saveCodExpenses"}`).disabled = closed || unavailable;
        if (!unavailable) $(`${prefix}Shares`).innerHTML = financeShareCards(segment.summary.shares);
    }
    if (!unavailable) {
        renderOfficeRows(report.office.shipments, closed);
        renderCodRows(report.cod.shipments, closed);
    }
    renderLateSettlements(report.lateSettlements);
    $("closeFinanceCycle").disabled = closed || unavailable;
    $("closeFinanceCycle").textContent = closed ? "تم إغلاق الدورة واعتماد التقريرين" : "إغلاق الدورة واعتماد التقريرين";
    const reopenButton = $("reopenFinanceCycle");
    reopenButton.hidden = !closed || unavailable;
    reopenButton.disabled = false;
    reopenButton.textContent = "إعادة فتح الدورة";
    if (unavailable) {
        $("financeStatus").textContent = "هذه دورة تاريخية مغلقة قبل تطبيق الفصل المحاسبي؛ تفاصيلها الأصلية محفوظة دون تعديل.";
    }
}
async function loadFinanceCycle() {
    const month = $("financeMonth").value;
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) { setStatus("financeStatus", "اختر شهراً صحيحاً.", true); return; }
    $("reloadFinance").disabled = true;
    setStatus("financeStatus", "جارٍ تحميل تقريري المكتب وCOD...");
    try {
        const report = await apiRequest(`/api/financial-reports?month=${encodeURIComponent(month)}`);
        renderFinanceCycle(report);
        setStatus("financeStatus", "تم تحديث التقريرين الماليين.");
        await loadFinanceHistory();
    } catch (error) { setStatus("financeStatus", error.message, true); $("financeCycleStatus").textContent = "تعذر تحميل الدورة"; showToast(error.message, true); }
    finally { $("reloadFinance").disabled = false; }
}
async function loadFinanceHistory() {
    const body = $("financeHistoryBody");
    if (!sessionStorage.getItem("asfaar_nawa_finance_token")) { body.innerHTML = '<tr><td colspan="10" class="empty-finance">أدخل مفتاح حماية المحاسبة أولاً.</td></tr>'; return; }
    $("reloadFinanceHistory").disabled = true;
    try {
        const result = await apiRequest("/api/financial-cycles/history?limit=60");
        const cycles = Array.isArray(result.cycles) ? result.cycles : [];
        body.innerHTML = cycles.length ? cycles.map(item => `<tr><td><strong>${financeEscape(item.month)}</strong></td>
            <td><span class="history-status ${item.status === "closed" ? "is-closed" : "is-open"}">${item.status === "closed" ? "مغلقة ومعتمدة" : "مفتوحة"}</span></td>
            <td>${Number(item.shipmentCount || 0)} <small>(${Number(item.cancelledShipmentCount || 0)} ملغاة)</small></td>
            <td>${financeMoney(item.salesTotalEur)}</td><td>${financeMoney(item.collectedTotalEur)}</td><td>${financeMoney(item.outstandingTotalEur)}</td>
            <td>${financeMoney(item.capitalTotalEur)}</td><td>${financeMoney(item.expensesTotalEur)}</td><td>${financeMoney(item.netProfitEur)}</td>
            <td><button class="btn btn-secondary btn-small" data-view-finance-month="${financeEscape(item.month)}">عرض الشهر</button></td></tr>`).join("") : '<tr><td colspan="10" class="empty-finance">لا توجد دورات سابقة.</td></tr>';
        setStatus("financeHistoryStatus", `تم تحميل ${cycles.length} دورة.`);
    } catch (error) { setStatus("financeHistoryStatus", error.message, true); }
    finally { $("reloadFinanceHistory").disabled = false; }
}
async function saveSegmentExpenses(type) {
    if (!currentFinanceReport) return;
    const prefix = type === "office" ? "office" : "cod";
    try {
        const report = await apiRequest(`/api/financial-reports/${currentFinanceReport.cycle.month}/segments/${type}`, {
            method: "PUT", body: JSON.stringify({ generalExpensesEur: Number($(`${prefix}GeneralExpenses`).value), notes: $(`${prefix}FinanceNotes`).value })
        });
        renderFinanceCycle(report); setStatus("financeStatus", `تم حفظ مصاريف ${type === "office" ? "المكتب" : "COD"}.`); showToast("تم حفظ المصاريف.");
    } catch (error) { setStatus("financeStatus", error.message, true); showToast(error.message, true); }
}
async function saveShipmentFinance(shipmentId) {
    if (!currentFinanceReport) return;
    const month = currentFinanceReport.cycle.month;
    const capital = document.querySelector(`[data-capital="${CSS.escape(shipmentId)}"]`);
    const expenses = document.querySelector(`[data-expenses="${CSS.escape(shipmentId)}"]`);
    const capitalEur = Number(capital?.value), expensesEur = Number(expenses?.value);
    if (![capitalEur, expensesEur].every(value => Number.isFinite(value) && value >= 0)) {
        setStatus("financeStatus", "رأس المال والمصاريف يجب أن يكونا أرقاماً موجبة أو صفراً.", true);
        return;
    }

    try {
        // استجابة PUT قد تكون نتيجة تحديث مختصرة وليست تقريراً كاملاً؛ لذلك لا نمررها إلى renderFinanceCycle.
        await apiRequest(`/api/financial-reports/${month}/shipments/${encodeURIComponent(shipmentId)}`, {
            method: "PUT",
            body: JSON.stringify({ capitalEur, expensesEur })
        });

        // نعيد جلب التقرير الكامل بعد نجاح الحفظ حتى لا نحاول قراءة summary من استجابة ناقصة.
        const report = await apiRequest(`/api/financial-reports?month=${encodeURIComponent(month)}`);
        if (!report?.cycle || !report?.office?.summary || !report?.cod?.summary) {
            throw new Error("تم إرسال التكاليف، لكن الخادم لم يُرجع التقرير المالي الكامل عند التحديث. أعد تحميل التقرير للتحقق من القيم.");
        }

        renderFinanceCycle(report);
        setStatus("financeStatus", "تم حفظ تكاليف الشحنة وتحديث التقرير.");
        showToast("تم حفظ التكاليف وتحديث التقرير.");
    } catch (error) {
        setStatus("financeStatus", error.message, true);
        showToast(error.message, true);
    }
}
async function recordCodCollection(shipmentId) {
    const input = document.querySelector(`[data-cod-amount="${CSS.escape(shipmentId)}"]`);
    const amountEur = Number(input?.value);
    if (!Number.isFinite(amountEur) || amountEur <= 0) { showToast("أدخل مبلغ التحصيل الصحيح.", true); return; }
    if (!confirm(`تأكيد تسجيل تحصيل ${financeMoney(amountEur)} لدى الإدارة المركزية؟ لا يمكن تكرار هذا القيد بعد اعتماده.`)) return;
    try {
        await apiRequest(`/api/financial-reports/cod/${encodeURIComponent(shipmentId)}/collection`, { method: "PUT", body: JSON.stringify({ amountEur }) });
        showToast("تم تسجيل التحصيل لدى الإدارة المركزية."); await loadFinanceCycle();
    } catch (error) { showToast(error.message, true); }
}
async function recordCodTransfer(shipmentId, isLateSettlement = false, triggerButton = null) {
    if (!shipmentId || pendingCodTransfers.has(shipmentId)) return;
    const promptText = isLateSettlement
        ? "تأكيد أن الإدارة المركزية حوّلت حصة فرع نوى لهذه الشحنة السابقة؟ سيُسجل التحويل كتسوية فقط ولن تتغير الدورة الأصلية."
        : "تأكيد أن الإدارة المركزية حوّلت حصة فرع نوى لهذه الشحنة؟";
    if (!confirm(promptText)) return;

    pendingCodTransfers.add(shipmentId);
    if (triggerButton) {
        triggerButton.disabled = true;
        triggerButton.textContent = "جارٍ تسجيل التحويل...";
    }
    try {
        const result = await apiRequest(`/api/financial-reports/cod/${encodeURIComponent(shipmentId)}/transfer`, { method: "PUT", body: JSON.stringify({}) });
        showToast(`تم تسجيل تحويل حصة نوى: ${financeMoney(result.transferredAmountEur)}.`);
        await loadFinanceCycle();
    } catch (error) {
        showToast(error.message, true);
    } finally {
        pendingCodTransfers.delete(shipmentId);
        if (triggerButton?.isConnected) {
            triggerButton.disabled = false;
            triggerButton.textContent = "تأكيد تحويل حصة نوى";
        }
    }
}
async function closeFinanceCycle() {
    if (!currentFinanceReport || currentFinanceReport.cycle.status === "closed") return;
    const zeroValueCod = (currentFinanceReport.cod.shipments || []).filter(item =>
        Number(item.expectedCodEur || 0) <= 0
    );
    if (zeroValueCod.length) {
        const message = `لا يمكن إغلاق الدورة حالياً: يوجد ${zeroValueCod.length} شحنة COD بقيمة تحصيل صفرية. نسخة Worker الحالية ترسل الحالة not_required بينما قيد D1 يسمح فقط بـ pending أو collected. يجب إصلاح توافق Worker قبل الإغلاق. لم يتم إجراء أي تغيير على الدورة.`;
        setStatus("financeStatus", message, true);
        showToast("تعذر الإغلاق بسبب تعارض حالة COD الصفرية مع قاعدة البيانات.", true);
        return;
    }
    const totalProfit = Number(currentFinanceReport.office.summary.netProfitEur || 0) + Number(currentFinanceReport.cod.summary.netProfitEur || 0);
    if (!confirm(`تأكيد إغلاق دورة ${currentFinanceReport.cycle.month}؟\nنتيجة المكتب: ${financeMoney(currentFinanceReport.office.summary.netProfitEur)}\nنتيجة COD: ${financeMoney(currentFinanceReport.cod.summary.netProfitEur)}\nالإجمالي: ${financeMoney(totalProfit)}\nلن يمكن تعديل الحسابات بعد الإغلاق.`)) return;
    $("closeFinanceCycle").disabled = true;
    try {
        const report = await apiRequest(`/api/financial-reports/${currentFinanceReport.cycle.month}/close`, { method: "POST", body: JSON.stringify({}) });
        renderFinanceCycle(report); showToast("تم إغلاق الدورة وحفظ التقريرين ونسب التوزيع."); setStatus("financeStatus", "تم اعتماد الدورة المالية."); await loadFinanceHistory();
    } catch (error) { showToast(error.message, true); setStatus("financeStatus", error.message, true); }
    finally { $("closeFinanceCycle").disabled = currentFinanceReport?.cycle.status === "closed"; }
}
async function reopenFinanceCycle() {
    if (!currentFinanceReport || currentFinanceReport.cycle.status !== "closed") return;
    if (currentFinanceReport.cycle.legacyClosed) {
        showToast("لا يمكن إعادة فتح دورة تاريخية من النظام السابق.", true);
        return;
    }

    const month = currentFinanceReport.cycle.month;
    const confirmed = confirm(
        `تنبيه: أنت على وشك إعادة فتح دورة ${month}.\\n` +
        "ستبقى اللقطات والسجلات القديمة محفوظة دون حذف، لكن التقرير بعد الفتح سيُعاد احتسابه من البيانات الحالية. " +
        "يمكنك تعديل المصاريف والتكاليف ثم إغلاق الدورة مجدداً لاعتماد لقطة محدثة.\\n\\n" +
        "هل تريد المتابعة؟"
    );
    if (!confirmed) return;

    const button = $("reopenFinanceCycle");
    button.disabled = true;
    button.textContent = "جارٍ إعادة الفتح...";
    setStatus("financeStatus", `جارٍ إعادة فتح دورة ${month}...`);

    try {
        const report = await apiRequest(`/api/financial-reports/${encodeURIComponent(month)}/reopen`, {
            method: "POST",
            body: JSON.stringify({})
        });
        if (!report?.cycle || report.cycle.status !== "draft" || !report?.office?.summary || !report?.cod?.summary) {
            throw new Error("لم يُرجع الخادم تقريراً مفتوحاً كاملاً. أعد تحميل التقرير للتحقق من حالة الدورة.");
        }

        renderFinanceCycle(report);
        setStatus("financeStatus", `تمت إعادة فتح دورة ${month}. اللقطات السابقة ما زالت محفوظة.`);
        showToast(`تمت إعادة فتح دورة ${month} بنجاح.`);
        await loadFinanceHistory();
    } catch (error) {
        setStatus("financeStatus", error.message, true);
        showToast(error.message, true);
    } finally {
        button.disabled = false;
        if (currentFinanceReport?.cycle.status === "closed") {
            button.hidden = false;
            button.textContent = "إعادة فتح الدورة";
        }
    }
}

function setupFinance() {
    $("financeMonth").value = currentMonthKey();
    $("activateFinanceToken").addEventListener("click", () => {
        const token = $("financeAdminToken").value.trim();
        if (!token) { setStatus("financeStatus", "أدخل مفتاح حماية المحاسبة أولاً.", true); return; }
        sessionStorage.setItem("asfaar_nawa_finance_token", token); loadFinanceCycle();
    });
    $("printFinance").addEventListener("click", () => window.print());
    $("reloadFinance").addEventListener("click", loadFinanceCycle);
    $("reloadFinanceHistory").addEventListener("click", loadFinanceHistory);
    $("financeMonth").addEventListener("change", loadFinanceCycle);
    $("saveOfficeExpenses").addEventListener("click", () => saveSegmentExpenses("office"));
    $("saveCodExpenses").addEventListener("click", () => saveSegmentExpenses("cod"));
    $("closeFinanceCycle").addEventListener("click", closeFinanceCycle);
    $("reopenFinanceCycle").addEventListener("click", reopenFinanceCycle);
    $("financeHistoryBody").addEventListener("click", event => {
        const button = event.target.closest("[data-view-finance-month]");
        if (button) { $("financeMonth").value = button.dataset.viewFinanceMonth; loadFinanceCycle(); }
    });
    $("officeShipmentsBody").addEventListener("click", event => {
        const button = event.target.closest("[data-save-office-shipment]");
        if (button) saveShipmentFinance(button.dataset.saveOfficeShipment);
    });
    $("codShipmentsBody").addEventListener("click", event => {
        const save = event.target.closest("[data-save-cod-shipment]");
        const collect = event.target.closest("[data-record-cod-collection]");
        const transfer = event.target.closest("[data-record-cod-transfer]");
        if (save) saveShipmentFinance(save.dataset.saveCodShipment);
        if (collect) recordCodCollection(collect.dataset.recordCodCollection);
        if (transfer) recordCodTransfer(transfer.dataset.recordCodTransfer);
    });
    $("lateCodSettlementsBody").addEventListener("click", event => {
        const transfer = event.target.closest("[data-record-late-cod-transfer]");
        if (transfer) recordCodTransfer(transfer.dataset.recordLateCodTransfer, true, transfer);
    });
    if (sessionStorage.getItem("asfaar_nawa_finance_token")) {
        $("financeCycleStatus").textContent = "مفتاح الحماية محفوظ لهذه الجلسة؛ جارٍ تحميل التقارير."; loadFinanceCycle();
    }
}