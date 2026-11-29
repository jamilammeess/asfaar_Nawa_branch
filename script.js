"use strict";

/* =========================================================
   ASFAAR SHIPPING MANAGEMENT
   Frontend MVP - Local browser storage
========================================================= */

const STORAGE_KEY = "asfaar_shipments_v1";
const SETTINGS_KEY = "asfaar_settings_v1";
const EURO_BASE_RATE = 7.60;
const SYRIA_MIN_WEIGHT = 10;
const AED_PER_USD = 3.6725;

/* =========================================================
   RECEIVER PORTAL CONFIGURATION
   ضع رابط صفحة المستلم المنشورة في المتغير الأول.
   يمكنك تعديل نص رسالة واتساب من القالب أدناه.
   المتغيرات المدعومة: {shipmentNumber} {senderName} {senderPhone}
   {receiverName} {receiverPhone} {country} {receiverLink}
========================================================= */
const RECEIVER_PORTAL_URL = ""; // مثال: https://receiver.your-domain.com
const RECEIVER_WHATSAPP_MESSAGE_TEMPLATE = `مرحباً،
تم تسجيل شحنتكم لدى شركة أسفار.

رقم الشحنة: {shipmentNumber}
اسم المرسل: {senderName}
رقم المرسل: {senderPhone}
الدولة: {country}
الرجاء فتح الرابط التالي لاكمال معلومات الارسال وادخال البيانات الخاصة بالمستلم 
{receiverLink}

شكراً لاختياركم أسفار.`;

const COUNTRIES = [
    "النرويج", "سويسرا", "قبرص", "مالطا", "بريطانيا", "أستراليا",
    "ألمانيا", "بلجيكا", "فرنسا", "السويد", "هولندا", "إيطاليا",
    "إسبانيا", "الدنمارك", "النمسا", "لوكسمبورغ", "ايرلندا",
    "فنلندا", "اليونان", "ايسلندا", "البرتغال", "بلغاريا",
    "بولندا", "صربيا", "هنغاريا", "استراليا", "نيوزلندا",
    "رومانيا", "كندا", "امريكا", "أخرى"
];

const GULF_COUNTRIES = ["الإمارات", "الكويت", "السعودية", "قطر"];

const DEFAULT_GULF_PRICING = {
    oilWeight: 17,
    oil: {
        "الإمارات": 25,
        "الكويت": 25,
        "السعودية": 25,
        "قطر": 35
    },
    food: {
        "الإمارات": 2,
        "الكويت": 2,
        "السعودية": 3,
        "قطر": 6
    },
    clothes: {
        "الإمارات": 3.5,
        "الكويت": 3.5,
        "السعودية": 3.5,
        "قطر": null
    },
    soap: {
        "الإمارات": 12,
        "الكويت": null,
        "السعودية": null,
        "قطر": null
    },
    honey: {
        "الإمارات": 2.75,
        "الكويت": 2.75,
        "السعودية": 3,
        "قطر": 6
    },
    ghee: {
        "الإمارات": 2.75,
        "الكويت": 2.75,
        "السعودية": 3,
        "قطر": 6
    }
};

const DEFAULT_SETTINGS = {
    syriaRates: {},
    europeTiers: {
        "النرويج": [
            { min: 1, max: 5, extra: 38 },
            { min: 5.01, max: 10, extra: 48 },
            { min: 10.01, max: null, extra: 69 }
        ],
        "سويسرا": [
            { min: 1, max: 5, extra: 38 },
            { min: 5.01, max: 10, extra: 48 },
            { min: 10.01, max: null, extra: 69 }
        ],
        "قبرص": [
            { min: 1, max: 5, extra: 33 },
            { min: 5.01, max: 10, extra: 44 },
            { min: 10.01, max: null, extra: 73 }
        ],
        "مالطا": [
            { min: 1, max: 5, extra: 33 },
            { min: 5.01, max: 10, extra: 44 },
            { min: 10.01, max: null, extra: 73 }
        ],
        "بريطانيا": [
            { min: 1, max: 5, extra: 31 },
            { min: 5.01, max: 10, extra: 39 },
            { min: 10.01, max: null, extra: 48 }
        ],
        "أستراليا": [
            { min: 1, max: 5, extra: 72 },
            { min: 5.01, max: 10, extra: 128 },
            { min: 10.01, max: null, extra: 240 }
        ]
    },
    europeBaseRate: EURO_BASE_RATE,
    foodFee: 35000,
    eurUsd: null,
    eurSyp: null,
    gulfPricing: clone(DEFAULT_GULF_PRICING)
};

const INVOICE_SETTINGS = {
    companyName: " أسفار للشحن الدولي",
    logo: "images/logo.jpg",

    socialAccounts: [
        {
            name: "Facebook",
            supTitle: "اسفار للشحن الدولي",
            url: "https://www.facebook.com/asfar.daraa",
            qr: ""
        },
        {
            name: "Instagram",
            supTitle: "asfar_\ninternational.\nshipping1",
            url: "https://www.instagram.com/asfar_international.shipping1/",
            qr: ""
        },
        {
            name: "WhatsApp",
            supTitle: "+963994210111",
            url: "https://wa.me/qr/OEPKSZBLQ2PWO1",
            qr: ""
        }
    ],

    footerMessage: "شكراً لاختياركم أسفار للشحن"
};

let shipments = [];
let settings = {};
let activeShipmentId = null;
let editingShipmentId = null;
let editingGulfShipmentId = null;
let toastTimer = null;

const $ = id => document.getElementById(id);

function safeNumber(value) {
    const number = Number(value);
    return Number.isFinite(number) ? number : 0;
}

function money(value, currency = "€") {
    return `${safeNumber(value).toFixed(2)} ${currency}`;
}

function escapeHTML(value) {
    return String(value ?? "").replace(/[&<>"']/g, char => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#039;"
    }[char]));
}

function clone(value) {
    return JSON.parse(JSON.stringify(value));
}

function loadData() {
    try {
        shipments = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");

        const storedSettings = JSON.parse(localStorage.getItem(SETTINGS_KEY) || "{}");

        settings = {
            ...clone(DEFAULT_SETTINGS),
            ...storedSettings
        };

        settings.syriaRates ||= {};
        settings.europeTiers ||= {};

        settings.gulfPricing = {
            ...clone(DEFAULT_GULF_PRICING),
            ...(storedSettings.gulfPricing || {})
        };

        settings.gulfPricing.oil = {
            ...DEFAULT_GULF_PRICING.oil,
            ...(storedSettings.gulfPricing?.oil || {})
        };

        settings.gulfPricing.food = {
            ...DEFAULT_GULF_PRICING.food,
            ...(storedSettings.gulfPricing?.food || {})
        };

        settings.gulfPricing.clothes = {
            ...DEFAULT_GULF_PRICING.clothes,
            ...(storedSettings.gulfPricing?.clothes || {})
        };

        settings.gulfPricing.soap = {
            ...DEFAULT_GULF_PRICING.soap,
            ...(storedSettings.gulfPricing?.soap || {})
        };

        settings.gulfPricing.honey = {
            ...DEFAULT_GULF_PRICING.honey,
            ...(storedSettings.gulfPricing?.honey || {})
        };

        settings.gulfPricing.ghee = {
            ...DEFAULT_GULF_PRICING.ghee,
            ...(storedSettings.gulfPricing?.ghee || {})
        };

        // تطبيق أسعار العسل والسمن المتفق عليها عند عدم وجود سعر محفوظ سابقاً.
        for (const country of GULF_COUNTRIES) {
            if (settings.gulfPricing.honey[country] === null || settings.gulfPricing.honey[country] === undefined) {
                settings.gulfPricing.honey[country] = DEFAULT_GULF_PRICING.honey[country];
            }

            if (settings.gulfPricing.ghee[country] === null || settings.gulfPricing.ghee[country] === undefined) {
                settings.gulfPricing.ghee[country] = DEFAULT_GULF_PRICING.ghee[country];
            }
        }

        shipments = shipments.map(s => ({
            ...s,
            totalWeight: safeNumber(s.totalWeight),
            totalEuro: safeNumber(s.totalEuro),
            actualPaid: safeNumber(s.actualPaid),
            paymentDifference: safeNumber(s.paymentDifference),
            items: Array.isArray(s.items) ? s.items : [],
            sender: s.sender || { name: "", phone: "" },
            receiver: s.receiver || { name: "", phone: "" },
            receiverToken: s.receiverToken || null,
            receiverSubmittedAt: s.receiverSubmittedAt || null
        }));

    } catch (error) {
        console.error("Storage read error:", error);
        shipments = [];
        settings = clone(DEFAULT_SETTINGS);
        showToast("تعذر قراءة البيانات المحلية.");
    }
}

function saveShipments() {
    try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(shipments));
    } catch (error) {
        console.error(error);
        showToast("تعذر حفظ الشحنات في المتصفح.");
    }
}

function saveSettings() {
    try {
        localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    } catch (error) {
        console.error(error);
        showToast("تعذر حفظ الإعدادات.");
    }
}

function showToast(message) {
    const toast = $("toast");
    if (!toast) return;

    toast.textContent = message;
    toast.classList.add("show");

    clearTimeout(toastTimer);

    toastTimer = setTimeout(() => {
        toast.classList.remove("show");
    }, 3200);
}

/* =========================================================
   CURRENCY CONVERSION
========================================================= */

function getExchangeRates() {
    return {
        eurUsd: safeNumber(settings.eurUsd),
        eurSyp: safeNumber(settings.eurSyp)
    };
}

function convertEuro(euro) {
    const rates = getExchangeRates();

    return {
        euro: safeNumber(euro),
        usd: rates.eurUsd > 0 ? euro * rates.eurUsd : null,
        syp: rates.eurSyp > 0 ? euro * rates.eurSyp : null
    };
}

function convertUsdToEuro(usd) {
    const rates = getExchangeRates();

    if (rates.eurUsd <= 0) return null;

    return usd / rates.eurUsd;
}

function currencySummary(euro) {
    const converted = convertEuro(euro);

    return `
        <div class="currency-summary">
            <div class="currency-item">
                <small>اليورو</small>
                <strong>${money(converted.euro, "€")}</strong>
            </div>
            <div class="currency-item ${converted.usd === null ? "unavailable" : ""}">
                <small>الدولار</small>
                <strong>${converted.usd === null ? "أدخل سعر الصرف" : money(converted.usd, "$")}</strong>
            </div>
            <div class="currency-item ${converted.syp === null ? "unavailable" : ""}">
                <small>الليرة السورية</small>
                <strong>${converted.syp === null ? "أدخل سعر الصرف" : `${Math.round(converted.syp).toLocaleString("en-US")} ل.س`}</strong>
            </div>
        </div>
    `;
}

