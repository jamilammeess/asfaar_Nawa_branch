"use strict";

const API_BASE_URL = "https://asfaar-nawa-api.jamillameess.workers.dev";
const $ = id => document.getElementById(id);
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
                ...(path.startsWith("/api/financial-cycles") && sessionStorage.getItem("asfaar_nawa_finance_token")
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

function updateSharesTotal() {
    const values = ["branchPercent", "developerPercent", "ownerPercent"].map(id => Number($(id).value));
    const valid = values.every((value, index) => $( ["branchPercent", "developerPercent", "ownerPercent"][index] ).value.trim() !== "" && Number.isFinite(value));
    const total = valid ? values.reduce((sum, value) => sum + value, 0) : 0;
    $("sharesTotal").textContent = `${total.toFixed(2)}%`;
    $("sharesTotal").classList.toggle("invalid", valid && Math.round(total * 100) !== 10000);
}

async function loadShares() {
    $("reloadShares").disabled = true;
    setStatus("sharesStatus", "جارٍ تحميل النسب...");
    try {
        const data = await apiRequest("/api/profit-shares");
        if (data.configured && data.shares) {
            $("branchPercent").value = data.shares.branchPercent;
            $("developerPercent").value = data.shares.developerPercent;
            $("ownerPercent").value = data.shares.ownerPercent;
            $("sharesNotice").textContent = "النسب مضبوطة ومحفوظة في قاعدة بيانات فرع نوى.";
        } else {
            $("branchPercent").value = ""; $("developerPercent").value = ""; $("ownerPercent").value = "";
            $("sharesNotice").textContent = "النسب غير مضبوطة بعد. أدخل النسب الثلاث واحفظها بعد التأكد أن مجموعها 100%.";
        }
        updateSharesTotal();
        setStatus("sharesStatus", "تم تحديث حالة النسب.");
    } catch (error) { setStatus("sharesStatus", error.message, true); $("sharesNotice").textContent = "تعذر قراءة حالة النسب من الخادم."; showToast(error.message, true); }
    finally { $("reloadShares").disabled = false; }
}

async function saveShares() {
    const ids = ["branchPercent", "developerPercent", "ownerPercent"];
    const raw = ids.map(id => $(id).value.trim());
    if (raw.some(value => value === "")) { setStatus("sharesStatus", "أدخل النسب الثلاث قبل الحفظ.", true); return; }
    const values = raw.map(Number);
    if (values.some(value => !Number.isFinite(value) || value < 0 || value > 100 || Math.round(value * 100) !== value * 100)) { setStatus("sharesStatus", "كل نسبة يجب أن تكون بين 0 و100 وبحد أقصى منزلتين عشريتين.", true); return; }
    const total = values.reduce((sum, value) => sum + value, 0);
    if (Math.round(total * 100) !== 10000) { setStatus("sharesStatus", `مجموع النسب يجب أن يساوي 100%. المجموع الحالي ${total.toFixed(2)}%.`, true); return; }
    $("saveShares").disabled = true;
    try {
        const result = await apiRequest("/api/profit-shares", { method: "PUT", body: JSON.stringify({ shares: { branchPercent: values[0], developerPercent: values[1], ownerPercent: values[2] } }) });
        if (!result.configured) throw new Error("لم يؤكد الخادم حفظ النسب.");
        setStatus("sharesStatus", "تم حفظ نسب التوزيع بنجاح.");
        $("sharesNotice").textContent = "النسب مضبوطة ومحفوظة في قاعدة بيانات فرع نوى.";
        showToast("تم حفظ نسب توزيع الأرباح.");
        await loadShares();
    } catch (error) { setStatus("sharesStatus", error.message, true); showToast(error.message, true); }
    finally { $("saveShares").disabled = false; }
}

document.addEventListener("DOMContentLoaded", () => {
    setupTabs();
    $("reloadPricing").addEventListener("click", loadPricing);
    $("savePricing").addEventListener("click", savePricing);
    setupPricingEditor();
    $("reloadShares").addEventListener("click", loadShares);
    $("saveShares").addEventListener("click", saveShares);
    ["branchPercent", "developerPercent", "ownerPercent"].forEach(id => $(id).addEventListener("input", updateSharesTotal));
    loadPricing(); loadShares();
    setupFinance();
});


/* =========================================================
   MONTHLY FINANCIAL CYCLES
========================================================= */
let currentFinanceReport = null;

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
    const labels = {
        pending_receiver: "بانتظار المستلم", ready: "جاهزة", sent: "تم الإرسال",
        arrived: "وصلت", delivery: "قيد التسليم", delivered: "تم التسليم", cancelled: "ملغاة"
    };
    return labels[status] || status || "غير محدد";
}

