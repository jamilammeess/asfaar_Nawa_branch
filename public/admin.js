"use strict";

const API_BASE_URL = "https://asfaar-nawa-api.jamillameess.workers.dev";

const $ = id => document.getElementById(id);

const GULF_COUNTRIES = ["الإمارات", "الكويت", "السعودية", "قطر"];

const GULF_CATEGORIES = {
    oil: { label: "الزيت", currency: "USD", unit: "تنكة" },
    food: { label: "الغذائيات", currency: "USD", unit: "كغ" },
    clothes: { label: "الألبسة", currency: "USD", unit: "كغ" },
    soap: { label: "الصابون", currency: "AED", unit: "قطعة" },
    honey: { label: "العسل", currency: "USD", unit: "كغ" },
    ghee: { label: "السمن", currency: "USD", unit: "كغ" }
};

let pricingSettings = null;
let toastTimer = null;

function apiRequest(path, options = {}) {
    return fetch(`${API_BASE_URL}${path}`, {
        ...options,
        headers: {
            Accept: "application/json",
            ...(options.body ? { "Content-Type": "application/json" } : {}),
            ...(options.headers || {})
        },
        cache: "no-store"
    }).then(async response => {
        let result;

        try {
            result = await response.json();
        } catch {
            throw new Error(`استجابة غير صالحة من الخادم (HTTP ${response.status}).`);
        }

        if (!response.ok || result?.success === false) {
            throw new Error(
                result?.error?.message ||
                result?.message ||
                `فشل الطلب (HTTP ${response.status}).`
            );
        }

        return result?.data ?? result;
    }).catch(error => {
        if (error instanceof TypeError) {
            throw new Error("تعذر الاتصال بخادم فرع نوى. تحقق من الإنترنت.");
        }
        throw error;
    });
}

function showToast(message, isError = false) {
    const el = $("toast");

    el.textContent = message;
    el.classList.toggle("error", isError);
    el.classList.add("show");

    clearTimeout(toastTimer);

    toastTimer = setTimeout(() => {
        el.classList.remove("show");
    }, 4000);
}

function setStatus(id, message, error = false) {
    const el = $(id);

    el.textContent = message;
    el.classList.toggle("error-text", error);
}

function escapeText(value) {
    return String(value ?? "");
}

function createInput(value, options = {}) {
    const input = document.createElement("input");

    input.type = "number";
    input.min = options.min ?? "0";
    input.step = options.step ?? "0.01";
    input.value = value === null || value === undefined ? "" : value;
    input.className = "table-input";

    if (options.placeholder) {
        input.placeholder = options.placeholder;
    }

    return input;
}

function createButton(text, className, onClick) {
    const button = document.createElement("button");

    button.type = "button";
    button.textContent = text;
    button.className = className;
    button.addEventListener("click", onClick);

    return button;
}

function setupTabs() {
    document.querySelectorAll(".tab-button").forEach(button => {
        button.addEventListener("click", () => {
            document.querySelectorAll(".tab-button").forEach(item => {
                item.classList.toggle("active", item === button);
            });

            document.querySelectorAll(".tab-panel").forEach(panel => {
                panel.classList.toggle(
                    "active",
                    panel.id === `tab-${button.dataset.tab}`
                );
            });
        });
    });
}

/* =====================================================
   GENERAL SETTINGS
===================================================== */

function renderGeneralSettings() {
    const settings = pricingSettings;

    $("europeBaseRate").value = settings.europeBaseRate ?? 7.6;
    $("foodFee").value = settings.foodFee ?? 35000;

    $("eurUsd").value =
        settings.eurUsd === null || settings.eurUsd === undefined
            ? ""
            : settings.eurUsd;

    $("usdSyp").value =
        settings.usdSyp === null || settings.usdSyp === undefined
            ? ""
            : settings.usdSyp;

    $("oilWeight").value = settings.gulfPricing?.oilWeight ?? 17;
}

/* =====================================================
   EUROPE PRICING
===================================================== */