function gulfCurrencySummary(usd) {
    const euro = convertUsdToEuro(usd);

    if (euro === null) {
        return `
            <div class="currency-summary">
                <div class="currency-item">
                    <small>الدولار</small>
                    <strong>${money(usd, "$")}</strong>
                </div>
                <div class="currency-item unavailable">
                    <small>اليورو</small>
                    <strong>أدخل سعر صرف اليورو مقابل الدولار</strong>
                </div>
                <div class="currency-item unavailable">
                    <small>الليرة السورية</small>
                    <strong>أدخل أسعار الصرف</strong>
                </div>
            </div>
        `;
    }

    return currencySummary(euro);
}

/* =========================================================
   INTRO AND STARTUP
========================================================= */

function startApplication() {
    loadData();
    setToday();
    setupNavigation();
    setupForm();
    setupGulfForm();
    setupPricing();
    setupActions();
    renderAll();

    const intro = $("introScreen");
    const app = $("appShell");

    const reveal = () => {
        intro?.classList.add("hide");
        app?.classList.add("ready");
    };

    window.addEventListener("load", () => setTimeout(reveal, 900), { once: true });
    setTimeout(reveal, 2500);
}

function setToday() {
    const element = $("todayDate");

    if (element) {
        element.textContent = new Intl.DateTimeFormat("ar", {
            weekday: "long",
            year: "numeric",
            month: "long",
            day: "numeric"
        }).format(new Date());
    }
}

/* =========================================================
   NAVIGATION
========================================================= */

const PAGE_INFO = {
    dashboard: ["لوحة التحكم", "نظرة عامة على عمليات الشحن"],
    "new-shipment": ["إنشاء شحنة لأوروبا", "تسجيل شحنات سوريا وأوروبا"],
    "new-gulf-shipment": ["إنشاء شحنة للخليج", "تسجيل شحنات دول الخليج"],
    shipments: ["سجل الشحنات", "البحث ومراجعة الشحنات المسجلة"],
    finance: ["التقارير المالية", "المبالغ المحسوبة والمحصلة والفروقات"],
    pricing: ["جداول التسعير", "إدارة تعرفة الدول وقواعد احتساب الشحن"]
};

function openPage(pageName) {
    document.querySelectorAll(".page-section").forEach(section => {
        section.classList.remove("active");
    });

    document.querySelectorAll(".nav-link").forEach(button => {
        button.classList.toggle("active", button.dataset.page === pageName);
    });

    const page = $(`page-${pageName}`);
    if (page) page.classList.add("active");

    const info = PAGE_INFO[pageName];

    if (info) {
        $("pageTitle").textContent = info[0];
        $("pageSubtitle").textContent = info[1];
    }

    $("sidebar").classList.remove("open");

    if (pageName === "shipments") renderShipmentsTable();
    if (pageName === "finance") renderFinance();
    if (pageName === "pricing") renderPricingTables();
}

function setupNavigation() {
    document.querySelectorAll(".nav-link").forEach(button => {
        button.addEventListener("click", () => {
            openPage(button.dataset.page);
        });
    });

    document.querySelectorAll("[data-go]").forEach(button => {
        button.addEventListener("click", () => {
            openPage(button.dataset.go);
        });
    });

    $("mobileMenu").addEventListener("click", () => {
        $("sidebar").classList.toggle("open");
    });
}

/* =========================================================
   EUROPE / SYRIA ITEMS
========================================================= */

function addItemRow(item = {}) {
    const row = document.createElement("div");
    row.className = "item-row";

    row.innerHTML = `
        <label>اسم الغرض
            <input class="item-name" type="text" required maxlength="120"
                placeholder="مثلاً: مواد غذائية"
                value="${escapeHTML(item.name || "")}">
        </label>

        <label>الوزن (كغ)
            <input class="item-weight" type="number" min="0.01" step="0.01"
                required placeholder="0.00"
                value="${item.weight ?? ""}">
        </label>

        <label>التصنيف
            <select class="item-category">
                <option value="other" ${item.category === "other" ? "selected" : ""}>أغراض أخرى</option>
                <option value="food" ${item.category === "food" ? "selected" : ""}>غذائيات</option>
            </select>
        </label>

        <button type="button" class="remove-item" aria-label="حذف الغرض">×</button>
    `;

    row.querySelector(".remove-item").addEventListener("click", () => {
        row.remove();

        if (!$("itemsContainer").children.length) {
            addItemRow();
        }

        calculatePreview();
    });

    row.querySelectorAll("input, select").forEach(input => {
        input.addEventListener("input", calculatePreview);
        input.addEventListener("change", calculatePreview);
    });

    $("itemsContainer").appendChild(row);
    calculatePreview();
}

function readItems() {
    return [...document.querySelectorAll("#itemsContainer .item-row")]
        .map(row => ({
            name: row.querySelector(".item-name").value.trim(),
            weight: safeNumber(row.querySelector(".item-weight").value),
            category: row.querySelector(".item-category").value
        }))
        .filter(item => item.name && item.weight > 0);
}

function getWeight(items) {
    return items.reduce((sum, item) => sum + safeNumber(item.weight), 0);
}

function getFoodWeight(items) {
    return items
        .filter(item => item.category === "food")
        .reduce((sum, item) => sum + safeNumber(item.weight), 0);
}

/* =========================================================
   EUROPE / SYRIA PRICING ENGINE
========================================================= */

function getSyriaRate(country, paymentLocation) {
    const rate = settings.syriaRates[country];

    if (!rate) return null;

    return paymentLocation === "europe"
        ? Number(rate.europe)
        : Number(rate.syria);
}

function findEuropeExtra(country, weight) {
    const tiers = settings.europeTiers[country] || [];

    const matching = tiers.find(tier =>
        weight >= safeNumber(tier.min) &&
        (tier.max === null || tier.max === "" || weight <= safeNumber(tier.max))
    );

    return matching ? safeNumber(matching.extra) : null;
}

function calculateShipment(shipmentType, country, paymentLocation, items) {
    const weight = getWeight(items);
    const foodWeight = getFoodWeight(items);

    let shippingEuro = 0;
    let packagingSyp = 0;
    let pricingError = "";

    if (shipmentType === "syria") {
        if (weight < SYRIA_MIN_WEIGHT) {
            pricingError = `الحد الأدنى لوزن الشحن من وإلى سوريا هو ${SYRIA_MIN_WEIGHT} كغ.`;
        } else {
            const rate = getSyriaRate(country, paymentLocation);

            if (rate === null || !Number.isFinite(rate) || rate < 0) {
                pricingError = "لم يتم إدخال سعر هذه الدولة في جدول الشحن من وإلى سوريا.";
            } else {
                shippingEuro = rate * weight;
            }
        }
    } else {
        const baseRate = safeNumber(settings.europeBaseRate);
        const extra = findEuropeExtra(country, weight);

        if (extra === null) {
            pricingError = "لا توجد شريحة وزن مسجلة لهذه الدولة في جدول الشحن الداخلي الأوروبي.";
        } else {
            shippingEuro = (baseRate * weight) + extra;
        }
    }

    if (foodWeight > 0) {
        packagingSyp = (foodWeight / 4) * safeNumber(settings.foodFee);
    }

    return {
        weight,
        foodWeight,
        shippingEuro,
        packagingSyp,
        totalEuro: shippingEuro,
        pricingError
    };
}

function calculatePreview() {
    if (!$("itemsContainer")) return null;

    const items = readItems();
    const weight = getWeight(items);
    const country = $("country").value;
    const type = $("shippingType").value;
    const location = $("paymentLocation").value;

    const result = calculateShipment(type, country, location, items);

    $("totalWeight").textContent = `${weight.toFixed(2)} كغ`;
    $("calculatedWeight").textContent = `${weight.toFixed(2)} كغ`;
    $("shippingCost").textContent = money(result.shippingEuro);
    $("foodPackagingCost").textContent =
        `${result.packagingSyp.toLocaleString("en-US", { maximumFractionDigits: 0 })} ل.س`;
    $("totalEuro").textContent = money(result.totalEuro);

    $("europeCurrencySummary").innerHTML = currencySummary(result.totalEuro);

    const info = $("shippingRuleInfo");

    if (type === "syria") {
        info.textContent =
            `الشحن من / إلى سوريا: الحد الأدنى ${SYRIA_MIN_WEIGHT} كغ، والحد الأعلى مفتوح. السعر حسب الدولة ومكان الدفع.`;
    } else {
        info.textContent =
            `الشحن الداخلي الأوروبي: ${safeNumber(settings.europeBaseRate).toFixed(2)} يورو لكل كيلو، إضافة إلى زيادة الدولة حسب شريحة الوزن.`;
    }

    if (result.pricingError) {
        info.textContent += ` ${result.pricingError}`;
        info.classList.add("error-info");
    } else {
        info.classList.remove("error-info");
    }

    updatePaymentDifference();

    return result;
}

function updatePaymentDifference() {
    const total = calculateShipment(
        $("shippingType").value,
        $("country").value,
        $("paymentLocation").value,
        readItems()
    ).totalEuro;

    const paid = safeNumber($("actualPaid").value);
    const difference = paid - total;

    $("paymentDifference").textContent =
        `${difference > 0 ? "+" : ""}${difference.toFixed(2)} €`;
}

/* =========================================================
   EUROPE / SYRIA FORM
========================================================= */

function setupForm() {
    populateMainCountries();
    addItemRow();

    $("addItemButton").addEventListener("click", () => addItemRow());

    ["shippingType", "country", "paymentLocation", "paymentMethod", "actualPaid"]
        .forEach(id => {
            $(id).addEventListener("change", calculatePreview);
            $(id).addEventListener("input", calculatePreview);
        });

    $("shippingType").addEventListener("change", () => {
        const isSyria = $("shippingType").value === "syria";

        $("paymentLocationField").style.display = isSyria ? "flex" : "none";

        calculatePreview();
    });

    $("shipmentForm").addEventListener("reset", () => {
        setTimeout(() => {
            $("itemsContainer").innerHTML = "";
            addItemRow();

            $("paymentLocationField").style.display =
                $("shippingType").value === "syria" ? "flex" : "none";

            calculatePreview();
        }, 0);
    });

    $("shipmentForm").addEventListener("submit", saveNewShipment);

    $("cancelEditButton").addEventListener("click", cancelEuropeEdit);
}