async function loadFinanceCycle() {
    const month = $("financeMonth").value;
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
        setStatus("financeStatus", "اختر شهراً صحيحاً.", true);
        return;
    }
    $("reloadFinance").disabled = true;
    setStatus("financeStatus", "جارٍ تحميل الدورة والشحنات...");
    try {
        const report = await apiRequest(`/api/financial-cycles?month=${encodeURIComponent(month)}`);
        currentFinanceReport = report;
        renderFinanceCycle(report);
        setStatus("financeStatus", "تم تحديث التقرير المالي.");
        await loadFinanceHistory();
    } catch (error) {
        setStatus("financeStatus", error.message, true);
        $("financeCycleStatus").textContent = "تعذر تحميل الدورة";
        showToast(error.message, true);
    } finally {
        $("reloadFinance").disabled = false;
    }
}

async function loadFinanceHistory() {
    const body = $("financeHistoryBody");
    if (!sessionStorage.getItem("asfaar_nawa_finance_token")) {
        body.innerHTML = '<tr><td colspan="10" class="empty-finance">أدخل مفتاح حماية المحاسبة أولاً.</td></tr>';
        return;
    }

    $("reloadFinanceHistory").disabled = true;
    setStatus("financeHistoryStatus", "جارٍ تحميل سجل الدورات...");
    try {
        const result = await apiRequest("/api/financial-cycles/history?limit=60");
        const cycles = Array.isArray(result.cycles) ? result.cycles : [];
        if (!cycles.length) {
            body.innerHTML = '<tr><td colspan="10" class="empty-finance">لا توجد دورات سابقة مسجلة حتى الآن. اختر شهراً من الأعلى لبدء دورة مالية.</td></tr>';
        } else {
            body.innerHTML = cycles.map(item => {
                const closed = item.status === "closed";
                const statusLabel = closed ? "مغلقة ومعتمدة" : "مفتوحة";
                const netClass = Number(item.netProfitEur) < 0 ? "negative-money" : "positive-money";
                return `<tr>
                    <td><strong>${financeEscape(item.month)}</strong></td>
                    <td><span class="history-status ${closed ? "is-closed" : "is-open"}">${statusLabel}</span></td>
                    <td>${Number(item.shipmentCount || 0)} <small>(${Number(item.cancelledShipmentCount || 0)} ملغاة)</small></td>
                    <td>${financeMoney(item.salesTotalEur)}</td>
                    <td>${financeMoney(item.collectedTotalEur)}</td>
                    <td>${financeMoney(item.outstandingTotalEur)}</td>
                    <td>${financeMoney(item.capitalTotalEur)}</td>
                    <td>${financeMoney(item.expensesTotalEur)}</td>
                    <td class="${netClass}">${financeMoney(item.netProfitEur)}</td>
                    <td><button class="btn btn-secondary btn-small" type="button" data-view-finance-month="${financeEscape(item.month)}">عرض الشهر</button></td>
                </tr>`;
            }).join("");
        }
        setStatus("financeHistoryStatus", `تم تحميل ${cycles.length} دورة.`);
    } catch (error) {
        body.innerHTML = '<tr><td colspan="10" class="empty-finance">تعذر تحميل سجل الدورات.</td></tr>';
        setStatus("financeHistoryStatus", error.message, true);
    } finally {
        $("reloadFinanceHistory").disabled = false;
    }
}