function renderEurope() {
    const container = $("europeCountries");
    container.replaceChildren();

    const countries = pricingSettings.europeTiers || {};
    const names = Object.keys(countries).sort((a, b) => a.localeCompare(b, "ar"));

    if (!names.length) {
        const empty = document.createElement("p");
        empty.className = "empty-state";
        empty.textContent = "لا توجد دول أوروبية مضافة حالياً.";
        container.appendChild(empty);
    }

    names.forEach(country => {
        const section = document.createElement("div");
        section.className = "europe-country-card";
        section.dataset.country = country;

        const header = document.createElement("div");
        header.className = "country-card-header";

        const heading = document.createElement("h4");
        heading.textContent = country;

        const removeCountry = createButton(
            "حذف الدولة",
            "btn btn-danger btn-small",
            () => {
                if (!confirm(`هل تريد حذف دولة ${country} وجميع شرائحها؟`)) return;

                delete pricingSettings.europeTiers[country];
                renderEurope();
            }
        );

        header.append(heading, removeCountry);

        const tableWrap = document.createElement("div");
        tableWrap.className = "table-wrap";

        const table = document.createElement("table");
        table.className = "pricing-table";

        const thead = document.createElement("thead");
        thead.innerHTML = `
            <tr>
                <th>الحد الأدنى للوزن</th>
                <th>الحد الأعلى للوزن</th>
                <th>السعر الإضافي</th>
                <th>الإجراء</th>
            </tr>
        `;

        const tbody = document.createElement("tbody");

        const tiers = countries[country] || [];

        tiers.forEach((tier, index) => {
            const tr = document.createElement("tr");

            const minCell = document.createElement("td");
            const minInput = createInput(tier.min, { min: "0.01" });
            minCell.appendChild(minInput);

            const maxCell = document.createElement("td");
            const maxInput = createInput(tier.max, {
                min: "0.01",
                placeholder: "بلا حد أعلى"
            });
            maxCell.appendChild(maxInput);

            const extraCell = document.createElement("td");
            const extraInput = createInput(tier.extra, { min: "0" });
            extraCell.appendChild(extraInput);

            const actionCell = document.createElement("td");

            const removeTier = createButton(
                "حذف",
                "btn btn-danger btn-small",
                () => {
                    pricingSettings.europeTiers[country].splice(index, 1);
                    renderEurope();
                }
            );

            actionCell.appendChild(removeTier);

            tr.append(minCell, maxCell, extraCell, actionCell);
            tbody.appendChild(tr);

            minInput.addEventListener("input", () => {
                tier.min = minInput.value;
            });

            maxInput.addEventListener("input", () => {
                tier.max = maxInput.value === "" ? null : maxInput.value;
            });

            extraInput.addEventListener("input", () => {
                tier.extra = extraInput.value;
            });
        });

        const addTierRow = document.createElement("div");
        addTierRow.className = "table-actions";

        const addTier = createButton(
            "إضافة شريحة وزن",
            "btn btn-secondary btn-small",
            () => {
                pricingSettings.europeTiers[country].push({
                    id: "",
                    min: 1,
                    max: null,
                    extra: 0
                });

                renderEurope();
            }
        );

        addTierRow.appendChild(addTier);

        table.append(thead, tbody);
        tableWrap.appendChild(table);

        section.append(header, tableWrap, addTierRow);
        container.appendChild(section);
    });
}

function addEuropeCountry() {
    const input = $("newEuropeCountry");
    const country = input.value.trim();

    if (!country) {
        showToast("أدخل اسم الدولة أولاً.", true);
        return;
    }

    if (Object.prototype.hasOwnProperty.call(pricingSettings.europeTiers, country)) {
        showToast("هذه الدولة موجودة بالفعل.", true);
        return;
    }

    pricingSettings.europeTiers[country] = [];

    input.value = "";
    renderEurope();

    showToast("تمت إضافة الدولة. أضف شرائح الوزن الخاصة بها.");
}

/* =====================================================
   GULF PRICING
===================================================== */

function renderGulf() {
    const tbody = $("gulfTableBody");
    tbody.replaceChildren();

    const gulf = pricingSettings.gulfPricing;

    Object.entries(GULF_CATEGORIES).forEach(([category, info]) => {
        const tr = document.createElement("tr");

        const nameCell = document.createElement("td");
        nameCell.textContent = info.label;
        nameCell.className = "category-name";

        tr.appendChild(nameCell);

        GULF_COUNTRIES.forEach(country => {
            const td = document.createElement("td");

            const input = createInput(gulf[category]?.[country], {
                min: "0.0001",
                placeholder: "غير متاح"
            });

            input.addEventListener("input", () => {
                if (!gulf[category]) gulf[category] = {};

                gulf[category][country] =
                    input.value.trim() === "" ? null : input.value;
            });

            td.appendChild(input);
            tr.appendChild(td);
        });

        const unitCell = document.createElement("td");
        unitCell.textContent = `${info.currency} / ${info.unit}`;
        unitCell.className = "unit-cell";

        tr.appendChild(unitCell);
        tbody.appendChild(tr);
    });
}