function populateMainCountries() {
    $("country").innerHTML =
        `<option value="">اختر الدولة</option>` +
        COUNTRIES.map(country =>
            `<option value="${escapeHTML(country)}">${escapeHTML(country)}</option>`
        ).join("");
}

function makeShipmentNumber() {
    const date = new Date();

    const stamp = [
        date.getFullYear(),
        String(date.getMonth() + 1).padStart(2, "0"),
        String(date.getDate()).padStart(2, "0")
    ].join("");

    const sequence = String(Date.now()).slice(-5);

    return `ASF-${stamp}-${sequence}`;
}

function makeReceiverToken() {
    if (window.crypto?.randomUUID) return window.crypto.randomUUID();

    const bytes = new Uint8Array(24);
    window.crypto.getRandomValues(bytes);
    return Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
}

function getReceiverLink(shipment) {
    if (!RECEIVER_PORTAL_URL.trim()) return "";

    const separator = RECEIVER_PORTAL_URL.includes("?") ? "&" : "?";
    const token = shipment.receiverToken || "";

    return `${RECEIVER_PORTAL_URL}${separator}token=${encodeURIComponent(token)}&shipment=${encodeURIComponent(shipment.shipmentNumber)}`;
}

function buildReceiverWhatsAppMessage(shipment) {
    const receiverLink = getReceiverLink(shipment);

    const values = {
        shipmentNumber: shipment.shipmentNumber || "",
        senderName: shipment.sender?.name || "",
        senderPhone: shipment.sender?.phone || "",
        receiverName: shipment.receiver?.name || "غير محدد",
        receiverPhone: shipment.receiver?.phone || "غير محدد",
        country: shipment.country || "",
        receiverLink: receiverLink || "رابط المستلم غير مضبوط بعد. أضف رابط صفحة المستلم في RECEIVER_PORTAL_URL داخل ملف script.js."
    };

    return RECEIVER_WHATSAPP_MESSAGE_TEMPLATE.replace(/\{(shipmentNumber|senderName|senderPhone|receiverName|receiverPhone|country|receiverLink)\}/g,
        (_, key) => values[key] ?? "");
}

function saveNewShipment(event) {
    event.preventDefault();

    const items = readItems();

    if (!items.length) {
        showToast("أضف غرضاً واحداً على الأقل مع وزنه.");
        return;
    }

    const shipmentType = $("shippingType").value;
    const country = $("country").value;
    const paymentLocation = $("paymentLocation").value;

    const result = calculateShipment(shipmentType, country, paymentLocation, items);

    if (result.pricingError) {
        showToast(result.pricingError);
        return;
    }

    const senderName = $("senderName").value.trim();
    const senderPhone = $("senderPhone").value.trim();
    const receiverName = $("receiverName")?.value.trim() || "";
    const receiverPhone = $("receiverPhone")?.value.trim() || "";

    if (!senderName || !senderPhone || !country) {
        showToast("يرجى إكمال بيانات المرسل والدولة.");
        return;
    }

    const total = result.totalEuro;
    const paid = safeNumber($("actualPaid").value);

    if (paid < 0) {
        showToast("المبلغ المدفوع لا يمكن أن يكون سالباً.");
        return;
    }

    const paymentDifference = paid - total;

    if ($("paymentStatus").value === "paid" && paid < total) {
        showToast("المبلغ المدفوع أقل من السعر المحسوب. راجع حالة الدفع.");
        return;
    }

    const existing = editingShipmentId
        ? shipments.find(s => s.id === editingShipmentId)
        : null;

    const shipment = {
        ...(existing || {}),
        id: existing?.id || (
            crypto.randomUUID
                ? crypto.randomUUID()
                : `${Date.now()}-${Math.random()}`
        ),
        shipmentNumber: existing?.shipmentNumber || makeShipmentNumber(),
        invoiceNumber: $("invoiceNumber").value.trim(),
        createdAt: existing?.createdAt || new Date().toISOString(),
        updatedAt: existing ? new Date().toISOString() : null,
        shipmentType,
        shipmentCategory: "europe",
        country,
        paymentMethod: $("paymentMethod").value,
        paymentLocation: shipmentType === "syria" ? paymentLocation : "europe",
        sender: {
            name: senderName,
            phone: senderPhone
        },
        receiver: {
            name: receiverName,
            phone: receiverPhone
        },
        items,
        totalWeight: result.weight,
        foodWeight: result.foodWeight,
        shippingEuro: result.shippingEuro,
        packagingSyp: result.packagingSyp,
        totalEuro: total,
        totalUsd: convertEuro(total).usd,
        totalSyp: convertEuro(total).syp,
        actualPaid: paid,
        paymentDifference,
        paymentStatus: $("paymentStatus").value,
        notes: $("shipmentNotes").value.trim(),
        status: existing?.status || "pending_receiver",
        receiverToken: existing?.receiverToken || makeReceiverToken(),
        receiverSubmittedAt: existing?.receiverSubmittedAt || null
    };

    if (existing) {
        const index = shipments.findIndex(s => s.id === existing.id);
        shipments[index] = shipment;
    } else {
        shipments.unshift(shipment);
    }

    saveShipments();
    renderAll();

    const wasEditing = Boolean(existing);

    cancelEuropeEdit(false);
    $("shipmentForm").reset();

    openPage("shipments");

    showToast(
        wasEditing
            ? `تم تحديث الشحنة ${shipment.shipmentNumber}.`
            : `تم تسجيل الشحنة ${shipment.shipmentNumber} محلياً.`
    );
}

function startEuropeEdit(id) {
    const s = shipments.find(item => item.id === id);
    if (!s || s.shipmentCategory === "gulf") return;

    closeShipmentModal();

    editingShipmentId = id;

    $("shippingType").value = s.shipmentType || "syria";
    $("country").value = s.country || "";
    $("paymentMethod").value = s.paymentMethod || "office";
    $("paymentLocation").value = s.paymentLocation || "syria";
    $("invoiceNumber").value = s.invoiceNumber || "";
    $("shipmentNotes").value = s.notes || "";
    $("senderName").value = s.sender?.name || "";
    $("senderPhone").value = s.sender?.phone || "";
    $("receiverName").value = s.receiver?.name || "";
    $("receiverPhone").value = s.receiver?.phone || "";
    $("actualPaid").value = safeNumber(s.actualPaid);
    $("paymentStatus").value = s.paymentStatus || "unpaid";

    $("itemsContainer").innerHTML = "";

    (s.items || []).forEach(item => addItemRow(item));

    if (!s.items?.length) addItemRow();

    $("paymentLocationField").style.display =
        s.shipmentType === "syria" ? "flex" : "none";

    $("europeFormTitle").textContent = "تعديل بيانات الشحنة";
    $("saveShipmentButton").textContent = "حفظ التعديلات";
    $("cancelEditButton").classList.remove("hidden");

    openPage("new-shipment");
    calculatePreview();

    window.scrollTo({ top: 0, behavior: "smooth" });
}

function cancelEuropeEdit(showMessage = true) {
    editingShipmentId = null;

    $("europeFormTitle").textContent = "إنشاء شحنة جديدة";
    $("saveShipmentButton").textContent = "حفظ الشحنة";
    $("cancelEditButton").classList.add("hidden");

    if (showMessage) {
        $("shipmentForm").reset();
        showToast("تم إلغاء التعديل.");
    }
}

/* =========================================================
   GULF SHIPMENT ITEMS
========================================================= */

function updateGulfQuantityLabel(row) {
    const type = row.querySelector(".gulf-item-type").value;
    const caption = row.querySelector(".gulf-quantity-caption");
    const input = row.querySelector(".gulf-item-quantity");

    if (type === "oil") {
        caption.textContent = "عدد التنكات";
        input.step = "1";
        input.min = "1";
        input.placeholder = "عدد التنكات";
    } else if (type === "soap") {
        caption.textContent = "عدد قطع الصابون";
        input.step = "1";
        input.min = "1";
        input.placeholder = "عدد القطع";
    } else {
        caption.textContent = "الوزن (كغ)";
        input.step = "0.01";
        input.min = "0.01";
        input.placeholder = "الوزن بالكيلو";
    }
}

function readGulfItems() {
    return [...document.querySelectorAll("#gulfItemsContainer .gulf-item-row")]
        .map(row => ({
            type: row.querySelector(".gulf-item-type").value,
            quantity: safeNumber(row.querySelector(".gulf-item-quantity").value),
            note: row.querySelector(".gulf-item-note").value.trim()
        }))
        .filter(item => item.quantity > 0);
}

function getGulfItemName(type) {
    const names = {
        oil: "تنكة زيت",
        food: "غذائيات",
        clothes: "ملابس",
        soap: "صابون",
        honey: "عسل",
        ghee: "سمن"
    };

    return names[type] || type;
}

function getGulfUnit(type) {
    if (type === "oil") return "تنكة";
    if (type === "soap") return "قطعة";
    return "كغ";
}

function calculateGulfShipment(country, items) {
    const pricing = settings.gulfPricing;
    let totalUsd = 0;
    let totalWeight = 0;
    let error = "";

    if (!country) {
        return {
            totalUsd: 0,
            totalWeight: 0,
            error: "اختر دولة الوجهة."
        };
    }

    if (!items.length) {
        return {
            totalUsd: 0,
            totalWeight: 0,
            error: "أضف نوع بضاعة واحداً على الأقل."
        };
    }

    for (const item of items) {
        const type = item.type;
        const quantity = safeNumber(item.quantity);

        if (quantity <= 0) {
            error = "تحقق من كميات وأوزان البضائع.";
            break;
        }

        const rate = pricing[type]?.[country];

        if (
            rate === null ||
            rate === undefined ||
            !Number.isFinite(Number(rate)) ||
            Number(rate) <= 0
        ) {
            error = `لا يوجد سعر محدد لـ ${getGulfItemName(type)} في ${country}. راجع قسم تسعير شحن الخليج.`;
            break;
        }

        switch (type) {
            case "oil":
                totalUsd += Number(rate) * quantity;
                totalWeight += safeNumber(pricing.oilWeight) * quantity;
                break;

            case "food":
                totalUsd += Number(rate) * quantity;
                totalWeight += quantity;
                break;

            case "clothes":
                totalUsd += Number(rate) * quantity;
                totalWeight += quantity;
                break;

            case "soap":
                if (country === "الإمارات") {
                    // سعر الصابون في الإمارات بالدرهم.
                    totalUsd += (Number(rate) / AED_PER_USD) * quantity;
                } else {
                    // سعر الصابون في باقي الدول بالدولار.
                    totalUsd += Number(rate) * quantity;
                }
                break;

            case "honey":
                // العسل: سعر الكيلو بالدولار × الوزن.
                totalUsd += Number(rate) * quantity;
                totalWeight += quantity;
                break;

            case "ghee":
                // السمن: سعر الكيلو بالدولار × الوزن.
                totalUsd += Number(rate) * quantity;
                totalWeight += quantity;
                break;

            default:
                error = "نوع البضاعة غير معروف.";
                break;
        }

        if (error) break;
    }

    const totalEuro = convertUsdToEuro(totalUsd);

    if (!error && totalEuro === null) {
        error = "يجب إدخال سعر صرف اليورو مقابل الدولار من قسم جداول التسعير قبل تسجيل شحنة الخليج.";
    }

    return {
        totalUsd,
        totalEuro: totalEuro ?? 0,
        totalWeight,
        error
    };
}