function renderFinanceCycle(report) {
    const cycle = report.cycle;
    const summary = report.summary;
    const closed = cycle.status === "closed";
    $("financeCycleStatus").textContent = closed
        ? `دورة مغلقة ومعتمدة · ${cycle.periodStart.slice(0, 10)} إلى ${cycle.periodEnd}`
        : `دورة مفتوحة · ${cycle.periodStart.slice(0, 10)} إلى ${cycle.periodEnd}`;
    $("financeCycleStatus").classList.toggle("closed", closed);
    $("generalExpensesEur").value = Number(cycle.generalExpensesEur || 0).toFixed(2);
    $("financeNotes").value = cycle.notes || "";
    $("generalExpensesEur").disabled = closed;
    $("financeNotes").disabled = closed;
    $("saveCycleExpenses").disabled = closed;
    $("closeFinanceCycle").disabled = closed;
    $("closeFinanceCycle").textContent = closed ? "تم إغلاق الدورة واعتمادها" : "إغلاق الدورة واعتماد التوزيع";

    const cards = [
        ["عدد الشحنات", `${summary.shipmentCount} (${summary.cancelledShipmentCount} ملغاة)`],
        ["قيمة المبيعات", financeMoney(summary.salesTotalEur)],
        ["المبالغ المحصلة", financeMoney(summary.collectedTotalEur)],
        ["المبالغ المستحقة", financeMoney(summary.outstandingTotalEur)],
        ["رأس المال", financeMoney(summary.capitalTotalEur)],
        ["المصاريف", financeMoney(summary.expensesTotalEur)],
        ["صافي الربح النقدي", financeMoney(summary.netProfitEur)]
    ];
    $("financeSummary").innerHTML = cards.map(([label, value], index) =>
        `<div class="finance-card ${index === 6 ? "finance-profit" : ""}"><span>${label}</span><strong>${value}</strong></div>`
    ).join("");

    $("financeShipmentsCount").textContent = `${report.shipments.length} شحنة`;
    if (!report.shipments.length) {
        $("financeShipmentsBody").innerHTML = '<tr><td colspan="10" class="empty-finance">لا توجد شحنات مسجلة خلال هذا الشهر.</td></tr>';
    } else {
        $("financeShipmentsBody").innerHTML = report.shipments.map(item => {
            const net = item.netProfitEur;
            return `<tr class="${item.cancelled ? "cancelled-row" : ""}">
                <td>${financeEscape((item.createdAt || "").slice(0, 10))}</td>
                <td><strong>${financeEscape(item.shipmentNumber)}</strong><small>${financeEscape(item.country)}</small></td>
                <td>${financeEscape(financeStatusLabel(item.status))}</td>
                <td>${financeMoney(item.totalEur)}</td>
                <td>${financeMoney(item.collectedEur)}</td>
                <td>${financeMoney(item.outstandingEur)}</td>
                <td><input class="finance-row-input" type="number" min="0" step="0.01" value="${Number(item.capitalEur).toFixed(2)}" data-capital="${financeEscape(item.id)}" ${closed || item.cancelled ? "disabled" : ""}></td>
                <td><input class="finance-row-input" type="number" min="0" step="0.01" value="${Number(item.expensesEur).toFixed(2)}" data-expenses="${financeEscape(item.id)}" ${closed || item.cancelled ? "disabled" : ""}></td>
                <td class="${net < 0 ? "negative-money" : "positive-money"}">${financeMoney(net)}</td>
                <td><button class="btn btn-secondary btn-small" data-save-shipment-finance="${financeEscape(item.id)}" ${closed || item.cancelled ? "disabled" : ""}>حفظ</button></td>
            </tr>`;
        }).join("");
    }

    const shareNames = { branch: "الفرع", developer: "المطور", owner: "مالك المؤسسة" };
    if (!report.shares?.length) {
        $("financeShares").innerHTML = '<div class="empty-finance">لم يتم ضبط نسب التوزيع. انتقل إلى تبويب إدارة النسب واضبط مجموع 100%.</div>';
    } else {
        $("financeShares").innerHTML = report.shares.map(share =>
            `<div class="finance-share-card"><span>${shareNames[share.beneficiary] || financeEscape(share.beneficiary)}</span><strong>${Number(share.percent).toFixed(2)}%</strong><b>${financeMoney(share.amountEur)}</b></div>`
        ).join("");
    }
    $("financeDistributionNote").textContent = summary.netProfitEur > 0
        ? `صافي الربح القابل للتوزيع ${financeMoney(summary.netProfitEur)}. ${closed ? "النسب أدناه محفوظة كلقطة اعتماد لهذه الدورة." : "المبالغ أدناه تقديرية حتى إغلاق الدورة."}`
        : `لا يوجد ربح موجب قابل للتوزيع؛ نتيجة الدورة ${financeMoney(summary.netProfitEur)}. لن تُوزع نسب على رأس المال أو على خسارة.`;
}

async function saveCycleExpenses() {
    if (!currentFinanceReport) return;
    const body = {
        generalExpensesEur: Number($("generalExpensesEur").value),
        notes: $("financeNotes").value
    };
    if (!Number.isFinite(body.generalExpensesEur) || body.generalExpensesEur < 0) {
        setStatus("financeStatus", "أدخل مصاريف صحيحة لا تقل عن صفر.", true); return;
    }
    $("saveCycleExpenses").disabled = true;
    try {
        const report = await apiRequest(`/api/financial-cycles/${currentFinanceReport.cycle.month}`, {
            method: "PUT", body: JSON.stringify(body)
        });
        currentFinanceReport = report;
        renderFinanceCycle(report);
        setStatus("financeStatus", "تم حفظ مصاريف الدورة.");
        showToast("تم حفظ مصاريف الدورة.");
        await loadFinanceHistory();
    } catch (error) { setStatus("financeStatus", error.message, true); showToast(error.message, true); }
    finally { $("saveCycleExpenses").disabled = currentFinanceReport?.cycle.status === "closed"; }
}