/* =====================================================
   SYRIA PRICING
===================================================== */

function renderSyria() {
    const tbody = $("syriaTableBody");
    tbody.replaceChildren();

    const rates = pricingSettings.syriaRates || {};
    const countries = Object.keys(rates).sort((a, b) => a.localeCompare(b, "ar"));

    if (!countries.length) {
        const tr = document.createElement("tr");
        const td = document.createElement("td");

        td.colSpan = 4;
        td.textContent = "لا توجد أسعار سوريا مضافة حالياً.";
        td.className = "empty-state";

        tr.appendChild(td);
        tbody.appendChild(tr);
        return;
    }

    countries.forEach(country => {
        const rate = rates[country];
        const tr = document.createElement("tr");

        const nameCell = document.createElement("td");
        nameCell.textContent = country;

        const europeCell = document.createElement("td");
        const europeInput = createInput(rate.europe, { min: "0" });
        europeCell.appendChild(europeInput);

        const syriaCell = document.createElement("td");
        const syriaInput = createInput(rate.syria, { min: "0.0001" });
        syriaCell.appendChild(syriaInput);

        const actionCell = document.createElement("td");

        const remove = createButton(
            "حذف",
            "btn btn-danger btn-small",
            () => {
                if (!confirm(`هل تريد حذف أسعار ${country}؟`)) return;

                delete pricingSettings.syriaRates[country];
                renderSyria();
            }
        );

        actionCell.appendChild(remove);

        europeInput.addEventListener("input", () => {
            rate.europe = europeInput.value;
        });

        syriaInput.addEventListener("input", () => {
            rate.syria = syriaInput.value;
        });

        tr.append(nameCell, europeCell, syriaCell, actionCell);
        tbody.appendChild(tr);
    });
}

function addSyriaCountry() {
    const input = $("newSyriaCountry");
    const country = input.value.trim();

    if (!country) {
        showToast("أدخل اسم الدولة أولاً.", true);
        return;
    }

    if (Object.prototype.hasOwnProperty.call(pricingSettings.syriaRates, country)) {
        showToast("هذه الدولة موجودة بالفعل.", true);
        return;
    }

    pricingSettings.syriaRates[country] = {
        europe: "",
        syria: ""
    };

    input.value = "";
    renderSyria();
}

/* =====================================================
   LOAD PRICING
===================================================== */

function renderPricing() {
    renderGeneralSettings();
    renderEurope();
    renderGulf();
    renderSyria();
}

async function loadPricing() {
    $("reloadPricing").disabled = true;
    setStatus("pricingStatus", "جارٍ تحميل الأسعار...");

    try {
        const data = await apiRequest("/api/pricing");

        if (!data?.settings || typeof data.settings !== "object") {
            throw new Error("لم يُرجع الخادم إعدادات التسعير.");
        }

        pricingSettings = JSON.parse(JSON.stringify(data.settings));

        if (!pricingSettings.europeTiers) pricingSettings.europeTiers = {};
        if (!pricingSettings.syriaRates) pricingSettings.syriaRates = {};
        if (!pricingSettings.gulfPricing) pricingSettings.gulfPricing = {};

        GULF_CATEGORIES && Object.keys(GULF_CATEGORIES).forEach(category => {
            if (!pricingSettings.gulfPricing[category]) {
                pricingSettings.gulfPricing[category] = {};
            }

            GULF_COUNTRIES.forEach(country => {
                if (pricingSettings.gulfPricing[category][country] === undefined) {
                    pricingSettings.gulfPricing[category][country] = null;
                }
            });
        });

        renderPricing();

        setStatus("pricingStatus", "تم تحميل الأسعار المركزية بنجاح.");
    } catch (error) {
        setStatus("pricingStatus", error.message, true);
        showToast(error.message, true);
    } finally {
        $("reloadPricing").disabled = false;
    }
}