function calculateGulfPreview() {
    if (!$("gulfItemsContainer")) return null;

    const country = $("gulfCountry").value;
    const items = readGulfItems();
    const result = calculateGulfShipment(country, items);

    $("gulfTotalUsd").textContent = money(result.totalUsd, "$");
    $("gulfTotalEuro").textContent = money(result.totalEuro);
    $("gulfTotalWeight").textContent = `${result.totalWeight.toFixed(2)} كغ`;
    $("gulfCalculatedWeight").textContent = `${result.totalWeight.toFixed(2)} كغ`;

    $("gulfCurrencySummary").innerHTML =
        result.totalEuro > 0
            ? currencySummary(result.totalEuro)
            : `
                <div class="currency-summary">
                    <div class="currency-item"><small>الدولار</small><strong>${money(result.totalUsd, "$")}</strong></div>
                    <div class="currency-item unavailable"><small>اليورو</small><strong>بانتظار سعر الصرف</strong></div>
                    <div class="currency-item unavailable"><small>الليرة السورية</small><strong>بانتظار سعر الصرف</strong></div>
                </div>
            `;

    const paid = safeNumber($("gulfActualPaid").value);
    const difference = paid - result.totalEuro;

    $("gulfPaymentDifference").textContent =
        `${difference > 0 ? "+" : ""}${difference.toFixed(2)} €`;

    return result;
}

/* =========================================================
   GULF FORM
========================================================= */

function setupGulfForm() {
    const form = $("gulfShipmentForm");
    const container = $("gulfItemsContainer");

    if (!form || !container) return;

    const countrySelect = $("gulfCountry");

    if (countrySelect && countrySelect.options.length <= 1) {
        countrySelect.innerHTML = `<option value="">اختر دولة الوجهة</option>` +
            GULF_COUNTRIES.map(country =>
                `<option value="${escapeHTML(country)}">${escapeHTML(country)}</option>`
            ).join("");
    }

    if (!container.children.length) addGulfItemRow();

    $("addGulfItemButton")?.addEventListener("click", () => addGulfItemRow());
    $("gulfCountry")?.addEventListener("change", calculateGulfPreview);
    $("gulfActualPaid")?.addEventListener("input", calculateGulfPreview);

    form.addEventListener("reset", () => {
        setTimeout(() => {
            container.innerHTML = "";
            addGulfItemRow();
            calculateGulfPreview();
        }, 0);
    });

    form.addEventListener("submit", saveGulfShipment);
    $("cancelGulfEditButton")?.addEventListener("click", cancelGulfEdit);
}

function addGulfItemRow(item = {}) {
    const row = document.createElement("div");
    row.className = "item-row gulf-item-row";

    const selectedType = item.type || "food";

    row.innerHTML = `
        <label>نوع البضاعة
            <select class="gulf-item-type">
                <option value="oil" ${selectedType === "oil" ? "selected" : ""}>تنكة زيت</option>
                <option value="food" ${selectedType === "food" ? "selected" : ""}>غذائيات</option>
                <option value="clothes" ${selectedType === "clothes" ? "selected" : ""}>ملابس</option>
                <option value="soap" ${selectedType === "soap" ? "selected" : ""}>صابون</option>
                <option value="honey" ${selectedType === "honey" ? "selected" : ""}>عسل</option>
                <option value="ghee" ${selectedType === "ghee" ? "selected" : ""}>سمن</option>
            </select>
        </label>

        <label class="gulf-quantity-label">
            <span class="gulf-quantity-caption">الكمية / الوزن</span>
            <input class="gulf-item-quantity" type="number" min="0.01" step="0.01"
                required value="${item.quantity ?? ""}" placeholder="أدخل الكمية">
        </label>

        <label>ملاحظات الصنف
            <input class="gulf-item-note" type="text" maxlength="100"
                value="${escapeHTML(item.note || "")}" placeholder="اختياري">
        </label>

        <button type="button" class="remove-item" aria-label="حذف الصنف">×</button>
    `;

    row.querySelector(".remove-item").addEventListener("click", () => {
        row.remove();

        if (!$("gulfItemsContainer").children.length) {
            addGulfItemRow();
        }

        calculateGulfPreview();
    });

    row.querySelector(".gulf-item-type").addEventListener("change", () => {
        updateGulfQuantityLabel(row);
        calculateGulfPreview();
    });

    row.querySelectorAll("input").forEach(input => {
        input.addEventListener("input", calculateGulfPreview);
    });

    updateGulfQuantityLabel(row);

    $("gulfItemsContainer").appendChild(row);

    calculateGulfPreview();
}

function saveGulfShipment(event) {
    event.preventDefault();

    const country = $("gulfCountry").value;
    const items = readGulfItems();

    const result = calculateGulfShipment(country, items);

    if (result.error) {
        showToast(result.error);
        return;
    }

    const senderName = $("gulfSenderName").value.trim();
    const senderPhone = $("gulfSenderPhone").value.trim();
    const receiverName = $("gulfReceiverName")?.value.trim() || "";
    const receiverPhone = $("gulfReceiverPhone")?.value.trim() || "";

    if (!senderName || !senderPhone || !country) {
        showToast("يرجى إكمال بيانات المرسل والدولة.");
        return;
    }

    const paid = safeNumber($("gulfActualPaid").value);

    if (paid < 0) {
        showToast("المبلغ المدفوع لا يمكن أن يكون سالباً.");
        return;
    }

    if ($("gulfPaymentStatus").value === "paid" && paid < result.totalEuro) {
        showToast("المبلغ المدفوع أقل من السعر المحسوب. راجع حالة الدفع.");
        return;
    }

    const existing = editingGulfShipmentId
        ? shipments.find(s => s.id === editingGulfShipmentId)
        : null;

    const shipment = {
        ...(existing || {}),
        id: existing?.id || (
            crypto.randomUUID
                ? crypto.randomUUID()
                : `${Date.now()}-${Math.random()}`
        ),
        shipmentNumber: existing?.shipmentNumber || makeShipmentNumber(),
        invoiceNumber: $("gulfInvoiceNumber").value.trim(),
        createdAt: existing?.createdAt || new Date().toISOString(),
        updatedAt: existing ? new Date().toISOString() : null,
        shipmentType: "gulf",
        shipmentCategory: "gulf",
        country,
        paymentMethod: "office",
        paymentLocation: "europe",
        sender: {
            name: senderName,
            phone: senderPhone
        },
        receiver: {
            name: receiverName,
            phone: receiverPhone
        },
        items: items.map(item => ({
            ...item,
            name: getGulfItemName(item.type),
            weight: item.type === "oil"
                ? safeNumber(settings.gulfPricing.oilWeight) * item.quantity
                : item.type === "soap"
                    ? 0
                    : item.quantity,
            category: item.type
        })),
        gulfItems: items,
        totalWeight: result.totalWeight,
        totalUsd: result.totalUsd,
        shippingEuro: result.totalEuro,
        totalEuro: result.totalEuro,
        packagingSyp: 0,
        foodWeight: items
            .filter(item => item.type === "food")
            .reduce((sum, item) => sum + item.quantity, 0),
        actualPaid: paid,
        paymentDifference: paid - result.totalEuro,
        paymentStatus: $("gulfPaymentStatus").value,
        notes: $("gulfShipmentNotes").value.trim(),
        status: existing?.status || "pending_receiver",
        receiverToken: existing?.receiverToken || makeReceiverToken(),
        receiverSubmittedAt: existing?.receiverSubmittedAt || null
    };

    const converted = convertEuro(result.totalEuro);
    shipment.totalSyp = converted.syp;
    shipment.totalUsd = result.totalUsd;

    if (existing) {
        const index = shipments.findIndex(s => s.id === existing.id);
        shipments[index] = shipment;
    } else {
        shipments.unshift(shipment);
    }

    saveShipments();
    renderAll();

    const wasEditing = Boolean(existing);

    cancelGulfEdit(false);
    $("gulfShipmentForm").reset();

    openPage("shipments");

    showToast(
        wasEditing
            ? `تم تحديث شحنة الخليج ${shipment.shipmentNumber}.`
            : `تم تسجيل شحنة الخليج ${shipment.shipmentNumber}.`
    );
}

function startGulfEdit(id) {
    const s = shipments.find(item => item.id === id);
    if (!s || s.shipmentCategory !== "gulf") return;

    closeShipmentModal();

    editingGulfShipmentId = id;

    $("gulfCountry").value = s.country || "";
    $("gulfInvoiceNumber").value = s.invoiceNumber || "";
    $("gulfShipmentNotes").value = s.notes || "";
    $("gulfSenderName").value = s.sender?.name || "";
    $("gulfSenderPhone").value = s.sender?.phone || "";
    $("gulfReceiverName").value = s.receiver?.name || "";
    $("gulfReceiverPhone").value = s.receiver?.phone || "";
    $("gulfActualPaid").value = safeNumber(s.actualPaid);
    $("gulfPaymentStatus").value = s.paymentStatus || "unpaid";

    $("gulfItemsContainer").innerHTML = "";

    const items = s.gulfItems || [];

    if (items.length) {
        items.forEach(item => addGulfItemRow(item));
    } else {
        addGulfItemRow();
    }

    $("gulfFormTitle").textContent = "تعديل شحنة الخليج";
    $("saveGulfShipmentButton").textContent = "حفظ التعديلات";
    $("cancelGulfEditButton").classList.remove("hidden");

    openPage("new-gulf-shipment");
    calculateGulfPreview();

    window.scrollTo({ top: 0, behavior: "smooth" });
}