async function saveShipmentFinance(shipmentId) {
    if (!currentFinanceReport) return;
    const capitalInput = document.querySelector(`[data-capital="${CSS.escape(shipmentId)}"]`);
    const expensesInput = document.querySelector(`[data-expenses="${CSS.escape(shipmentId)}"]`);
    const capitalEur = Number(capitalInput?.value);
    const expensesEur = Number(expensesInput?.value);
    if (![capitalEur, expensesEur].every(value => Number.isFinite(value) && value >= 0)) {
        setStatus("financeStatus", "رأس المال والمصاريف يجب أن يكونا أرقاماً موجبة أو صفراً.", true); return;
    }
    try {
        const report = await apiRequest(`/api/financial-cycles/${currentFinanceReport.cycle.month}/shipments/${encodeURIComponent(shipmentId)}`, {
            method: "PUT", body: JSON.stringify({ capitalEur, expensesEur })
        });
        currentFinanceReport = report;
        renderFinanceCycle(report);
        setStatus("financeStatus", "تم حفظ الحسابات المالية للشحنة.");
        showToast("تم حفظ رأس المال ومصاريف الشحنة.");
    } catch (error) { setStatus("financeStatus", error.message, true); showToast(error.message, true); }
}

async function closeFinanceCycle() {
    if (!currentFinanceReport || currentFinanceReport.cycle.status === "closed") return;
    const summary = currentFinanceReport.summary;
    const confirmed = confirm(`تأكيد إغلاق دورة ${currentFinanceReport.cycle.month}؟\nصافي الربح: ${financeMoney(summary.netProfitEur)}\nبعد الإغلاق لن يمكن تعديل حسابات الدورة من الواجهة.`);
    if (!confirmed) return;
    $("closeFinanceCycle").disabled = true;
    try {
        const report = await apiRequest(`/api/financial-cycles/${currentFinanceReport.cycle.month}/close`, {
            method: "POST", body: JSON.stringify({})
        });
        currentFinanceReport = report;
        renderFinanceCycle(report);
        setStatus("financeStatus", "تم إغلاق الدورة وحفظ لقطة توزيع الأرباح.");
        showToast("تم اعتماد الدورة المالية بنجاح.");
        await loadFinanceHistory();
    } catch (error) { setStatus("financeStatus", error.message, true); showToast(error.message, true); }
    finally { $("closeFinanceCycle").disabled = currentFinanceReport?.cycle.status === "closed"; }
}

function setupFinance() {
    $("financeMonth").value = currentMonthKey();
    $("activateFinanceToken").addEventListener("click", () => {
        const token = $("financeAdminToken").value.trim();
        if (!token) { setStatus("financeStatus", "أدخل مفتاح حماية المحاسبة أولاً.", true); return; }
        sessionStorage.setItem("asfaar_nawa_finance_token", token);
        loadFinanceCycle();
    });
    $("printFinance").addEventListener("click", () => window.print());
    $("reloadFinance").addEventListener("click", loadFinanceCycle);
    $("reloadFinanceHistory").addEventListener("click", loadFinanceHistory);
    $("financeHistoryBody").addEventListener("click", event => {
        const button = event.target.closest("[data-view-finance-month]");
        if (!button) return;
        $("financeMonth").value = button.dataset.viewFinanceMonth;
        loadFinanceCycle();
    });
    $("financeMonth").addEventListener("change", loadFinanceCycle);
    $("saveCycleExpenses").addEventListener("click", saveCycleExpenses);
    $("closeFinanceCycle").addEventListener("click", closeFinanceCycle);
    $("financeShipmentsBody").addEventListener("click", event => {
        const button = event.target.closest("[data-save-shipment-finance]");
        if (button) saveShipmentFinance(button.dataset.saveShipmentFinance);
    });
    if (sessionStorage.getItem("asfaar_nawa_finance_token")) {
        $("financeCycleStatus").textContent = "مفتاح الحماية محفوظ لهذه الجلسة؛ جارٍ تحميل الدورة.";
        loadFinanceCycle();
    }
}