/* =====================================================
   VALIDATE AND SAVE PRICING
===================================================== */

function readNumber(id, label, options = {}) {
    const raw = $(id).value.trim();

    if (raw === "" && options.allowNull) return null;

    const value = Number(raw);

    if (!Number.isFinite(value) || value < (options.min ?? 0)) {
        throw new Error(`قيمة ${label} غير صالحة.`);
    }

    return value;
}

function preparePricingSettings() {
    const settings = JSON.parse(JSON.stringify(pricingSettings));

    settings.europeBaseRate = readNumber(
        "europeBaseRate",
        "سعر أوروبا الأساسي"
    );

    settings.foodFee = readNumber(
        "foodFee",
        "رسوم تغليف الغذائيات"
    );

    settings.eurUsd = readNumber(
        "eurUsd",
        "سعر صرف اليورو والدولار",
        { min: 0.0000001, allowNull: true }
    );

    settings.usdSyp = readNumber(
        "usdSyp",
        "سعر صرف الدولار والليرة",
        { min: 0.0000001, allowNull: true }
    );

    settings.gulfPricing.oilWeight = readNumber(
        "oilWeight",
        "وزن تنكة الزيت",
        { min: 0.0000001 }
    );

    for (const [country, tiers] of Object.entries(settings.europeTiers)) {
        if (!Array.isArray(tiers)) {
            throw new Error(`شرائح ${country} غير صالحة.`);
        }

        tiers.forEach((tier, index) => {
            const min = Number(tier.min);
            const max = tier.max === null || tier.max === "" ? null : Number(tier.max);
            const extra = Number(tier.extra);

            if (!Number.isFinite(min) || min <= 0) {
                throw new Error(`الحد الأدنى للشريحة ${index + 1} في ${country} غير صالح.`);
            }

            if (max !== null && (!Number.isFinite(max) || max < min)) {
                throw new Error(`الحد الأعلى للشريحة ${index + 1} في ${country} غير صالح.`);
            }

            if (!Number.isFinite(extra) || extra < 0) {
                throw new Error(`السعر الإضافي للشريحة ${index + 1} في ${country} غير صالح.`);
            }

            tier.min = min;
            tier.max = max;
            tier.extra = extra;
        });
    }

    for (const [country, rate] of Object.entries(settings.syriaRates)) {
        const europe = Number(rate.europe);
        const syria = Number(rate.syria);

        if (!Number.isFinite(europe) || europe < 0) {
            throw new Error(`سعر أوروبا في ${country} غير صالح.`);
        }

        if (!Number.isFinite(syria) || syria <= 0) {
            throw new Error(`سعر سوريا في ${country} غير صالح.`);
        }

        rate.europe = europe;
        rate.syria = syria;
    }

    for (const [category, info] of Object.entries(GULF_CATEGORIES)) {
        for (const country of GULF_COUNTRIES) {
            const raw = settings.gulfPricing[category]?.[country];

            if (raw === null || raw === undefined || raw === "") {
                settings.gulfPricing[category][country] = null;
                continue;
            }

            const value = Number(raw);

            if (!Number.isFinite(value) || value <= 0) {
                throw new Error(`سعر ${info.label} في ${country} غير صالح.`);
            }

            settings.gulfPricing[category][country] = value;
        }
    }

    return settings;
}

async function savePricing() {
    if (!pricingSettings) {
        showToast("حمّل الأسعار أولاً قبل الحفظ.", true);
        return;
    }

    let settings;

    try {
        settings = preparePricingSettings();
    } catch (error) {
        setStatus("pricingStatus", error.message, true);
        showToast(error.message, true);
        return;
    }

    $("savePricing").disabled = true;
    setStatus("pricingStatus", "جارٍ حفظ جميع الأسعار...");

    try {
        const data = await apiRequest("/api/pricing", {
            method: "PUT",
            body: JSON.stringify({ settings })
        });

        if (!data?.settings) {
            throw new Error("لم يؤكد الخادم حفظ إعدادات التسعير.");
        }

        pricingSettings = JSON.parse(JSON.stringify(data.settings));

        renderPricing();

        setStatus("pricingStatus", "تم حفظ جميع الأسعار مركزياً بنجاح.");
        showToast("تم حفظ إعدادات التسعير في قاعدة بيانات نوى.");
    } catch (error) {
        setStatus("pricingStatus", error.message, true);
        showToast(error.message, true);
    } finally {
        $("savePricing").disabled = false;
    }
}