function cancelGulfEdit(showMessage = true) {
    editingGulfShipmentId = null;

    $("gulfFormTitle").textContent = "إنشاء شحنة للخليج";
    $("saveGulfShipmentButton").textContent = "حفظ شحنة الخليج";
    $("cancelGulfEditButton").classList.add("hidden");

    if (showMessage) {
        $("gulfShipmentForm").reset();
        showToast("تم إلغاء التعديل.");
    }
}

/* =========================================================
   SHIPMENT STATUS
========================================================= */

function statusLabel(status) {
    const labels = {
        pending_receiver: "بانتظار بيانات المستلم",
        ready: "جاهزة للشحن",
        sent: "تم الإرسال",
        arrived: "وصلت بلد الوجهة",
        delivery: "قيد التوصيل",
        delivered: "تم التسليم",
        cancelled: "ملغاة"
    };

    return labels[status] || "غير محددة";
}

function statusClass(status) {
    if (status === "delivered") return "delivered";
    if (status === "ready" || status === "sent") return "ready";
    return "";
}

function shipmentTypeLabel(s) {
    return s.shipmentCategory === "gulf" ? "الخليج" : "أوروبا / سوريا";
}

/* =========================================================
   SHIPMENT LIST
========================================================= */

function renderShipmentsTable(filter = "") {
    const body = $("shipmentsTable");
    const query = filter.trim().toLowerCase();

    const rows = shipments.filter(s => [
        s.shipmentNumber,
        s.sender?.name,
        s.receiver?.name,
        s.receiver?.phone,
        s.country,
        s.invoiceNumber,
        shipmentTypeLabel(s)
    ].some(value => String(value || "").toLowerCase().includes(query)));

    if (!rows.length) {
        body.innerHTML = `<tr><td colspan="10" class="empty-cell">لا توجد نتائج مطابقة.</td></tr>`;
        return;
    }

    body.innerHTML = rows.map(s => `
        <tr>
            <td><span class="shipment-id">${escapeHTML(s.shipmentNumber)}</span></td>
            <td>${shipmentTypeLabel(s)}</td>
            <td>${escapeHTML(new Date(s.createdAt).toLocaleDateString("ar"))}</td>
            <td>${escapeHTML(s.sender?.name || "")}</td>
            <td>${escapeHTML(s.country)}</td>
            <td>${safeNumber(s.totalWeight).toFixed(2)} كغ</td>
            <td>
                <strong>${money(s.totalEuro)}</strong>
                <small class="table-subprice">${s.shipmentCategory === "gulf" ? money(s.totalUsd, "$") : ""}</small>
            </td>
            <td>${money(s.actualPaid)}</td>
            <td><span class="status-pill ${statusClass(s.status)}">${statusLabel(s.status)}</span></td>
            <td>
                <button class="table-action" data-view="${s.id}">عرض</button>
                <button class="table-action" data-edit="${s.id}">تعديل</button>
                <button class="table-action danger" data-delete="${s.id}">حذف</button>
            </td>
        </tr>
    `).join("");

    body.querySelectorAll("[data-view]").forEach(button => {
        button.addEventListener("click", () => showShipmentDetails(button.dataset.view));
    });

    body.querySelectorAll("[data-edit]").forEach(button => {
        button.addEventListener("click", () => editShipment(button.dataset.edit));
    });

    body.querySelectorAll("[data-delete]").forEach(button => {
        button.addEventListener("click", () => deleteShipment(button.dataset.delete));
    });
}

function editShipment(id) {
    const s = shipments.find(item => item.id === id);
    if (!s) return;

    if (s.shipmentCategory === "gulf") {
        startGulfEdit(id);
    } else {
        startEuropeEdit(id);
    }
}

function deleteShipment(id) {
    const s = shipments.find(item => item.id === id);
    if (!s) return;

    const confirmed = confirm(
        `هل أنت متأكد من حذف الشحنة ${s.shipmentNumber}؟\nلا يمكن التراجع عن هذا الإجراء.`
    );

    if (!confirmed) return;

    shipments = shipments.filter(item => item.id !== id);

    saveShipments();

    if (activeShipmentId === id) {
        closeShipmentModal();
    }

    renderAll();
    showToast(`تم حذف الشحنة ${s.shipmentNumber}.`);
}

/* =========================================================
   DASHBOARD
========================================================= */

function renderDashboardTable() {
    const body = $("dashboardShipments");
    const recent = shipments.slice(0, 6);

    if (!recent.length) {
        body.innerHTML = `<tr><td colspan="6" class="empty-cell">لا توجد شحنات حتى الآن.</td></tr>`;
        return;
    }

    body.innerHTML = recent.map(s => `
        <tr>
            <td><span class="shipment-id">${escapeHTML(s.shipmentNumber)}</span></td>
            <td>${escapeHTML(s.sender?.name || "")}</td>
            <td>${escapeHTML(s.country)}</td>
            <td>${safeNumber(s.totalWeight).toFixed(2)} كغ</td>
            <td>${money(s.totalEuro)}</td>
            <td><span class="status-pill ${statusClass(s.status)}">${statusLabel(s.status)}</span></td>
        </tr>
    `).join("");
}

function renderDashboardStats() {
    const expected = shipments.reduce((sum, s) => sum + safeNumber(s.totalEuro), 0);
    const collected = shipments.reduce((sum, s) => sum + safeNumber(s.actualPaid), 0);
    const pending = shipments.filter(s => s.status === "pending_receiver").length;

    $("statShipments").textContent = shipments.length;
    $("statPending").textContent = pending;
    $("statCollected").textContent = money(collected);
    $("statExpected").textContent = money(expected);
}

/* =========================================================
   SHIPMENT DETAILS
========================================================= */

function showShipmentDetails(id) {
    const s = shipments.find(item => item.id === id);
    if (!s) return;

    activeShipmentId = id;
    $("modalShipmentNumber").textContent = s.shipmentNumber;

    let itemsHTML = "";

    if (s.shipmentCategory === "gulf") {
        itemsHTML = (s.gulfItems || []).map(item => `
            <div class="detail-box">
                <small>نوع البضاعة</small>
                <strong>
                    ${getGulfItemName(item.type)} ·
                    ${safeNumber(item.quantity)} ${getGulfUnit(item.type)}
                    ${item.note ? ` · ${escapeHTML(item.note)}` : ""}
                </strong>
            </div>
        `).join("");
    } else {
        itemsHTML = (s.items || []).map(item => `
            <div class="detail-box">
                <small>الغرض</small>
                <strong>
                    ${escapeHTML(item.name)} · ${safeNumber(item.weight)} كغ ·
                    ${item.category === "food" ? "غذائيات" : "أغراض أخرى"}
                </strong>
            </div>
        `).join("");
    }

    const currencyDetails = s.shipmentCategory === "gulf"
        ? `
            <div class="detail-box"><small>السعر بالدولار</small><strong>${money(s.totalUsd, "$")}</strong></div>
            <div class="detail-box"><small>السعر بالليرة السورية</small><strong>${s.totalSyp ? `${Math.round(s.totalSyp).toLocaleString("en-US")} ل.س` : "غير متوفر"}</strong></div>
        `
        : `
            <div class="detail-box"><small>السعر بالدولار</small><strong>${convertEuro(s.totalEuro).usd === null ? "غير متوفر" : money(convertEuro(s.totalEuro).usd, "$")}</strong></div>
            <div class="detail-box"><small>السعر بالليرة السورية</small><strong>${convertEuro(s.totalEuro).syp === null ? "غير متوفر" : `${Math.round(convertEuro(s.totalEuro).syp).toLocaleString("en-US")} ل.س`}</strong></div>
        `;

    $("shipmentDetails").innerHTML = `
        <div class="detail-grid">
            <div class="detail-box"><small>نوع الشحنة</small><strong>${shipmentTypeLabel(s)}</strong></div>
            <div class="detail-box"><small>المرسل</small><strong>${escapeHTML(s.sender?.name || "")}</strong></div>
            <div class="detail-box"><small>هاتف المرسل</small><strong>${escapeHTML(s.sender?.phone || "")}</strong></div>
            <div class="detail-box"><small>الدولة</small><strong>${escapeHTML(s.country)}</strong></div>
            <div class="detail-box"><small>التاريخ</small><strong>${new Date(s.createdAt).toLocaleString("ar")}</strong></div>
            <div class="detail-box"><small>رقم الفاتورة اليدوي</small><strong>${escapeHTML(s.invoiceNumber || "غير محدد")}</strong></div>
            <div class="detail-box"><small>الحالة</small><strong>${statusLabel(s.status)}</strong></div>
            <div class="detail-box"><small>الوزن الإجمالي</small><strong>${safeNumber(s.totalWeight).toFixed(2)} كغ</strong></div>
            <div class="detail-box"><small>السعر المحسوب باليورو</small><strong>${money(s.totalEuro)}</strong></div>
            ${currencyDetails}
            <div class="detail-box"><small>المدفوع فعلياً</small><strong>${money(s.actualPaid)}</strong></div>
            <div class="detail-box"><small>فرق الدفع</small><strong>${money(s.paymentDifference)}</strong></div>
            <div class="detail-box"><small>اسم المستلم</small><strong>${escapeHTML(s.receiver?.name || "بانتظار البيانات")}</strong></div>
            <div class="detail-box"><small>هاتف المستلم</small><strong>${escapeHTML(s.receiver?.phone || "غير محدد")}</strong></div>
            <div class="detail-box"><small>رابط استكمال بيانات المستلم</small><strong>${getReceiverLink(s) ? `<a href="${escapeHTML(getReceiverLink(s))}" target="_blank" rel="noopener">فتح الرابط</a>` : "اضبط رابط صفحة المستلم في إعدادات الملف"}</strong></div>
            ${s.shipmentCategory !== "gulf"
                ? `<div class="detail-box"><small>رسوم تغليف الغذائيات</small><strong>${safeNumber(s.packagingSyp).toLocaleString("en-US")} ل.س</strong></div>`
                : ""}
            ${itemsHTML}
        </div>
        <p class="form-hint">${escapeHTML(s.notes || "لا توجد ملاحظات.")}</p>
    `;

    $("shipmentModal").classList.add("show");
}

function closeShipmentModal() {
    $("shipmentModal").classList.remove("show");
    activeShipmentId = null;
}

/* =========================================================
   WHATSAPP
========================================================= */

function normalizePhone(phone) {
    return String(phone || "").replace(/\D/g, "");
}

function openSenderWhatsApp() {
    const s = shipments.find(item => item.id === activeShipmentId);
    if (!s) return;

    const phone = normalizePhone(s.receiver?.phone);

    if (!phone || phone.length < 8) {
        showToast("رقم هاتف المستلم غير صحيح. تحقق من الرقم مع رمز الدولة.");
        return;
    }

    let itemLines = [];

    if (s.shipmentCategory === "gulf") {
        itemLines = (s.gulfItems || []).map(item =>
            `- ${getGulfItemName(item.type)}: ${item.quantity} ${getGulfUnit(item.type)}`
        );
    } else {
        itemLines = (s.items || []).map(item =>
            `- ${item.name}: ${item.weight} كغ (${item.category === "food" ? "غذائيات" : "أغراض أخرى"})`
        );
    }

    const message = [
        buildReceiverWhatsAppMessage(s),
        "",
        `نوع الشحنة: ${shipmentTypeLabel(s)}`,
        `التاريخ: ${new Date(s.createdAt).toLocaleString("ar")}`,
        "",
        "تفاصيل الأغراض:",
        ...itemLines,
        "",
        `الوزن الإجمالي: ${safeNumber(s.totalWeight).toFixed(2)} كغ`,
        `قيمة الشحن باليورو: ${money(s.totalEuro)}`,
        s.shipmentCategory === "gulf"
            ? `قيمة الشحن بالدولار: ${money(s.totalUsd, "$")}`
            : ""
    ].filter(Boolean).join("\n");

    if (!getReceiverLink(s)) {
        showToast("لم يتم ضبط رابط صفحة المستلم بعد. أضفه في RECEIVER_PORTAL_URL أعلى ملف script.js.");
    }

    const url = `https://api.whatsapp.com/send?phone=${phone}&text=${encodeURIComponent(message)}`;

    const newWindow = window.open(url, "_blank");

    if (!newWindow) {
        // بديل في حال منع المتصفح النوافذ المنبثقة.
        window.location.href = url;
    }
}

/* =========================================================
   PRINT
========================================================= */


function printActiveShipment() {
    const s = shipments.find(item => item.id === activeShipmentId);
    if (!s) return;

    const printWindow = window.open("", "_blank", "width=850,height=700");

    if (!printWindow) {
        showToast("اسمح بالنوافذ المنبثقة للطباعة.");
        return;
    }

    // حماية النصوص
    const safeText = value => escapeHTML(String(value ?? ""));

    // التحقق من روابط الصور والروابط الخارجية
    const safeUrl = value => {
        const url = String(value || "").trim();

        if (!url) return "";

        try {
            const parsed = new URL(url, window.location.href);

            if (!["http:", "https:"].includes(parsed.protocol)) {
                return "";
            }

            return parsed.href;
        } catch {
            return "";
        }
    };

    // تنسيق المبالغ
    const formatAmount = (value, currency) => {
        const amount = Number(value);

        if (!Number.isFinite(amount)) {
            return "غير متوفر";
        }

        return `${amount.toLocaleString("en-US", {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2
        })} ${currency}`;
    };

    // الشعار
    const logoUrl = safeUrl(new URL(INVOICE_SETTINGS.logo, document.baseURI).href);

    const logoHTML = logoUrl
        ? `
            <img
                src="${safeText(logoUrl)}"
                class="invoice-logo"
                alt="شعار أسفار"
            >
        `
        : "";

    // تحديد نوع الشحنة
    const isGulf = s.shipmentCategory === "gulf";

    // تفاصيل الأغراض - الخليج
    const gulfItemRows = (s.gulfItems || []).map(item => `
        <tr>
            <td>${safeText(getGulfItemName(item.type))}</td>
            <td>${safeText(item.quantity)} ${safeText(getGulfUnit(item.type))}</td>
            <td>${safeText(item.note || "—")}</td>
        </tr>
    `).join("");

    // تفاصيل الأغراض - أوروبا وسوريا
    const standardItemRows = (s.items || []).map(item => `
        <tr>
            <td>${safeText(item.name)}</td>
            <td>${safeText(item.weight)} كغ</td>
            <td>${safeText(item.category === "food" ? "غذائيات" : "أغراض أخرى")}</td>
        </tr>
    `).join("");

    // جدول الأغراض الموحد
    const itemRows = isGulf ? gulfItemRows : standardItemRows;

    // حساب العملات
    const converted = convertEuro(s.totalEuro);

    let priceEuro = safeNumber(s.totalEuro);
    let priceUsd;
    let priceSyp;

    if (isGulf) {
        priceUsd = s.totalUsd != null
            ? safeNumber(s.totalUsd)
            : converted.usd;

        priceSyp = s.totalSyp != null
            ? safeNumber(s.totalSyp)
            : converted.syp;
    } else {
        priceUsd = converted.usd;
        priceSyp = converted.syp;
    }

    // عرض الأسعار
    const currencyHTML = `
        <section class="currency-prices">
            <div class="currency-box">
                <span>الإجمالي باليورو</span>
                <strong>${formatAmount(priceEuro, "€")}</strong>
            </div>

            <div class="currency-box">
                <span>الإجمالي بالدولار</span>
                <strong>${formatAmount(priceUsd, "$")}</strong>
            </div>

            <div class="currency-box">
                <span>الإجمالي بالليرة السورية</span>
                <strong>
                    ${priceSyp !== null && Number.isFinite(Number(priceSyp))
                        ? `${Math.round(Number(priceSyp)).toLocaleString("en-US")} ل.س`
                        : "غير متوفر"}
                </strong>
            </div>
        </section>
    `;

    // حسابات التواصل الاجتماعي
    const socialAccounts = Array.isArray(INVOICE_SETTINGS.socialAccounts)
        ? INVOICE_SETTINGS.socialAccounts
        : [];

    const socialHTML = socialAccounts
        .filter(account => account && account.name && (account.url || account.qr))
        .map(account => {
            const accountUrl = safeUrl(account.url);
            const accountSup = safeUrl(account.supTitle);
            const customQr = safeUrl(account.qr);

            const qrUrl = customQr
                ? customQr
                : accountUrl
                    ? `https://api.qrserver.com/v1/create-qr-code/?size=140x140&data=${encodeURIComponent(accountUrl)}`
                    : "";

            if (!qrUrl) return "";

            return `
                <div class="social-item">
                    <img
                        src="${safeText(qrUrl)}"
                        alt="QR ${safeText(account.name)}"
                        class="social-qr"
                    >
                    <div class="social-name">${safeText(account.name)}</div>
                     <div class="social-sup">${safeText(account.supTitle)}</div>
                </div>
            `;
        }).join("");

    printWindow.document.write(`
        <!DOCTYPE html>
        <html lang="ar" dir="rtl">
        <head>
            <meta charset="UTF-8">
            <meta name="viewport" content="width=device-width, initial-scale=1.0">
            <title>فاتورة ${safeText(s.shipmentNumber)}</title>

            <style>
                * {
                    box-sizing: border-box;
                }

                body {
                    font-family: Tahoma, Arial, sans-serif;
                    padding: 30px;
                    color: #172B46;
                    margin: 0;
                    background: #fff;
                }

                .invoice-header {
                    display: flex;
                    direction: ltr;
                    align-items: center;
                    justify-content: space-between;
                    border-bottom: 3px solid #0B2D5C;
                    padding-bottom: 18px;
                    margin-bottom: 25px;
                    min-height: 100px;
                }

                .logo-area {
                    width: 30%;
                    text-align: left;
                }

                .invoice-logo {
                    max-width: 150px;
                    max-height: 85px;
                    object-fit: contain;
                }

                .company-area {
                    direction: rtl;
                    text-align: right;
                    flex: 1;
                }

                .company-area h1 {
                    color: #0B2D5C;
                    font-size: 25px;
                    margin: 0 0 5px;
                }

                .company-area p {
                    color: #777;
                    font-size: 12px;
                    margin: 0;
                }

                h2 {
                    font-size: 17px;
                    color: #0B2D5C;
                    margin-top: 22px;
                }

                .meta {
                    display: grid;
                    grid-template-columns: 1fr 1fr;
                    gap: 10px;
                    margin: 20px 0;
                }

                .box {
                    border: 1px solid #ddd;
                    padding: 10px;
                    border-radius: 6px;
                }

                table {
                    width: 100%;
                    border-collapse: collapse;
                    margin-top: 15px;
                }

                th, td {
                    border: 1px solid #ddd;
                    padding: 10px;
                    text-align: right;
                }

                th {
                    background: #EAF1F9;
                    color: #0B2D5C;
                }

                .currency-prices {
                    display: grid;
                    grid-template-columns: repeat(3, 1fr);
                    gap: 10px;
                    margin-top: 22px;
                    page-break-inside: avoid;
                }

                .currency-box {
                    border: 1px solid #D8E1EC;
                    border-top: 3px solid #0B2D5C;
                    border-radius: 6px;
                    padding: 13px 8px;
                    text-align: center;
                    background: #F8FAFD;
                }

                .currency-box span {
                    display: block;
                    color: #68788C;
                    font-size: 12px;
                    margin-bottom: 8px;
                }

                .currency-box strong {
                    display: block;
                    color: #0B2D5C;
                    font-size: 17px;
                    direction: ltr;
                }

                .invoice-social {
                    border-top: 2px solid #EAF1F9;
                    margin-top: 35px;
                    padding-top: 18px;
                    text-align: center;
                    page-break-inside: avoid;
                }

                .invoice-social h3 {
                    color: #0B2D5C;
                    font-size: 15px;
                    margin: 0 0 15px;
                }

                .social-list {
                    display: flex;
                    flex-wrap: wrap;
                    justify-content: center;
                    gap: 25px;
                }

                .social-item {
                    width: 110px;
                    text-align: center;
                    page-break-inside: avoid;
                }

                .social-qr {
                    width: 90px;
                    height: 90px;
                    object-fit: contain;
                    display: block;
                    margin: 0 auto 7px;
                }

                .social-name {
                    font-size: 12px;
                    font-weight: bold;
                    color: #0B2D5C;
                }

                .foot {
                    margin-top: 25px;
                    padding-top: 12px;
                    border-top: 1px solid #ddd;
                    text-align: center;
                    color: #777;
                    font-size: 12px;
                }

                @media print {
                    body {
                        padding: 15px;
                    }

                    .invoice-social,
                    .social-item,
                    .invoice-header,
                    .currency-prices {
                        break-inside: avoid;
                    }
                }

                @media (max-width: 600px) {
                    .currency-prices {
                        grid-template-columns: 1fr;
                    }
                }
            </style>
        </head>

        <body>

            <!-- رأس الفاتورة والشعار -->
            <header class="invoice-header">
                <div class="logo-area">
                    ${logoHTML}
                </div>

                <div class="company-area">
                    <h1>${safeText(INVOICE_SETTINGS.companyName)}</h1>
                    <p>ASFAAR SHIPPING</p>
                </div>
            </header>

            <h2>ملصق / فاتورة شحنة</h2>

            <div class="meta">
                <div class="box">
                    رقم الشحنة:
                    <b>${safeText(s.shipmentNumber)}</b>
                </div>

                <div class="box">
                    رقم الفاتورة:
                    <b>${safeText(s.invoiceNumber || "—")}</b>
                </div>

                <div class="box">
                    المرسل:
                    <b>${safeText(s.sender?.name)}</b>
                </div>

                <div class="box">
                    هاتف المرسل:
                    <b>${safeText(s.sender?.phone)}</b>
                </div>

                <!-- بيانات المستلم الجديدة -->
                <div class="box">
                    اسم المستلم:
                    <b>${safeText(s.receiver?.name || "—")}</b>
                </div>

                <div class="box">
                    هاتف المستلم:
                    <b>${safeText(s.receiver?.phone || "—")}</b>
                </div>

                <div class="box">
                    الدولة:
                    <b>${safeText(s.country)}</b>
                </div>

                <div class="box">
                    نوع الشحنة:
                    <b>${isGulf ? "شحن الخليج" : "شحن أوروبا / سوريا"}</b>
                </div>

                <div class="box">
                    التاريخ:
                    <b>${safeText(new Date(s.createdAt).toLocaleString("ar"))}</b>
                </div>
            </div>

            <h2>الأغراض</h2>

            <table>
                <thead>
                    <tr>
                        <th>الغرض</th>
                        <th>الكمية / الوزن</th>
                        <th>التفاصيل</th>
                    </tr>
                </thead>

                <tbody>
                    ${itemRows || `
                        <tr>
                            <td colspan="3" style="text-align:center">
                                لا توجد أغراض مسجلة
                            </td>
                        </tr>
                    `}
                </tbody>
            </table>

            <p>
                الوزن الإجمالي:
                <b>${safeNumber(s.totalWeight).toFixed(2)} كغ</b>
            </p>

            ${currencyHTML}

            ${!isGulf ? `
                <p>
                    رسوم تغليف الغذائيات:
                    ${safeNumber(s.packagingSyp).toLocaleString("en-US")} ل.س
                </p>
            ` : ""}

            <!-- حسابات التواصل الاجتماعي -->
            ${socialHTML ? `
                <section class="invoice-social">
                    <h3>تابعونا على منصات التواصل الاجتماعي</h3>

                    <div class="social-list">
                        ${socialHTML}
                    </div>
                </section>
            ` : ""}

            <div class="foot">
                ${safeText(INVOICE_SETTINGS.footerMessage)}
            </div>

            <script>
                window.onload = function() {
                    window.print();
                };
            <\/script>

        </body>
        </html>
    `);

    printWindow.document.close();
}