/* =====================================================
   PROFIT SHARES
===================================================== */

function updateSharesTotal() {
    const ids = ["branchPercent", "developerPercent", "ownerPercent"];
    const raw = ids.map(id => $(id).value.trim());

    const valid = raw.every(value => value !== "" && Number.isFinite(Number(value)));

    const total = valid
        ? raw.reduce((sum, value) => sum + Number(value), 0)
        : 0;

    $("sharesTotal").textContent = `${total.toFixed(2)}%`;

    $("sharesTotal").classList.toggle(
        "invalid",
        valid && Math.round(total * 100) !== 10000
    );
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

            $("sharesNotice").textContent =
                "النسب مضبوطة ومحفوظة في قاعدة بيانات فرع نوى.";
        } else {
            $("branchPercent").value = "";
            $("developerPercent").value = "";
            $("ownerPercent").value = "";

            $("sharesNotice").textContent =
                "النسب غير مضبوطة بعد. أدخل النسب الثلاث واحفظها بعد التأكد أن مجموعها 100%.";
        }

        updateSharesTotal();
        setStatus("sharesStatus", "تم تحديث حالة النسب.");
    } catch (error) {
        setStatus("sharesStatus", error.message, true);
        $("sharesNotice").textContent = "تعذر قراءة حالة النسب من الخادم.";
        showToast(error.message, true);
    } finally {
        $("reloadShares").disabled = false;
    }
}

async function saveShares() {
    const ids = ["branchPercent", "developerPercent", "ownerPercent"];
    const raw = ids.map(id => $(id).value.trim());

    if (raw.some(value => value === "")) {
        setStatus("sharesStatus", "أدخل النسب الثلاث قبل الحفظ.", true);
        return;
    }

    const values = raw.map(Number);

    if (values.some(value =>
        !Number.isFinite(value) ||
        value < 0 ||
        value > 100 ||
        Math.round(value * 100) !== value * 100
    )) {
        setStatus(
            "sharesStatus",
            "كل نسبة يجب أن تكون بين 0 و100 وبحد أقصى منزلتين عشريتين.",
            true
        );
        return;
    }

    const total = values.reduce((sum, value) => sum + value, 0);

    if (Math.round(total * 100) !== 10000) {
        setStatus(
            "sharesStatus",
            `مجموع النسب يجب أن يساوي 100%. المجموع الحالي ${total.toFixed(2)}%.`,
            true
        );
        return;
    }

    $("saveShares").disabled = true;

    try {
        const result = await apiRequest("/api/profit-shares", {
            method: "PUT",
            body: JSON.stringify({
                shares: {
                    branchPercent: values[0],
                    developerPercent: values[1],
                    ownerPercent: values[2]
                }
            })
        });

        if (!result.configured) {
            throw new Error("لم يؤكد الخادم حفظ النسب.");
        }

        setStatus("sharesStatus", "تم حفظ نسب التوزيع بنجاح.");

        $("sharesNotice").textContent =
            "النسب مضبوطة ومحفوظة في قاعدة بيانات فرع نوى.";

        showToast("تم حفظ نسب توزيع الأرباح.");

        await loadShares();
    } catch (error) {
        setStatus("sharesStatus", error.message, true);
        showToast(error.message, true);
    } finally {
        $("saveShares").disabled = false;
    }
}

/* =====================================================
   INITIALIZATION
===================================================== */

document.addEventListener("DOMContentLoaded", () => {
    setupTabs();

    $("reloadPricing").addEventListener("click", loadPricing);
    $("savePricing").addEventListener("click", savePricing);

    $("addEuropeCountry").addEventListener("click", addEuropeCountry);
    $("addSyriaCountry").addEventListener("click", addSyriaCountry);

    $("reloadShares").addEventListener("click", loadShares);
    $("saveShares").addEventListener("click", saveShares);

    ["branchPercent", "developerPercent", "ownerPercent"].forEach(id => {
        $(id).addEventListener("input", updateSharesTotal);
    });

    loadPricing();
    loadShares();
});