/* =========================================================
   FINANCE
========================================================= */

function renderFinance() {
    const expected = shipments.reduce((sum, s) => sum + safeNumber(s.totalEuro), 0);
    const collected = shipments.reduce((sum, s) => sum + safeNumber(s.actualPaid), 0);
    const remaining = expected - collected;
    const differences = shipments.reduce((sum, s) => sum + safeNumber(s.paymentDifference), 0);

    $("financeExpected").textContent = money(expected);
    $("financeCollected").textContent = money(collected);
    $("financeRemaining").textContent = money(remaining);
    $("financeDifference").textContent = money(differences);

    const body = $("financeTable");

    if (!shipments.length) {
        body.innerHTML = `<tr><td colspan="7" class="empty-cell">لا توجد بيانات مالية.</td></tr>`;
        return;
    }

    body.innerHTML = shipments.map(s => `
        <tr>
            <td><span class="shipment-id">${escapeHTML(s.shipmentNumber)}</span></td>
            <td>${escapeHTML(s.sender?.name || "")}</td>
            <td>${shipmentTypeLabel(s)}</td>
            <td>${money(s.totalEuro)}</td>
            <td>${money(s.actualPaid)}</td>
            <td>${money(s.totalEuro - s.actualPaid)}</td>
            <td>${money(s.paymentDifference)}</td>
        </tr>
    `).join("");
}

/* =========================================================
   PRICING SETTINGS
========================================================= */

function populateCountrySelects() {
    const options = COUNTRIES.map(country =>
        `<option value="${escapeHTML(country)}">${escapeHTML(country)}</option>`
    ).join("");

    $("syriaRateCountry").innerHTML = options;
    $("europeRateCountry").innerHTML = options;
}

function setupPricing() {
    populateCountrySelects();

    $("saveSyriaRateButton").addEventListener("click", () => {
        const country = $("syriaRateCountry").value;

        const europeRaw = $("syriaEuropeRate").value.trim();
        const syriaRaw = $("syriaLocalRate").value.trim();

        if (
            europeRaw === "" ||
            syriaRaw === "" ||
            !Number.isFinite(Number(europeRaw)) ||
            !Number.isFinite(Number(syriaRaw)) ||
            Number(europeRaw) < 0 ||
            Number(syriaRaw) <= 0
        ) {
            showToast("سعر أوروبا يمكن أن يكون صفراً، أما سعر سوريا فيجب أن يكون أكبر من صفر.");
            return;
        }

        settings.syriaRates[country] = {
            europe: Number(europeRaw),
            syria: Number(syriaRaw)
        };

        saveSettings();
        renderPricingTables();
        calculatePreview();

        showToast(`تم حفظ أسعار ${country}.`);
    });

    $("saveEuropeTierButton").addEventListener("click", () => {
        const country = $("europeRateCountry").value;
        const min = safeNumber($("tierMin").value);
        const maxRaw = $("tierMax").value.trim();
        const max = maxRaw === "" ? null : safeNumber(maxRaw);
        const extra = safeNumber($("tierExtra").value);

        if (min <= 0 || extra < 0 || (max !== null && max < min)) {
            showToast("تحقق من حدود الوزن وقيمة الزيادة.");
            return;
        }

        settings.europeTiers[country] ||= [];

        settings.europeTiers[country].push({
            min,
            max,
            extra
        });

        settings.europeTiers[country].sort((a, b) => a.min - b.min);

        saveSettings();
        renderPricingTables();
        calculatePreview();

        $("tierMin").value = "";
        $("tierMax").value = "";
        $("tierExtra").value = "";

        showToast("تمت إضافة شريحة الوزن.");
    });

    $("saveFoodFeeButton").addEventListener("click", () => {
        const fee = safeNumber($("foodFee").value);

        if (fee < 0) {
            showToast("أدخل رسماً صحيحاً.");
            return;
        }

        settings.foodFee = fee;

        saveSettings();
        calculatePreview();

        showToast("تم حفظ رسم تغليف الغذائيات.");
    });

    $("saveExchangeButton").addEventListener("click", () => {
        const usdRaw = $("eurUsdRate").value.trim();
        const sypRaw = $("eurSypRate").value.trim();

        if (
            (usdRaw !== "" && (!Number.isFinite(Number(usdRaw)) || Number(usdRaw) <= 0)) ||
            (sypRaw !== "" && (!Number.isFinite(Number(sypRaw)) || Number(sypRaw) <= 0))
        ) {
            showToast("أدخل أسعار صرف صحيحة وأكبر من صفر.");
            return;
        }

        settings.eurUsd = usdRaw === "" ? null : Number(usdRaw);
        settings.eurSyp = sypRaw === "" ? null : Number(sypRaw);

        saveSettings();

        calculatePreview();
        calculateGulfPreview();
        renderAll();

        showToast("تم حفظ أسعار الصرف وتحديث التحويلات.");
    });

    $("saveGulfPricingButton").addEventListener("click", saveGulfPricing);

    $("europeBaseRate").value = settings.europeBaseRate ?? EURO_BASE_RATE;
    $("foodFee").value = settings.foodFee ?? 35000;
    $("eurUsdRate").value = settings.eurUsd ?? "";
    $("eurSypRate").value = settings.eurSyp ?? "";

    fillGulfPricingInputs();

    renderPricingTables();
}

function fillGulfPricingInputs() {
    const p = settings.gulfPricing;
    const setValue = (id, value) => {
        const element = $(id);
        if (element) element.value = value ?? "";
    };

    setValue("gulfOilWeight", p.oilWeight ?? 17);

    setValue("gulfOilUae", p.oil?.["الإمارات"]);
    setValue("gulfOilKuwait", p.oil?.["الكويت"]);
    setValue("gulfOilSaudi", p.oil?.["السعودية"]);
    setValue("gulfOilQatar", p.oil?.["قطر"]);

    setValue("gulfFoodUae", p.food?.["الإمارات"]);
    setValue("gulfFoodKuwait", p.food?.["الكويت"]);
    setValue("gulfFoodSaudi", p.food?.["السعودية"]);
    setValue("gulfFoodQatar", p.food?.["قطر"]);

    setValue("gulfClothesUae", p.clothes?.["الإمارات"]);
    setValue("gulfClothesKuwait", p.clothes?.["الكويت"]);
    setValue("gulfClothesSaudi", p.clothes?.["السعودية"]);
    setValue("gulfClothesQatar", p.clothes?.["قطر"]);

    setValue("gulfSoapUae", p.soap?.["الإمارات"]);
    setValue("gulfSoapKuwait", p.soap?.["الكويت"]);
    setValue("gulfSoapSaudi", p.soap?.["السعودية"]);
    setValue("gulfSoapQatar", p.soap?.["قطر"]);

    setValue("gulfHoneyUae", p.honey?.["الإمارات"]);
    setValue("gulfHoneyKuwait", p.honey?.["الكويت"]);
    setValue("gulfHoneySaudi", p.honey?.["السعودية"]);
    setValue("gulfHoneyQatar", p.honey?.["قطر"]);

    setValue("gulfGheeUae", p.ghee?.["الإمارات"]);
    setValue("gulfGheeKuwait", p.ghee?.["الكويت"]);
    setValue("gulfGheeSaudi", p.ghee?.["السعودية"]);
    setValue("gulfGheeQatar", p.ghee?.["قطر"]);
}

function readOptionalPrice(id, fallbackValue = null) {
    const element = $(id);
    if (!element) return fallbackValue;

    const value = String(element.value ?? "").trim();
    if (value === "") return null;

    const number = Number(value);
    return Number.isFinite(number) && number > 0 ? number : null;
}

function saveGulfPricing() {
    const oilWeight = safeNumber($("gulfOilWeight").value);

    if (oilWeight <= 0) {
        showToast("وزن تنكة الزيت يجب أن يكون أكبر من صفر.");
        return;
    }

    const p = {
        oilWeight,

        oil: {
            "الإمارات": readOptionalPrice("gulfOilUae", settings.gulfPricing.oil?.["الإمارات"]),
            "الكويت": readOptionalPrice("gulfOilKuwait", settings.gulfPricing.oil?.["الكويت"]),
            "السعودية": readOptionalPrice("gulfOilSaudi", settings.gulfPricing.oil?.["السعودية"]),
            "قطر": readOptionalPrice("gulfOilQatar", settings.gulfPricing.oil?.["قطر"])
        },

        food: {
            "الإمارات": readOptionalPrice("gulfFoodUae", settings.gulfPricing.food?.["الإمارات"]),
            "الكويت": readOptionalPrice("gulfFoodKuwait", settings.gulfPricing.food?.["الكويت"]),
            "السعودية": readOptionalPrice("gulfFoodSaudi", settings.gulfPricing.food?.["السعودية"]),
            "قطر": readOptionalPrice("gulfFoodQatar", settings.gulfPricing.food?.["قطر"])
        },

        clothes: {
            "الإمارات": readOptionalPrice("gulfClothesUae", settings.gulfPricing.clothes?.["الإمارات"]),
            "الكويت": readOptionalPrice("gulfClothesKuwait", settings.gulfPricing.clothes?.["الكويت"]),
            "السعودية": readOptionalPrice("gulfClothesSaudi", settings.gulfPricing.clothes?.["السعودية"]),
            "قطر": readOptionalPrice("gulfClothesQatar", settings.gulfPricing.clothes?.["قطر"])
        },

        soap: {
            "الإمارات": readOptionalPrice("gulfSoapUae", settings.gulfPricing.soap?.["الإمارات"]),
            "الكويت": readOptionalPrice("gulfSoapKuwait", settings.gulfPricing.soap?.["الكويت"]),
            "السعودية": readOptionalPrice("gulfSoapSaudi", settings.gulfPricing.soap?.["السعودية"]),
            "قطر": readOptionalPrice("gulfSoapQatar", settings.gulfPricing.soap?.["قطر"])
        },

        honey: {
            "الإمارات": readOptionalPrice("gulfHoneyUae", settings.gulfPricing.honey?.["الإمارات"]),
            "الكويت": readOptionalPrice("gulfHoneyKuwait", settings.gulfPricing.honey?.["الكويت"]),
            "السعودية": readOptionalPrice("gulfHoneySaudi", settings.gulfPricing.honey?.["السعودية"]),
            "قطر": readOptionalPrice("gulfHoneyQatar", settings.gulfPricing.honey?.["قطر"])
        },

        ghee: {
            "الإمارات": readOptionalPrice("gulfGheeUae", settings.gulfPricing.ghee?.["الإمارات"]),
            "الكويت": readOptionalPrice("gulfGheeKuwait", settings.gulfPricing.ghee?.["الكويت"]),
            "السعودية": readOptionalPrice("gulfGheeSaudi", settings.gulfPricing.ghee?.["السعودية"]),
            "قطر": readOptionalPrice("gulfGheeQatar", settings.gulfPricing.ghee?.["قطر"])
        }
    };

    settings.gulfPricing = p;

    saveSettings();
    calculateGulfPreview();

    showToast("تم حفظ أسعار شحن الخليج.");
}

function renderPricingTables() {
    const syriaBody = $("syriaRatesTable");
    const syriaEntries = Object.entries(settings.syriaRates || {});

    syriaBody.innerHTML = syriaEntries.length
        ? syriaEntries.map(([country, rate]) => `
            <tr>
                <td>${escapeHTML(country)}</td>
                <td>${safeNumber(rate.europe).toFixed(2)} €</td>
                <td>${safeNumber(rate.syria).toFixed(2)} €</td>
                <td><button class="table-action" data-delete-syria="${escapeHTML(country)}">حذف</button></td>
            </tr>
        `).join("")
        : `<tr><td colspan="4" class="empty-cell">لم تُدخل أسعار هذا الجدول بعد.</td></tr>`;

    syriaBody.querySelectorAll("[data-delete-syria]").forEach(button => {
        button.addEventListener("click", () => {
            const country = button.dataset.deleteSyria;

            if (!confirm(`هل تريد حذف أسعار ${country}؟`)) return;

            delete settings.syriaRates[country];

            saveSettings();
            renderPricingTables();
            calculatePreview();

            showToast("تم حذف السعر.");
        });
    });

    const europeBody = $("europeTiersTable");

    const tiers = Object.entries(settings.europeTiers || {})
        .flatMap(([country, list]) =>
            list.map((tier, index) => ({ country, index, ...tier }))
        );

    europeBody.innerHTML = tiers.length
        ? tiers.map(tier => `
            <tr>
                <td>${escapeHTML(tier.country)}</td>
                <td>${tier.min} كغ</td>
                <td>${tier.max === null ? "مفتوح" : `${tier.max} كغ`}</td>
                <td>${safeNumber(tier.extra).toFixed(2)} €</td>
                <td>
                    <button class="table-action"
                        data-delete-tier="${escapeHTML(tier.country)}"
                        data-tier-index="${tier.index}">حذف</button>
                </td>
            </tr>
        `).join("")
        : `<tr><td colspan="5" class="empty-cell">لا توجد شرائح مسجلة.</td></tr>`;

    europeBody.querySelectorAll("[data-delete-tier]").forEach(button => {
        button.addEventListener("click", () => {
            const country = button.dataset.deleteTier;
            const index = Number(button.dataset.tierIndex);

            if (!confirm("هل تريد حذف شريحة الوزن هذه؟")) return;

            settings.europeTiers[country].splice(index, 1);

            saveSettings();
            renderPricingTables();
            calculatePreview();

            showToast("تم حذف شريحة الوزن.");
        });
    });
}

/* =========================================================
   CSV EXPORT
========================================================= */

function csvEscape(value) {
    return `"${String(value ?? "").replace(/"/g, '""')}"`;
}

function downloadCSV(filename, rows) {
    const csv = "\uFEFF" + rows
        .map(row => row.map(csvEscape).join(","))
        .join("\r\n");

    const blob = new Blob([csv], {
        type: "text/csv;charset=utf-8;"
    });

    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");

    anchor.href = url;
    anchor.download = filename;
    anchor.click();

    URL.revokeObjectURL(url);
}

function exportShipments() {
    const headers = [
        "رقم الشحنة",
        "رقم الفاتورة",
        "التاريخ",
        "اسم المرسل",
        "هاتف المرسل",
        "اسم المستلم",
        "هاتف المستلم",
        "رابط المستلم",
        "الدولة",
        "نوع الشحن",
        "مكان الدفع",
        "طريقة الدفع",
        "الوزن",
        "الأغراض",
        "السعر المحسوب EUR",
        "السعر USD",
        "السعر SYP",
        "المدفوع فعلياً EUR",
        "فرق الدفع EUR",
        "رسوم التغليف SYP",
        "الحالة"
    ];

    const rows = shipments.map(s => {
        const items = s.shipmentCategory === "gulf"
            ? (s.gulfItems || []).map(item =>
                `${getGulfItemName(item.type)} (${item.quantity} ${getGulfUnit(item.type)})`
            ).join(" | ")
            : (s.items || []).map(item =>
                `${item.name} (${item.weight}kg - ${item.category})`
            ).join(" | ");

        return [
            s.shipmentNumber,
            s.invoiceNumber,
            s.createdAt,
            s.sender?.name,
            s.sender?.phone,
            s.receiver?.name || "",
            s.receiver?.phone || "",
            getReceiverLink(s),
            s.country,
            shipmentTypeLabel(s),
            s.paymentLocation,
            s.paymentMethod,
            s.totalWeight,
            items,
            s.totalEuro,
            s.totalUsd ?? convertEuro(s.totalEuro).usd,
            s.totalSyp ?? convertEuro(s.totalEuro).syp,
            s.actualPaid,
            s.paymentDifference,
            s.packagingSyp,
            statusLabel(s.status)
        ];
    });

    downloadCSV("Asfaar_Shipments.csv", [headers, ...rows]);
}

function exportFinance() {
    const headers = [
        "رقم الشحنة",
        "المرسل",
        "اسم المستلم",
        "هاتف المستلم",
        "نوع الشحنة",
        "السعر المحسوب EUR",
        "المدفوع فعلياً EUR",
        "المتبقي EUR",
        "الفرق EUR"
    ];

    const rows = shipments.map(s => [
        s.shipmentNumber,
        s.sender?.name,
        s.receiver?.name || "",
        s.receiver?.phone || "",
        shipmentTypeLabel(s),
        s.totalEuro,
        s.actualPaid,
        s.totalEuro - s.actualPaid,
        s.paymentDifference
    ]);

    downloadCSV("Asfaar_Financial_Report.csv", [headers, ...rows]);
}

/* =========================================================
   ACTIONS
========================================================= */

function setupActions() {
    $("shipmentSearch").addEventListener("input", event => {
        renderShipmentsTable(event.target.value);
    });

    $("exportShipmentsButton").addEventListener("click", exportShipments);
    $("exportFinanceButton").addEventListener("click", exportFinance);

    $("closeModal").addEventListener("click", closeShipmentModal);

    $("shipmentModal").addEventListener("click", event => {
        if (event.target === $("shipmentModal")) {
            closeShipmentModal();
        }
    });

    $("senderWhatsAppButton").addEventListener("click", openSenderWhatsApp);
    $("printShipmentButton").addEventListener("click", printActiveShipment);

    $("editShipmentButton").addEventListener("click", () => {
        if (activeShipmentId) editShipment(activeShipmentId);
    });

    $("deleteShipmentButton").addEventListener("click", () => {
        if (activeShipmentId) deleteShipment(activeShipmentId);
    });

    $("europeBaseRate").addEventListener("change", () => {
        const value = safeNumber($("europeBaseRate").value);

        if (value <= 0) {
            showToast("سعر الكيلو يجب أن يكون أكبر من صفر.");
            $("europeBaseRate").value = settings.europeBaseRate;
            return;
        }

        settings.europeBaseRate = value;

        saveSettings();
        calculatePreview();

        showToast("تم تحديث سعر الكيلو الأوروبي.");
    });
}

/* =========================================================
   RENDER ALL
========================================================= */

function renderAll() {
    renderDashboardStats();
    renderDashboardTable();
    renderShipmentsTable();
    renderFinance();
}

/* =========================================================
   BOOT
========================================================= */

document.addEventListener("DOMContentLoaded", startApplication);