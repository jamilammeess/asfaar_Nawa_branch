"use strict";

/* =========================================================
   ASFAAR SHIPPING MANAGEMENT
   Frontend - Direct Cloudflare Worker / D1 operations
   Shipment records are never loaded from or saved to localStorage.
========================================================= */

const SETTINGS_KEY = "asfaar_settings_v1";
const RECEIVER_LINKS_KEY = "asfaar_receiver_links_v1";
const API_BASE_URL = "https://asfaar-api.jamillameess.workers.dev";
const API_PAGE_SIZE = 100;
const EURO_BASE_RATE = 7.60;
const SYRIA_MIN_WEIGHT = 10;
const AED_PER_USD = 3.6725;

/* =========================================================
   RECEIVER PORTAL CONFIGURATION
   ضع رابط صفحة receiver.html المنشورة إذا كانت على نطاق مستقل.
   إذا تُرك فارغاً فسيتم استخدام receiver.html من نفس مجلد الموقع.
   المتغيرات المدعومة:
   {shipmentNumber} {invoiceNumber} {shipmentType} {senderName}
   {senderPhone} {receiverName} {receiverPhone} {country} {receiverLink}
========================================================= */
const RECEIVER_PORTAL_URL = "https://asfar-for-traniste.jamillameess.workers.dev/asfaar_reciver.html";
const RECEIVER_WHATSAPP_MESSAGE_TEMPLATE = `━━━━━━━━━━━━━━━━━━━━━━━━
        أسفار للشحن الدولي
          ASFAAR SHIPPING
━━━━━━━━━━━━━━━━━━━━━━━━

مرحباً {receiverName}،

تم تسجيل شحنة باسمكم لدى شركة أسفار للشحن الدولي، ونرجو منكم استكمال بيانات الاستلام عبر الرابط المرفق.

📦 تفاصيل الشحنة
رقم الشحنة: {shipmentNumber}
رقم الفاتورة: {invoiceNumber}
الدولة: {country}
نوع الشحنة: {shipmentType}

👤 بيانات المرسل
اسم المرسل: {senderName}
هاتف المرسل: {senderPhone}

👤 بيانات المستلم
اسم المستلم: {receiverName}
هاتف المستلم: {receiverPhone}

━━━━━━━━━━━━━━━━━━━━━━━━
📝 استكمال بيانات الاستلام
يرجى فتح الرابط التالي وإدخال بياناتكم بدقة:

{receiverLink}

━━━━━━━━━━━━━━━━━━━━━━━━
يرجى التأكد من صحة الاسم والعنوان ورقم الهاتف والرمز البريدي.

شكراً لثقتكم بشركة أسفار.
ASFAAR SHIPPING`;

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
    usdSyp: null,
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

// بيانات سجل المستلمين تُقرأ من API وتبقى في الذاكرة فقط؛ لا تُنشأ جداول أو أعمدة جديدة في D1.
let receiverDirectory = new Map();
let receiverDirectoryLoaded = false;
let receiverDirectoryLoading = false;
let receiverDirectoryError = "";
let receiverSearchQuery = "";

let toastTimer = null;
let receiverLinks = {};
let knownRemoteShipmentIds = new Set();
let backendAvailable = false;
let shipmentsLoading = false;
let shipmentsLoaded = false;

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
        // الشحنات لا تُقرأ من التخزين المحلي؛ المصدر الوحيد هو API / قاعدة D1.
        shipments = [];

        try {
            receiverLinks = JSON.parse(localStorage.getItem(RECEIVER_LINKS_KEY) || "{}");
            if (!receiverLinks || typeof receiverLinks !== "object" || Array.isArray(receiverLinks)) receiverLinks = {};
        } catch {
            receiverLinks = {};
        }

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


    } catch (error) {
        console.error("Storage read error:", error);
        shipments = [];
        settings = clone(DEFAULT_SETTINGS);
        showToast("تعذر قراءة البيانات المحلية.");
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

/* =========================================================
   DIRECT CLOUDFLARE WORKER / D1 ACCESS
   D1 is the only source of truth for shipment records.
   Settings and receiver-link convenience cache remain local.
========================================================= */

async function apiRequest(path, options = {}) {
    const method = options.method || "GET";
    const headers = {
        Accept: "application/json",
        ...(options.body ? { "Content-Type": "application/json" } : {}),
        ...(options.headers || {})
    };

    let response;

    try {
        response = await fetch(`${API_BASE_URL}${path}`, {
            ...options,
            method,
            headers,
            cache: "no-store"
        });
    } catch (error) {
        throw new Error("تعذر الاتصال بخادم أسفار. تحقق من الإنترنت وإعدادات CORS.");
    }

    let result;

    try {
        result = await response.json();
    } catch (error) {
        throw new Error(`استجابة غير صالحة من الخادم (HTTP ${response.status}).`);
    }

    if (!response.ok || result?.success === false) {
        const message = result?.error?.message || result?.message || `فشل طلب الخادم (HTTP ${response.status}).`;
        throw new Error(message);
    }

    return result?.data ?? result;
}

function normalizeRemoteShipment(record) {
    const data = record?.shipmentData && typeof record.shipmentData === "object"
        ? record.shipmentData
        : {};

    return {
        ...data,
        id: record.id,
        shipmentNumber: record.shipmentNumber || data.shipmentNumber || "",
        shipmentCategory: record.shipmentCategory || data.shipmentCategory || "europe",
        shipmentType: record.shipmentType || data.shipmentType || "syria",
        country: record.country || data.country || "",
        status: record.status || data.status || "pending_receiver",
        createdAt: record.createdAt || data.createdAt || new Date().toISOString(),
        updatedAt: record.updatedAt || data.updatedAt || null,
        recipientContact: data.recipientContact || { name: "", phone: "" },
        receiver: { name: "", phone: "" },
        receiverSubmittedAt: null
    };
}

function buildRemoteShipmentPayload(shipment) {
    const shipmentData = clone(shipment);

    // بيانات المستلم تحفظ حصراً في جدول receivers عبر واجهة المستلمين.
    // رمز الوصول ورابطه لا يرسلان أبداً ضمن shipment_data.
    delete shipmentData.receiver;
    delete shipmentData.receiverToken;
    delete shipmentData.receiverLink;
    delete shipmentData.receiverSubmittedAt;

    return {
        id: shipment.id,
        shipmentNumber: shipment.shipmentNumber,
        shipmentCategory: shipment.shipmentCategory || "europe",
        shipmentType: shipment.shipmentType || null,
        country: shipment.country,
        status: shipment.status || "pending_receiver",
        createdAt: shipment.createdAt || new Date().toISOString(),
        shipmentData
    };
}

async function fetchAllRemoteShipments() {
    const all = [];
    let offset = 0;
    let expectedTotal = null;

    while (true) {
        const query = new URLSearchParams({
            limit: String(API_PAGE_SIZE),
            offset: String(offset)
        });

        const data = await apiRequest(`/api/shipments?${query.toString()}`);
        const page = Array.isArray(data?.shipments) ? data.shipments : [];
        const pagination = data?.pagination || {};

        all.push(...page);
        expectedTotal = Number.isFinite(Number(pagination.total))
            ? Number(pagination.total)
            : all.length;

        if (!page.length || all.length >= expectedTotal || page.length < API_PAGE_SIZE) {
            break;
        }

        offset += page.length;

        if (offset > 100000) {
            throw new Error("تجاوزت قراءة الشحنات الحد الوقائي للصفحات.");
        }
    }

    return all.map(normalizeRemoteShipment);
}


async function refreshShipmentsFromBackend(showMessage = false) {
    if (shipmentsLoading) return false;
    shipmentsLoading = true;
    renderAll();

    try {
        const remoteShipments = await fetchAllRemoteShipments();
        shipments = remoteShipments.sort((a, b) =>
            new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime()
        );
        knownRemoteShipmentIds = new Set(shipments.map(item => item.id));
        backendAvailable = true;
        shipmentsLoaded = true;
        renderAll();
        if (showMessage) showToast(`تم جلب ${shipments.length} شحنة مباشرة من قاعدة البيانات.`);
        return true;
    } catch (error) {
        backendAvailable = false;
        shipmentsLoaded = false;
        shipments = [];
        renderAll();
        showToast(error.message || "تعذر جلب الشحنات من قاعدة البيانات. تحقق من الإنترنت ثم أعد المحاولة.");
        return false;
    } finally {
        shipmentsLoading = false;
        renderAll();
    }
}

async function persistShipmentToBackend(shipment) {
    const payload = buildRemoteShipmentPayload(shipment);
    const encodedId = encodeURIComponent(shipment.id);

    if (knownRemoteShipmentIds.has(shipment.id)) {
        const updated = await apiRequest(`/api/shipments/${encodedId}`, {
            method: "PUT",
            body: JSON.stringify(payload)
        });
        knownRemoteShipmentIds.add(shipment.id);
        return normalizeRemoteShipment(updated);
    }

    try {
        const created = await apiRequest("/api/shipments", {
            method: "POST",
            body: JSON.stringify(payload)
        });
        knownRemoteShipmentIds.add(shipment.id);
        return normalizeRemoteShipment(created);
    } catch (error) {
        // إذا وصل POST إلى D1 لكن انقطع الرد، نتحقق بالمعرّف الثابت قبل إظهار الفشل.
        try {
            const existing = await apiRequest(`/api/shipments/${encodedId}`);
            if (existing?.id === shipment.id) {
                // سجل الإنشاء موجود بالفعل؛ نضمن أن آخر نسخة من النموذج هي المعتمدة.
                const updated = await apiRequest(`/api/shipments/${encodedId}`, {
                    method: "PUT",
                    body: JSON.stringify(payload)
                });
                knownRemoteShipmentIds.add(shipment.id);
                return normalizeRemoteShipment(updated);
            }
        } catch (_) {
            // لا يوجد اتصال أو لم يُنشأ السجل؛ نعيد الخطأ الأصلي دون ادعاء نجاح.
        }
        throw error;
    }
}

async function persistShipmentDeletionToBackend(id) {
    const result = await apiRequest(`/api/shipments/${encodeURIComponent(id)}`, {
        method: "DELETE"
    });
    if (!result || result.deleted !== true) {
        throw new Error(result?.message || "لم يؤكد الخادم حذف الشحنة.");
    }
    knownRemoteShipmentIds.delete(id);
    return true;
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
        usdSyp: safeNumber(settings.usdSyp)
    };
}

function convertUsdToSyp(usd) {
    const rates = getExchangeRates();
    if (rates.usdSyp <= 0) return null;
    return safeNumber(usd) * rates.usdSyp;
}

function convertEuro(euro) {
    const rates = getExchangeRates();
    const euroAmount = safeNumber(euro);
    const usd = rates.eurUsd > 0 ? euroAmount * rates.eurUsd : null;

    return {
        euro: euroAmount,
        usd,
        syp: usd !== null ? convertUsdToSyp(usd) : null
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

async function startApplication() {
    loadData();
    setToday();
    setupNavigation();
    setupForm();
    setupGulfForm();
    setupPricing();
    setupActions();
    setupReceiverDirectoryActions();

    shipments = [];
    shipmentsLoaded = false;
    shipmentsLoading = false;
    renderAll();
    await refreshShipmentsFromBackend(false);

    window.addEventListener("online", () => {
        refreshShipmentsFromBackend(true);
    });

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
    receivers: ["سجل المستلمين", "بيانات المستلمين وأغراض كل شحنة"],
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

    if (pageName === "shipments") {
        renderShipmentsTable();
        refreshShipmentsFromBackend(false);
    }
    if (pageName === "receivers") loadReceiverDirectory();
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

    if (!tiers.length || weight <= 0) return null;

    const fullTiers = Math.floor(weight / 20);
    const remainder = weight % 20;

    const twentyTier = tiers.find(tier =>
        safeNumber(tier.min) <= 20 &&
        (
            tier.max === null ||
            tier.max === "" ||
            safeNumber(tier.max) >= 20
        )
    );

    if (fullTiers > 0 && !twentyTier) return null;

    let totalExtra = fullTiers * (
        twentyTier ? safeNumber(twentyTier.extra) : 0
    );

    if (remainder > 0) {
       const matchingTier = tiers.find(tier =>
    remainder >= safeNumber(tier.min) &&
    (
        tier.max === null ||
        tier.max === "" ||
        remainder < safeNumber(tier.max)
    )
);

        if (!matchingTier) return null;

        totalExtra += safeNumber(matchingTier.extra);
    }

    return totalExtra;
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

function saveReceiverLinks() {
    try {
        localStorage.setItem(RECEIVER_LINKS_KEY, JSON.stringify(receiverLinks));
    } catch (error) {
        console.error("Receiver link cache save error:", error);
        showToast("تعذر حفظ رابط المستلم محلياً. انسخ الرابط واحتفظ به.");
    }
}

function getReceiverLink(shipment) {
    return receiverLinks[shipment.id]?.link || "";
}

function buildReceiverPortalLink(token, apiLink = null) {
    const rawToken = String(token || "").trim();
    if (!rawToken) return "";

    // إذا أعاد Worker رابطاً كاملاً، نستخدمه بعد التأكد من وجود token.
    if (typeof apiLink === "string" && apiLink.trim()) {
        try {
            const returnedUrl = new URL(apiLink.trim(), window.location.href);
            if (["https:", "http:"].includes(returnedUrl.protocol)) {
                if (!returnedUrl.searchParams.get("token")) {
                    returnedUrl.searchParams.set("token", rawToken);
                }
                return returnedUrl.toString();
            }
        } catch (error) {
            console.warn("Worker receiver link is invalid; building it from the portal URL.", error);
        }
    }

    // أولوية لرابط صفحة المستلم المحدد في إعدادات الواجهة.
    // إن كان فارغاً، نستخدم receiver.html المنشورة بجانب لوحة أسفار.
    let base = String(RECEIVER_PORTAL_URL || "").trim();
    if (!base) {
        if (!window.location || !["http:", "https:"].includes(window.location.protocol)) {
            return "";
        }
        base = new URL("./receiver.html", window.location.href).toString();
    }

    try {
        const portalUrl = new URL(base, window.location.href);
        if (!["https:", "http:"].includes(portalUrl.protocol)) return "";
        portalUrl.searchParams.set("token", rawToken);
        return portalUrl.toString();
    } catch (error) {
        console.error("Could not build receiver portal URL:", error);
        return "";
    }
}

async function createReceiverLinkForActiveShipment() {
    const shipment = shipments.find(item => item.id === activeShipmentId);
    if (!shipment) return;

    if (shipment.status !== "pending_receiver") {
        showToast("لا يمكن إصدار رابط جديد إلا للشحنة التي تنتظر بيانات المستلم.");
        return;
    }

    const button = $("createReceiverLinkButton");
    if (button) {
        button.disabled = true;
        button.textContent = "جارٍ إصدار الرابط...";
    }

    try {
        const data = await apiRequest(`/api/shipments/${encodeURIComponent(shipment.id)}/receiver-link`, {
            method: "POST"
        });

        // بنية Worker 1.2.0 المؤكدة: { success: true, data: { token, link } }.
        // apiRequest يعيد data مباشرة، وlink قد يكون null إذا لم يُضبط RECEIVER_PAGE_URL.
        const rawToken = typeof data?.token === "string" ? data.token.trim() : "";
        const apiLink = typeof data?.link === "string" ? data.link.trim() : "";

        if (!rawToken) {
            console.error("Receiver-link response is missing data.token:", {
                hasData: Boolean(data),
                returnedKeys: data && typeof data === "object" ? Object.keys(data) : []
            });
            throw new Error("أنشأ الخادم استجابة إصدار الرابط دون إرجاع data.token. راجع نسخة Worker المنشورة.");
        }

        const link = buildReceiverPortalLink(rawToken, apiLink);
        if (!link) {
            throw new Error("تم إنشاء رمز المستلم في الخادم، لكن تعذر بناء رابط receiver.html. تأكد من نشر الصفحة على HTTPS أو ضع رابطها الكامل في RECEIVER_PORTAL_URL.");
        }

        const parsedLink = new URL(link);
        if (!parsedLink.searchParams.get("token")) {
            throw new Error("تم بناء رابط صفحة المستلم دون رمز وصول. لم يتم حفظ الرابط.");
        }

        receiverLinks[shipment.id] = {
            link,
            createdAt: new Date().toISOString()
        };
        saveReceiverLinks();

        renderShipmentReceiverControls(shipment);
        showToast("تم إصدار رابط المستلم. يمكنك نسخه أو إرساله إلى المرسل عبر WhatsApp.");
    } catch (error) {
        showToast(error.message || "تعذر إصدار رابط المستلم.");
    } finally {
        if (button) {
            button.disabled = false;
            button.textContent = getReceiverLink(shipment) ? "تجديد رابط المستلم" : "إصدار رابط المستلم";
        }
    }
}

async function loadReceiverForShipment(shipmentId) {
    try {
        const data = await apiRequest(`/api/shipments/${encodeURIComponent(shipmentId)}/receiver`);
        const shipment = shipments.find(item => item.id === shipmentId);
        if (!shipment) return false;
        shipment.status = data.status || shipment.status;
        if (data.receiver) {
            shipment.receiver = {
                name: data.receiver.firstName || "",
                phone: data.receiver.mobileNumber || "",
                country: data.receiver.country || "",
                street: data.receiver.street || "",
                postCode: data.receiver.postCode || "",
                city: data.receiver.city || "",
                email: data.receiver.email || "",
                paymentValue: data.receiver.paymentValue ?? "0.00",
                paymentCurrency: data.receiver.paymentCurrency || "EUR"
            };
            shipment.receiverSubmittedAt = data.receiver.submittedAt || null;
        } else if (!shipment.receiverSubmittedAt) {
            shipment.receiver = { name: "", phone: "" };
        }
        renderAll();
        return true;
    } catch (error) {
        console.warn("Receiver details could not be loaded:", error.message);
        return false;
    }
}

function renderShipmentReceiverControls(shipment) {
    const details = $("shipmentDetails");
    if (!details || !shipment) return;

    let panel = $("receiverLinkPanel");
    if (!panel) {
        panel = document.createElement("div");
        panel.id = "receiverLinkPanel";
        panel.className = "notice notice-warning";
        details.appendChild(panel);
    }

    const link = getReceiverLink(shipment);
    const submitted = shipment.status !== "pending_receiver" || Boolean(shipment.receiverSubmittedAt);

    if (submitted) {
        panel.innerHTML = `<strong>بيانات المستلم مكتملة</strong><p>تم استلام بيانات المستلم وتحديث حالة الشحنة.</p>`;
    } else {
        panel.innerHTML = link
            ? `<strong>رابط المستلم جاهز</strong><p><a href="${escapeHTML(link)}" target="_blank" rel="noopener">فتح صفحة المستلم</a></p><p class="form-hint">الرابط صالح حتى يتم إرسال البيانات، ويمكن تجديده لإبطال الرابط السابق.</p>`
            : `<strong>بانتظار بيانات المستلم</strong><p>أصدر رابطاً آمناً ليرسل المستلم بياناته بنفسه.</p>`;
    }

    const createButton = $("createReceiverLinkButton");
    const sendButton = $("senderWhatsAppButton");
    const copyButton = $("copyReceiverLinkButton");

    if (createButton) {
        createButton.hidden = submitted;
        createButton.textContent = link ? "تجديد رابط المستلم" : "إصدار رابط المستلم";
    }
    const recipientPhone = shipment.recipientContact?.phone || "";
    if (sendButton) sendButton.disabled = submitted || !link || !normalizePhone(recipientPhone);
    if (copyButton) copyButton.hidden = submitted || !link;
}

function buildReceiverWhatsAppMessage(shipment) {
    const receiverLink = getReceiverLink(shipment);

    const values = {
        shipmentNumber: shipment.shipmentNumber || "غير محدد",
        invoiceNumber: shipment.invoiceNumber || "غير محدد",
        shipmentType: shipmentTypeLabel(shipment),
        senderName: shipment.sender?.name || "غير محدد",
        senderPhone: shipment.sender?.phone || "غير محدد",
        receiverName: shipment.recipientContact?.name || shipment.receiver?.name || "غير محدد",
        receiverPhone: shipment.recipientContact?.phone || shipment.receiver?.phone || "غير محدد",
        country: shipment.country || "غير محدد",
        receiverLink: receiverLink || ""
    };

    return RECEIVER_WHATSAPP_MESSAGE_TEMPLATE.replace(/\{(shipmentNumber|invoiceNumber|shipmentType|senderName|senderPhone|receiverName|receiverPhone|country|receiverLink)\}/g,
        (_, key) => values[key] ?? "");
}

async function saveNewShipment(event) {
    event.preventDefault();
    const form = $("shipmentForm");
    const submitButton = event.submitter || form.querySelector('[type="submit"]');
    if (submitButton?.disabled) return;

    const items = readItems();
    if (!items.length) return showToast("أضف غرضاً واحداً على الأقل مع وزنه.");

    const shipmentType = $("shippingType").value;
    const country = $("country").value;
    const paymentLocation = $("paymentLocation").value;
    const result = calculateShipment(shipmentType, country, paymentLocation, items);
    if (result.pricingError) return showToast(result.pricingError);

    const senderName = $("senderName").value.trim();
    const senderPhone = $("senderPhone").value.trim();
    const recipientName = $("receiverName")?.value.trim() || "";
    const recipientPhone = $("receiverPhone")?.value.trim() || "";
    if (!senderName || !senderPhone || !recipientName || !recipientPhone || !country) {
        return showToast("يرجى إكمال بيانات المرسل والمستلم والدولة.");
    }

    const total = result.totalEuro;
    const paid = safeNumber($("actualPaid").value);
    if (paid < 0) return showToast("المبلغ المدفوع لا يمكن أن يكون سالباً.");
    const paymentDifference = paid - total;
    if ($("paymentStatus").value === "paid" && paid < total) {
        return showToast("المبلغ المدفوع أقل من السعر المحسوب. راجع حالة الدفع.");
    }

    const existing = editingShipmentId ? shipments.find(s => s.id === editingShipmentId) : null;
    const stableId = existing?.id || form.dataset.pendingShipmentId ||
        (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`);
    if (!existing) form.dataset.pendingShipmentId = stableId;

    const shipment = {
        ...(existing || {}),
        id: stableId,
        shipmentNumber: existing?.shipmentNumber || form.dataset.pendingShipmentNumber || makeShipmentNumber(),
        invoiceNumber: $("invoiceNumber").value.trim(),
        createdAt: existing?.createdAt || new Date().toISOString(),
        updatedAt: existing ? new Date().toISOString() : null,
        shipmentType,
        shipmentCategory: "europe",
        country,
        paymentMethod: $("paymentMethod").value,
        paymentLocation: shipmentType === "syria" ? paymentLocation : "europe",
        sender: { name: senderName, phone: senderPhone },
        recipientContact: { name: recipientName, phone: recipientPhone },
        receiver: existing?.receiver || { name: "", phone: "" },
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
        receiverSubmittedAt: existing?.receiverSubmittedAt || null
    };

    if (!existing) form.dataset.pendingShipmentNumber = shipment.shipmentNumber;
    if (submitButton) submitButton.disabled = true;

    try {
        const saved = await persistShipmentToBackend(shipment);
        const index = shipments.findIndex(s => s.id === saved.id);
        if (index >= 0) shipments[index] = saved;
        else shipments.unshift(saved);
        shipments.sort((a,b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));
        shipmentsLoaded = true;
        backendAvailable = true;
        renderAll();

        const wasEditing = Boolean(existing);
        delete form.dataset.pendingShipmentId;
        delete form.dataset.pendingShipmentNumber;
        cancelEuropeEdit(false);
        form.reset();
        openPage("shipments");
        showToast(wasEditing
            ? `تم تحديث الشحنة ${saved.shipmentNumber} في قاعدة البيانات.`
            : `تم تسجيل الشحنة ${saved.shipmentNumber} في قاعدة البيانات.`);
    } catch (error) {
        showToast(`لم يتم حفظ الشحنة في قاعدة البيانات: ${error.message}. بقيت البيانات في النموذج؛ أعد المحاولة بعد عودة الاتصال.`);
    } finally {
        if (submitButton) submitButton.disabled = false;
    }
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
    if ($("receiverName")) $("receiverName").value = s.recipientContact?.name || "";
    if ($("receiverPhone")) $("receiverPhone").value = s.recipientContact?.phone || "";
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

async function saveGulfShipment(event) {
    event.preventDefault();
    const form = $("gulfShipmentForm");
    const submitButton = event.submitter || form.querySelector('[type="submit"]');
    if (submitButton?.disabled) return;

    const country = $("gulfCountry").value;
    const items = readGulfItems();
    const result = calculateGulfShipment(country, items);
    if (result.error) return showToast(result.error);

    const senderName = $("gulfSenderName").value.trim();
    const senderPhone = $("gulfSenderPhone").value.trim();
    const recipientName = $("gulfReceiverName")?.value.trim() || "";
    const recipientPhone = $("gulfReceiverPhone")?.value.trim() || "";
    if (!senderName || !senderPhone || !recipientName || !recipientPhone || !country) {
        return showToast("يرجى إكمال بيانات المرسل والمستلم والدولة.");
    }

    const paid = safeNumber($("gulfActualPaid").value);
    if (paid < 0) return showToast("المبلغ المدفوع لا يمكن أن يكون سالباً.");
    if ($("gulfPaymentStatus").value === "paid" && paid < result.totalEuro) {
        return showToast("المبلغ المدفوع أقل من السعر المحسوب. راجع حالة الدفع.");
    }

    const existing = editingGulfShipmentId ? shipments.find(s => s.id === editingGulfShipmentId) : null;
    const stableId = existing?.id || form.dataset.pendingShipmentId ||
        (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`);
    if (!existing) form.dataset.pendingShipmentId = stableId;

    const shipment = {
        ...(existing || {}),
        id: stableId,
        shipmentNumber: existing?.shipmentNumber || form.dataset.pendingShipmentNumber || makeShipmentNumber(),
        invoiceNumber: $("gulfInvoiceNumber").value.trim(),
        createdAt: existing?.createdAt || new Date().toISOString(),
        updatedAt: existing ? new Date().toISOString() : null,
        shipmentType: "gulf",
        shipmentCategory: "gulf",
        country,
        paymentMethod: "office",
        paymentLocation: "europe",
        sender: { name: senderName, phone: senderPhone },
        recipientContact: { name: recipientName, phone: recipientPhone },
        receiver: existing?.receiver || { name: "", phone: "" },
        items: items.map(item => ({
            ...item,
            name: getGulfItemName(item.type),
            weight: item.type === "oil" ? safeNumber(settings.gulfPricing.oilWeight) * item.quantity
                : item.type === "soap" ? 0 : item.quantity,
            category: item.type
        })),
        gulfItems: items,
        totalWeight: result.totalWeight,
        totalUsd: result.totalUsd,
        shippingEuro: result.totalEuro,
        totalEuro: result.totalEuro,
        packagingSyp: 0,
        foodWeight: items.filter(item => item.type === "food").reduce((sum,item) => sum + item.quantity,0),
        actualPaid: paid,
        paymentDifference: paid - result.totalEuro,
        paymentStatus: $("gulfPaymentStatus").value,
        notes: $("gulfShipmentNotes").value.trim(),
        status: existing?.status || "pending_receiver",
        receiverSubmittedAt: existing?.receiverSubmittedAt || null
    };
    const converted = convertEuro(result.totalEuro);
    shipment.totalSyp = converted.syp;
    shipment.totalUsd = result.totalUsd;
    if (!existing) form.dataset.pendingShipmentNumber = shipment.shipmentNumber;
    if (submitButton) submitButton.disabled = true;

    try {
        const saved = await persistShipmentToBackend(shipment);
        const index = shipments.findIndex(s => s.id === saved.id);
        if (index >= 0) shipments[index] = saved;
        else shipments.unshift(saved);
        shipments.sort((a,b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));
        shipmentsLoaded = true;
        backendAvailable = true;
        renderAll();

        const wasEditing = Boolean(existing);
        delete form.dataset.pendingShipmentId;
        delete form.dataset.pendingShipmentNumber;
        cancelGulfEdit(false);
        form.reset();
        openPage("shipments");
        showToast(wasEditing
            ? `تم تحديث شحنة الخليج ${saved.shipmentNumber} في قاعدة البيانات.`
            : `تم تسجيل شحنة الخليج ${saved.shipmentNumber} في قاعدة البيانات.`);
    } catch (error) {
        showToast(`لم يتم حفظ الشحنة في قاعدة البيانات: ${error.message}. بقيت البيانات في النموذج؛ أعد المحاولة بعد عودة الاتصال.`);
    } finally {
        if (submitButton) submitButton.disabled = false;
    }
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
    if ($("gulfReceiverName")) $("gulfReceiverName").value = s.recipientContact?.name || "";
    if ($("gulfReceiverPhone")) $("gulfReceiverPhone").value = s.recipientContact?.phone || "";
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
        const message = shipmentsLoading ? "جارٍ جلب الشحنات من قاعدة البيانات..."
            : !shipmentsLoaded ? "تعذر تحميل الشحنات. تحقق من الاتصال ثم أعد فتح الصفحة."
            : "لا توجد نتائج مطابقة.";
        body.innerHTML = `<tr><td colspan="10" class="empty-cell">${message}</td></tr>`;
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


async function deleteShipment(id) {
    const shipment = shipments.find(item => item.id === id);
    if (!shipment) return;
    const confirmed = confirm(`هل أنت متأكد من حذف الشحنة ${shipment.shipmentNumber}؟\nلا يمكن التراجع عن هذا الإجراء.`);
    if (!confirmed) return;

    try {
        await persistShipmentDeletionToBackend(id);
        shipments = shipments.filter(item => item.id !== id);
        delete receiverLinks[id];
        saveReceiverLinks();
        if (activeShipmentId === id) closeShipmentModal();
        receiverDirectory.delete(id);
        renderReceiverDirectory();
        renderAll();
        showToast(`تم حذف الشحنة ${shipment.shipmentNumber} من قاعدة البيانات بنجاح.`);
    } catch (error) {
        showToast(`تعذر حذف الشحنة ${shipment.shipmentNumber}: ${error.message}. لم تتغير القائمة؛ أعد المحاولة عند توفر الاتصال.`);
    }
}

/* =========================================================
   DASHBOARD
========================================================= */

function getDashboardShipmentAmounts(shipment, amountEuro = null) {
    const euroAmount = amountEuro === null
        ? safeNumber(shipment.totalEuro)
        : safeNumber(amountEuro);

    // أسعار شحنات الخليج أصلها بالدولار؛ أما الشحنات الأوروبية فتحوّل من اليورو.
    const usd = amountEuro === null && shipment.shipmentCategory === "gulf" && shipment.totalUsd != null
        ? safeNumber(shipment.totalUsd)
        : convertEuro(euroAmount).usd;
    const syp = usd === null ? null : convertUsdToSyp(usd);

    return { usd, syp };
}

function dashboardCurrencyHTML(amounts) {
    const usdText = amounts.usd === null ? "أدخل سعر EUR/USD" : money(amounts.usd, "$" );
    const sypText = amounts.syp === null
        ? "أدخل سعر USD/SYP"
        : `${Math.round(amounts.syp).toLocaleString("en-US")} ل.س`;

    return `
        <span style="display:block; white-space:nowrap;">${usdText}</span>
        <small style="display:block; opacity:.78; white-space:nowrap;">${sypText}</small>
    `;
}

function sumDashboardAmounts(amountSelector) {
    let usd = 0;
    let syp = 0;
    let usdAvailable = true;
    let sypAvailable = true;

    shipments.forEach(shipment => {
        const amount = amountSelector(shipment);
        if (amount.usd === null) usdAvailable = false;
        else usd += amount.usd;
        if (amount.syp === null) sypAvailable = false;
        else syp += amount.syp;
    });

    return {
        usd: usdAvailable ? usd : null,
        syp: sypAvailable ? syp : null
    };
}

function renderDashboardTable() {
    const body = $("dashboardShipments");
    const recent = shipments.slice(0, 6);

    if (!recent.length) {
        const message = shipmentsLoading ? "جارٍ جلب الشحنات من قاعدة البيانات..."
            : !shipmentsLoaded ? "تعذر تحميل الشحنات من قاعدة البيانات. تحقق من الاتصال."
            : "لا توجد شحنات حتى الآن.";
        body.innerHTML = `<tr><td colspan="6" class="empty-cell">${message}</td></tr>`;
        return;
    }

    body.innerHTML = recent.map(s => `
        <tr>
            <td><span class="shipment-id">${escapeHTML(s.shipmentNumber)}</span></td>
            <td>${escapeHTML(s.sender?.name || "")}</td>
            <td>${escapeHTML(s.country)}</td>
            <td>${safeNumber(s.totalWeight).toFixed(2)} كغ</td>
            <td>${dashboardCurrencyHTML(getDashboardShipmentAmounts(s))}</td>
            <td><span class="status-pill ${statusClass(s.status)}">${statusLabel(s.status)}</span></td>
        </tr>
    `).join("");
}

function renderDashboardStats() {
    const expected = sumDashboardAmounts(s => getDashboardShipmentAmounts(s));
    // actualPaid محفوظ حالياً كقيمة مكافئة لليورو، لذلك نحوله بنفس أسعار الموظف.
    const collected = sumDashboardAmounts(s => getDashboardShipmentAmounts(s, s.actualPaid));
    const pending = shipments.filter(s => s.status === "pending_receiver").length;

    $("statShipments").textContent = shipments.length;
    $("statPending").textContent = pending;
    $("statCollected").innerHTML = dashboardCurrencyHTML(collected);
    $("statExpected").innerHTML = dashboardCurrencyHTML(expected);
}

/* =========================================================
   SHIPMENT DETAILS
========================================================= */

function showShipmentDetails(id, refreshReceiver = true) {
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
            <div class="detail-box"><small>اسم المستلم للتواصل</small><strong>${escapeHTML(s.recipientContact?.name || "غير محدد")}</strong></div>
            <div class="detail-box"><small>هاتف المستلم للتواصل</small><strong>${escapeHTML(s.recipientContact?.phone || "غير محدد")}</strong></div>
            <div class="detail-box"><small>اسم المستلم في بيانات الاستلام</small><strong>${escapeHTML(s.receiver?.name || "بانتظار إدخال المستلم")}</strong></div>
            <div class="detail-box"><small>هاتف المستلم في بيانات الاستلام</small><strong>${escapeHTML(s.receiver?.phone || "بانتظار إدخال المستلم")}</strong></div>
            ${s.receiver?.city ? `<div class="detail-box"><small>مدينة المستلم</small><strong>${escapeHTML(s.receiver.city)}</strong></div>` : ""}
            ${s.receiver?.street ? `<div class="detail-box"><small>عنوان المستلم</small><strong>${escapeHTML(s.receiver.street)}</strong></div>` : ""}
            ${s.receiver?.email ? `<div class="detail-box"><small>بريد المستلم</small><strong>${escapeHTML(s.receiver.email)}</strong></div>` : ""}
            ${s.receiver?.paymentValue !== undefined ? `<div class="detail-box"><small>الدفع عند الاستلام (EUR)</small><strong>${money(s.receiver.paymentValue, "€")}</strong></div>` : ""}
            ${s.shipmentCategory !== "gulf"
                ? `<div class="detail-box"><small>رسوم تغليف الغذائيات</small><strong>${safeNumber(s.packagingSyp).toLocaleString("en-US")} ل.س</strong></div>`
                : ""}
            ${itemsHTML}
        </div>
        <p class="form-hint">${escapeHTML(s.notes || "لا توجد ملاحظات.")}</p>
    `;

    $("shipmentModal").classList.add("show");
    renderShipmentReceiverControls(s);

    if (refreshReceiver && backendAvailable && !s.receiverSubmittedAt && s.status === "pending_receiver") {
        loadReceiverForShipment(id).then(updated => {
            if (updated && activeShipmentId === id) showShipmentDetails(id, false);
        });
    } else if (refreshReceiver && backendAvailable && s.status !== "pending_receiver" && !s.receiverSubmittedAt) {
        loadReceiverForShipment(id).then(updated => {
            if (updated && activeShipmentId === id) showShipmentDetails(id, false);
        });
    }
}

function closeShipmentModal() {
    $("shipmentModal").classList.remove("show");
    activeShipmentId = null;
}
/* =========================================================
   WHATSAPP
========================================================= */

function normalizePhone(phone) {
    let normalized = String(phone || "").replace(/\D/g, "");

    // wa.me يتطلب الرقم الدولي من دون علامة + أو بادئة الاتصال 00.
    if (normalized.startsWith("00")) normalized = normalized.slice(2);

    return normalized;
}

function openReceiverWhatsApp() {
    try {
        const shipment = shipments.find(item => item.id === activeShipmentId);
        if (!shipment) {
            showToast("تعذر تحديد الشحنة. أغلق نافذة التفاصيل وافتح الشحنة مجدداً ثم حاول مرة أخرى.");
            return;
        }

        // تُرسل الرسالة مباشرة إلى رقم المستلم المسجل في بيانات التواصل الأولية.
        const phone = normalizePhone(shipment.recipientContact?.phone);
        const receiverLink = getReceiverLink(shipment);

        if (!phone || phone.length < 8 || phone.length > 15) {
            showToast("رقم هاتف المستلم غير صحيح. أدخل الرقم الدولي مع رمز الدولة، من دون +، مثل 963xxxxxxxxx.");
            return;
        }

        if (!receiverLink) {
            showToast("لم يتم العثور على رابط المستلم لهذه الشحنة. أصدر الرابط أولاً ثم حاول الإرسال.");
            return;
        }

        let parsedLink;
        try {
            parsedLink = new URL(receiverLink);
        } catch (_) {
            showToast("رابط المستلم غير صالح. أعد إصدار الرابط وتحقق من إعداد صفحة receiver.html.");
            return;
        }

        if (!["https:", "http:"].includes(parsedLink.protocol) || !parsedLink.searchParams.get("token")) {
            showToast("رابط المستلم لا يحتوي على رمز وصول صالح. أعد إصدار الرابط قبل الإرسال.");
            return;
        }

        const message = buildReceiverWhatsAppMessage(shipment);
        const url = `https://wa.me/${phone}?text=${encodeURIComponent(message)}`;

        // يتم فتح واتساب مباشرة من حدث ضغط الزر لتقليل احتمال حظر النافذة المنبثقة.
        const whatsappWindow = window.open(url, "_blank");
        if (whatsappWindow) {
            try { whatsappWindow.opener = null; } catch (_) {}
            showToast("تم تجهيز رسالة المستلم في WhatsApp. راجعها واضغط إرسال.");
            return;
        }

        // بديل عند منع المتصفح للنوافذ المنبثقة.
        window.location.href = url;
    } catch (error) {
        console.error("Receiver WhatsApp opening error:", error);
        showToast("حدث خطأ أثناء تجهيز رسالة المستلم عبر WhatsApp. راجع Console إذا تكررت المشكلة.");
    }
}

async function copyReceiverLink() {
    const shipment = shipments.find(item => item.id === activeShipmentId);
    const link = shipment ? getReceiverLink(shipment) : "";

    if (!link) {
        showToast("لا يوجد رابط مستلم لنسخه. أصدر الرابط أولاً.");
        return;
    }

    try {
        if (navigator.clipboard && window.isSecureContext) {
            await navigator.clipboard.writeText(link);
            showToast("تم نسخ رابط المستلم بنجاح.");
            return;
        }
    } catch (error) {
        console.warn("Clipboard API failed; using fallback:", error);
    }

    let copied = false;
    const textarea = document.createElement("textarea");
    textarea.value = link;
    textarea.setAttribute("readonly", "");
    textarea.style.position = "fixed";
    textarea.style.opacity = "0";
    textarea.style.pointerEvents = "none";
    document.body.appendChild(textarea);
    textarea.focus();
    textarea.select();
    textarea.setSelectionRange(0, textarea.value.length);

    try {
        copied = document.execCommand("copy");
    } catch (error) {
        console.warn("Legacy clipboard fallback failed:", error);
    }

    textarea.remove();

    if (copied) {
        showToast("تم نسخ رابط المستلم بنجاح.");
    } else {
        window.prompt("انسخ رابط المستلم من هنا:", link);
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

    // =====================================================
    // حماية النصوص والروابط
    // =====================================================

    const safeText = value => escapeHTML(String(value ?? ""));

    const safeUrl = value => {
        const url = String(value || "").trim();

        if (!url) return "";

        try {
            const parsed = new URL(url, document.baseURI);

            if (!["http:", "https:"].includes(parsed.protocol)) {
                return "";
            }

            return parsed.href;
        } catch {
            return "";
        }
    };

    // =====================================================
    // تنسيق المبالغ
    // =====================================================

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

    // =====================================================
    // الشعار
    // =====================================================

   // =====================================================
// الشعار
// =====================================================

const logoPath = String(INVOICE_SETTINGS.logo || "").trim();

let logoUrl = "";

if (logoPath) {
    try {
        logoUrl = new URL(
            logoPath,
            window.location.origin + window.location.pathname
        ).href;
    } catch (error) {
        console.error("خطأ في مسار شعار الفاتورة:", error);
    }
}

const logoHTML = logoUrl
    ? `
        <img
            src="${safeText(logoUrl)}"
            class="invoice-logo"
            alt="شعار أسفار"
        >
    `
    : "";

    // =====================================================
    // تحديد نوع الشحنة
    // =====================================================

    const isGulf = s.shipmentCategory === "gulf";

    // =====================================================
    // تفاصيل أغراض شحن الخليج
    // =====================================================

    const gulfItemRows = (s.gulfItems || []).map(item => `
        <tr>
            <td>${safeText(getGulfItemName(item.type))}</td>
            <td>
                ${safeText(item.quantity)}
                ${safeText(getGulfUnit(item.type))}
            </td>
            <td>${safeText(item.note || "—")}</td>
        </tr>
    `).join("");

    // =====================================================
    // تفاصيل أغراض أوروبا وسوريا
    // =====================================================

    const standardItemRows = (s.items || []).map(item => `
        <tr>
            <td>${safeText(item.name)}</td>
            <td>${safeText(item.weight)} كغ</td>
            <td>
                ${safeText(
                    item.category === "food"
                        ? "غذائيات"
                        : "أغراض أخرى"
                )}
            </td>
        </tr>
    `).join("");

    // =====================================================
    // اختيار جدول الأغراض حسب نوع الشحنة
    // =====================================================

    const itemRows = isGulf
        ? gulfItemRows
        : standardItemRows;

    // =====================================================
    // ملاحظات الشحنة
    // متوافقة مع shipmentNotes و gulfShipmentNotes
    // بعد حفظهما في s.notes
    // =====================================================

    const shipmentNotes = String(s.notes || "").trim();

    const notesHTML = shipmentNotes
        ? `
            <section class="invoice-notes">

                <h2>ملاحظات الشحنة</h2>

                <div class="invoice-notes-content">${safeText(shipmentNotes)}</div>

            </section>
        `
        : "";

    // =====================================================
    // حساب العملات
    // =====================================================

    const converted = convertEuro(s.totalEuro);

    const priceEuro = safeNumber(s.totalEuro);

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

    // =====================================================
    // عرض الأسعار
    // =====================================================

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
                    ${
                        priceSyp !== null &&
                        Number.isFinite(Number(priceSyp))
                            ? `${Math.round(Number(priceSyp)).toLocaleString("en-US")} ل.س`
                            : "غير متوفر"
                    }
                </strong>
            </div>

        </section>
    `;

    // =====================================================
    // حسابات التواصل الاجتماعي
    // =====================================================

    const socialAccounts = Array.isArray(INVOICE_SETTINGS.socialAccounts)
        ? INVOICE_SETTINGS.socialAccounts
        : [];

    const socialHTML = socialAccounts
        .filter(account =>
            account &&
            account.name &&
            (account.url || account.qr)
        )
        .map(account => {
            const accountUrl = safeUrl(account.url);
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

                    <div class="social-name">
                        ${safeText(account.name)}
                    </div>

                    <div class="social-sup">
                        ${safeText(account.supTitle)}
                    </div>

                </div>
            `;
        })
        .join("");

    // =====================================================
    // التاريخ
    // =====================================================

    const shipmentDate = s.createdAt
        ? new Date(s.createdAt)
        : null;

    const formattedDate = shipmentDate &&
        !Number.isNaN(shipmentDate.getTime())
            ? shipmentDate.toLocaleString("ar")
            : "—";

    // =====================================================
    // إنشاء الفاتورة
    // =====================================================

    printWindow.document.write(`
        <!DOCTYPE html>

        <html lang="ar" dir="rtl">

        <head>

            <meta charset="UTF-8">

            <meta
                name="viewport"
                content="width=device-width, initial-scale=1.0"
            >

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

                /* رأس الفاتورة */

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

                /* العناوين */

                h2 {
                    font-size: 17px;
                    color: #0B2D5C;
                    margin-top: 22px;
                }

                /* بيانات الشحنة */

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
                    overflow-wrap: anywhere;
                }

                /* جدول الأغراض */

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

                /* ملاحظات الشحنة */

                .invoice-notes {
                    margin-top: 22px;
                    margin-bottom: 20px;
                    page-break-inside: avoid;
                    break-inside: avoid;
                }

                .invoice-notes h2 {
                    margin: 0 0 10px;
                    font-size: 17px;
                    color: #0B2D5C;
                }

                .invoice-notes-content {
                    border: 1px solid #D8E1EC;
                    border-right: 4px solid #F5C542;
                    border-radius: 6px;
                    padding: 13px 15px;
                    color: #172B46;
                    background: #F8FAFD;
                    white-space: pre-wrap;
                    overflow-wrap: anywhere;
                    word-break: break-word;
                    line-height: 1.8;
                    min-height: 45px;
                    font-size: 13px;
                }

                /* أسعار العملات */

                .currency-prices {
                    display: grid;
                    grid-template-columns: repeat(3, 1fr);
                    gap: 10px;
                    margin-top: 22px;
                    page-break-inside: avoid;
                    break-inside: avoid;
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

                /* التواصل الاجتماعي */

                .invoice-social {
                    border-top: 2px solid #EAF1F9;
                    margin-top: 35px;
                    padding-top: 18px;
                    text-align: center;
                    page-break-inside: avoid;
                    break-inside: avoid;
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
                    break-inside: avoid;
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

                .social-sup {
                    font-size: 11px;
                    color: #68788C;
                    white-space: pre-line;
                    margin-top: 4px;
                }

                /* التذييل */

                .foot {
                    margin-top: 25px;
                    padding-top: 12px;
                    border-top: 1px solid #ddd;
                    text-align: center;
                    color: #777;
                    font-size: 12px;
                }

                /* الطباعة */

                @media print {

                    body {
                        padding: 15px;
                    }

                    .invoice-header,
                    .invoice-notes,
                    .currency-prices,
                    .invoice-social,
                    .social-item {
                        break-inside: avoid;
                        page-break-inside: avoid;
                    }

                    .invoice-notes-content,
                    .currency-box {
                        -webkit-print-color-adjust: exact;
                        print-color-adjust: exact;
                    }

                }

                /* الشاشات الصغيرة */

                @media (max-width: 600px) {

                    body {
                        padding: 15px;
                    }

                    .currency-prices {
                        grid-template-columns: 1fr;
                    }

                    .meta {
                        grid-template-columns: 1fr;
                    }

                    .invoice-header {
                        gap: 10px;
                    }

                    .invoice-logo {
                        max-width: 110px;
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

            <!-- بيانات الشحنة -->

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

                <div class="box">
                    اسم المستلم:
                    <b>${safeText(s.recipientContact?.name || "—")}</b>
                </div>

                <div class="box">
                    هاتف المستلم:
                    <b>${safeText(s.recipientContact?.phone || "—")}</b>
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
                    <b>${safeText(formattedDate)}</b>
                </div>

            </div>

            <!-- جدول الأغراض -->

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

            <!-- الوزن الإجمالي -->

            <p>
                الوزن الإجمالي:
                <b>${safeNumber(s.totalWeight).toFixed(2)} كغ</b>
            </p>

            <!-- ملاحظات الشحنة -->

            ${notesHTML}

            <!-- أسعار العملات -->

            ${currencyHTML}

            <!-- رسوم التغليف لشحنات أوروبا وسوريا -->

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

            <!-- التذييل -->

            <div class="foot">
                ${safeText(INVOICE_SETTINGS.footerMessage)}
            </div>

            <script>

                window.onload = function() {
                    window.print();
                };

            </script>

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
        settings.usdSyp = sypRaw === "" ? null : Number(sypRaw);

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
    $("eurSypRate").value = settings.usdSyp ?? "";

    // الإبقاء على المعرّف الحالي للحقل لتجنب تعديل HTML، مع تحديث عنوانه للموظف.
    const usdSypInput = $("eurSypRate");
    const usdSypLabel = usdSypInput?.closest("label");
    if (usdSypLabel) {
        const labelText = Array.from(usdSypLabel.childNodes).find(node => node.nodeType === Node.TEXT_NODE && node.textContent.trim());
        if (labelText) labelText.textContent = " 1 دولار كم ليرة سورية ";
        usdSypInput.placeholder = "سعر الدولار بالليرة السورية";
        usdSypInput.setAttribute("aria-label", "سعر صرف الدولار مقابل الليرة السورية");
    }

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

function getShipmentSenderName(shipment) {
    return shipment?.sender?.name ?? shipment?.senderName ?? shipment?.sender_name ?? "";
}

function getShipmentSenderPhone(shipment) {
    return shipment?.sender?.phone ?? shipment?.senderPhone ?? shipment?.sender_phone ?? "";
}

function getShipmentReceiverName(shipment) {
    const remoteReceiver = receiverDirectory.get(shipment?.id)?.receiver;
    return receiverValue(remoteReceiver, "firstName", "first_name") ||
        shipment?.receiver?.name || shipment?.recipientContact?.name ||
        shipment?.receiverName || shipment?.receiver_name || "";
}

function getShipmentReceiverPhone(shipment) {
    const remoteReceiver = receiverDirectory.get(shipment?.id)?.receiver;
    return receiverValue(remoteReceiver, "mobileNumber", "mobile_number") ||
        shipment?.receiver?.phone || shipment?.recipientContact?.phone ||
        shipment?.receiverPhone || shipment?.receiver_phone || "";
}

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
            getShipmentSenderName(s),
            getShipmentSenderPhone(s),
            getShipmentReceiverName(s),
            getShipmentReceiverPhone(s),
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
        "اسم المرسل",
        "هاتف المرسل",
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
        getShipmentSenderName(s),
        getShipmentSenderPhone(s),
        getShipmentReceiverName(s),
        getShipmentReceiverPhone(s),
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

    const modalActions = document.querySelector("#shipmentModal .modal-actions");
    if (modalActions && !$("createReceiverLinkButton")) {
        const createLinkButton = document.createElement("button");
        createLinkButton.type = "button";
        createLinkButton.id = "createReceiverLinkButton";
        createLinkButton.className = "btn btn-light";
        createLinkButton.textContent = "إصدار رابط المستلم";
        createLinkButton.addEventListener("click", createReceiverLinkForActiveShipment);
        modalActions.insertBefore(createLinkButton, $("senderWhatsAppButton"));

        const copyLinkButton = document.createElement("button");
        copyLinkButton.type = "button";
        copyLinkButton.id = "copyReceiverLinkButton";
        copyLinkButton.className = "btn btn-light";
        copyLinkButton.textContent = "نسخ رابط المستلم";
        copyLinkButton.hidden = true;
        copyLinkButton.addEventListener("click", copyReceiverLink);
        modalActions.insertBefore(copyLinkButton, $("senderWhatsAppButton"));
    }

    $("senderWhatsAppButton").textContent = "إرسال رسالة استكمال بيانات المستلم عبر WhatsApp";
    $("senderWhatsAppButton").type = "button";
    $("senderWhatsAppButton").addEventListener("click", event => {
        event.preventDefault();
        event.stopPropagation();
        openReceiverWhatsApp();
    });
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
   RECEIVER DIRECTORY — READ ONLY, NO D1 SCHEMA CHANGES
========================================================= */

function receiverValue(receiver, camel, snake) {
    return receiver?.[camel] ?? receiver?.[snake] ?? "";
}

function getShipmentGoods(shipment) {
    if (shipment?.shipmentCategory === "gulf") {
        return (shipment.gulfItems || []).map(item => {
            const type = item.type || "other";
            const name = typeof getGulfItemName === "function" ? getGulfItemName(type) : type;
            const unit = typeof getGulfUnit === "function" ? getGulfUnit(type) : "وحدة";
            const quantity = safeNumber(item.quantity);
            const note = item.note ? ` — ${item.note}` : "";
            return { name: `${name}${note}`, quantity, unit, weight: type === "oil" ? quantity * 17 : (unit === "كغ" ? quantity : null) };
        });
    }
    return (shipment?.items || []).map(item => ({
        name: item.name || "غرض غير مسمى",
        quantity: null,
        unit: "",
        weight: safeNumber(item.weight) || null,
        category: item.category || ""
    }));
}

function getShipmentTotalWeight(shipment) {
    if (Number.isFinite(Number(shipment?.totalWeight)) && Number(shipment.totalWeight) > 0) return Number(shipment.totalWeight);
    const goods = getShipmentGoods(shipment);
    return goods.reduce((sum, item) => sum + safeNumber(item.weight), 0);
}

function goodsDescription(shipment) {
    const goods = getShipmentGoods(shipment);
    if (!goods.length) return "لا توجد تفاصيل أغراض مسجلة";
    return goods.map(item => {
        const quantity = item.quantity !== null && item.quantity !== undefined ? ` × ${item.quantity} ${item.unit}` : "";
        const weight = item.weight ? ` (${Number(item.weight).toLocaleString("ar")} كغ)` : "";
        return `${item.name}${quantity}${weight}`;
    }).join("، ");
}

async function fetchReceiverRecord(shipment) {
    const data = await apiRequest(`/api/shipments/${encodeURIComponent(shipment.id)}/receiver`);
    if (!data?.receiver) return null;
    return {
        shipmentId: shipment.id,
        invoiceNumber: shipment.invoiceNumber || shipment.shipmentNumber || "—",
        shipmentNumber: shipment.shipmentNumber || "—",
        receiver: data.receiver,
        status: data.status || shipment.status,
        shipment
    };
}

async function loadReceiverDirectory(force = false) {
    const body = $("receiversTable");
    if (!body) return;
    if (receiverDirectoryLoading) return;
    if (receiverDirectoryLoaded && !force) {
        renderReceiverDirectory();
        return;
    }

    receiverDirectoryLoading = true;
    receiverDirectoryError = "";
    body.innerHTML = `<tr><td colspan="7" class="empty-cell">جارٍ تحميل بيانات المستلمين من قاعدة البيانات...</td></tr>`;
    const progress = $("receiverDirectoryStatus");
    if (progress) progress.textContent = "يتم جلب بيانات المستلمين...";

    try {
        // قراءة الشحنات من API، ثم قراءة سجل المستلم المرتبط بكل شحنة.
        const remoteShipments = await fetchAllRemoteShipments();
        const records = [];
        let index = 0;
        const workerCount = Math.min(5, remoteShipments.length);
        async function worker() {
            while (index < remoteShipments.length) {
                const current = remoteShipments[index++];
                try {
                    const record = await fetchReceiverRecord(current);
                    if (record) records.push(record);
                } catch (error) {
                    console.warn(`Receiver lookup failed for ${current.shipmentNumber}:`, error.message);
                }
            }
        }
        await Promise.all(Array.from({ length: workerCount }, () => worker()));
        receiverDirectory = new Map(records.map(record => [record.shipmentId, record]));
        receiverDirectoryLoaded = true;
        if (progress) progress.textContent = `تم تحميل ${records.length} مستلم من أصل ${remoteShipments.length} شحنة.`;
        renderReceiverDirectory();
    } catch (error) {
        receiverDirectoryError = error.message || "تعذر تحميل سجل المستلمين.";
        body.innerHTML = `<tr><td colspan="7" class="empty-cell">${escapeHTML(receiverDirectoryError)}</td></tr>`;
        if (progress) progress.textContent = "تعذر تحديث سجل المستلمين.";
        showToast(receiverDirectoryError);
    } finally {
        receiverDirectoryLoading = false;
    }
}

function renderReceiverDirectory() {
    const body = $("receiversTable");
    if (!body) return;
    const query = (receiverSearchQuery || "").trim().toLocaleLowerCase();
    const records = [...receiverDirectory.values()].filter(record => {
        const r = record.receiver || {};
        const shipment = record.shipment || {};
        const values = [record.invoiceNumber, record.shipmentNumber,
            receiverValue(r, "firstName", "first_name"), receiverValue(r, "mobileNumber", "mobile_number"),
            receiverValue(r, "country", "country"), receiverValue(r, "city", "city"),
            receiverValue(r, "email", "email")];
        return values.some(value => String(value || "").toLocaleLowerCase().includes(query));
    }).sort((a,b) => String(b.receiver.submittedAt || b.receiver.submitted_at || "").localeCompare(String(a.receiver.submittedAt || a.receiver.submitted_at || "")));

    const count = $("receiversCount");
    if (count) count.textContent = records.length.toLocaleString("ar");
    if (!records.length) {
        body.innerHTML = `<tr><td colspan="7" class="empty-cell">${receiverDirectory.size ? "لا توجد نتائج مطابقة." : "لا توجد بيانات مستلمين مكتملة حتى الآن."}</td></tr>`;
        return;
    }

    body.innerHTML = records.map(record => {
        const r = record.receiver;
        const shipment = record.shipment;
        const name = receiverValue(r, "firstName", "first_name") || shipment.recipientContact?.name || "—";
        const country = receiverValue(r, "country", "country") || shipment.country || "—";
        const phone = receiverValue(r, "mobileNumber", "mobile_number") || shipment.recipientContact?.phone || "—";
        const weight = getShipmentTotalWeight(shipment);
        const id = escapeHTML(record.shipmentId);
        return `<tr>
            <td><strong>${escapeHTML(record.invoiceNumber)}</strong><small class="receiver-sub-number">${escapeHTML(record.shipmentNumber)}</small></td>
            <td>${escapeHTML(name)}</td>
            <td>${escapeHTML(country)}</td>
            <td>${weight ? `${weight.toLocaleString("ar")} كغ` : "—"}</td>
            <td dir="ltr">${escapeHTML(phone)}</td>
            <td><button type="button" class="btn btn-light btn-small receiver-goods-toggle" data-receiver-goods="${id}">عرض الأغراض</button></td>
            <td><button type="button" class="btn btn-light btn-small" data-receiver-details="${id}">التفاصيل</button></td>
        </tr>
        <tr class="receiver-goods-row" id="receiver-goods-${id}" hidden><td colspan="7"><div class="receiver-goods-panel"><strong>أغراض ${escapeHTML(name)}</strong><p>${escapeHTML(goodsDescription(shipment))}</p></div></td></tr>`;
    }).join("");
}

function xmlEscape(value) {
    return String(value ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");
}

function excelCell(value, header = false) {
    const type = typeof value === "number" && Number.isFinite(value) ? "Number" : "String";
    return `<Cell${header ? ' ss:StyleID="Header"' : ""}><Data ss:Type="${type}">${xmlEscape(value)}</Data></Cell>`;
}

function excelWorksheet(name, rows) {
    return `<Worksheet ss:Name="${xmlEscape(name)}"><Table>${rows.map((row, index) => `<Row>${row.map(value => excelCell(value, index === 0)).join("")}</Row>`).join("")}</Table></Worksheet>`;
}

function exportReceiverWorkbook() {
    const records = [...receiverDirectory.values()];
    if (!records.length && !shipments.length) {
        showToast("لا توجد بيانات لتصديرها. حدّث سجل المستلمين أولاً.");
        return;
    }

    const customerRows = [[
        "رقم الفاتورة", "رقم الشحنة", "اسم المرسل", "هاتف المرسل",
        "اسم المستلم", "الدولة", "الشارع", "المدينة", "الرمز البريدي",
        "رقم هاتف المستلم", "البريد الإلكتروني", "الدفع عند الاستلام EUR",
        "تاريخ إرسال البيانات"
    ]];
    const shippingRows = [[
        "رقم الفاتورة", "اسم المرسل", "هاتف المرسل", "اسم المستلم",
        "الوجهة", "الوزن", "رقم هاتف المستلم", "المحتويات"
    ]];

    records.forEach(record => {
        const r = record.receiver || {};
        const shipment = record.shipment || {};
        const senderName = getShipmentSenderName(shipment);
        const senderPhone = getShipmentSenderPhone(shipment);
        const name = getShipmentReceiverName(shipment) ||
            receiverValue(r, "firstName", "first_name");
        const phone = getShipmentReceiverPhone(shipment) ||
            receiverValue(r, "mobileNumber", "mobile_number");
        const country = receiverValue(r, "country", "country") || shipment.country || "";

        customerRows.push([
            record.invoiceNumber,
            record.shipmentNumber,
            senderName,
            senderPhone,
            name,
            country,
            receiverValue(r, "street", "street"),
            receiverValue(r, "city", "city"),
            receiverValue(r, "postCode", "post_code"),
            phone,
            receiverValue(r, "email", "email"),
            Number(receiverValue(r, "paymentValue", "payment_value") || 0),
            receiverValue(r, "submittedAt", "submitted_at")
        ]);

        shippingRows.push([
            record.invoiceNumber,
            senderName,
            senderPhone,
            name,
            country,
            getShipmentTotalWeight(shipment),
            phone,
            goodsDescription(shipment)
        ]);
    });

    // التقرير المالي يشمل كل الشحنات، حتى التي لم يُكمل مستلموها بيانات الاستلام بعد.
    const financeRows = [[
        "رقم الفاتورة", "رقم الشحنة", "اسم المرسل", "هاتف المرسل",
        "اسم المستلم", "هاتف المستلم", "الوجهة", "نوع الشحنة",
        "الوزن كغ", "السعر المحسوب EUR", "المدفوع فعلياً EUR",
        "المتبقي EUR", "فرق الدفع EUR", "طريقة الدفع", "مكان الدفع", "الحالة"
    ]];

    shipments.forEach(shipment => {
        const receiverRecord = receiverDirectory.get(shipment.id)?.receiver || {};
        const total = safeNumber(shipment.totalEuro);
        const paid = safeNumber(shipment.actualPaid);
        financeRows.push([
            shipment.invoiceNumber || shipment.shipmentNumber || "",
            shipment.shipmentNumber,
            getShipmentSenderName(shipment),
            getShipmentSenderPhone(shipment),
            getShipmentReceiverName(shipment) || receiverValue(receiverRecord, "firstName", "first_name"),
            getShipmentReceiverPhone(shipment) || receiverValue(receiverRecord, "mobileNumber", "mobile_number"),
            shipment.country,
            shipmentTypeLabel(shipment),
            getShipmentTotalWeight(shipment),
            total,
            paid,
            total - paid,
            safeNumber(shipment.paymentDifference),
            shipment.paymentMethod,
            shipment.paymentLocation,
            statusLabel(shipment.status)
        ]);
    });

    const workbook = `<?xml version="1.0"?><?mso-application progid="Excel.Sheet"?>\n<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet"><Styles><Style ss:ID="Header"><Font ss:Bold="1"/><Interior ss:Color="#DCE6F1" ss:Pattern="Solid"/></Style></Styles>${excelWorksheet("بيانات الزبائن", customerRows)}${excelWorksheet("شحن", shippingRows)}${excelWorksheet("التقارير المالية", financeRows)}</Workbook>`;
    const blob = new Blob(["\uFEFF", workbook], { type: "application/vnd.ms-excel;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `ASFAAR_Receivers_${new Date().toISOString().slice(0,10)}.xls`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function setupReceiverDirectoryActions() {
    const search = $("receiverSearch");
    if (search) search.addEventListener("input", () => { receiverSearchQuery = search.value; renderReceiverDirectory(); });
    const refresh = $("refreshReceiversButton");
    if (refresh) refresh.addEventListener("click", () => loadReceiverDirectory(true));
    const exportButton = $("exportReceiversButton");
    if (exportButton) exportButton.addEventListener("click", exportReceiverWorkbook);
    const body = $("receiversTable");
    if (body) body.addEventListener("click", event => {
        const goodsButton = event.target.closest("[data-receiver-goods]");
        if (goodsButton) {
            const row = $(`receiver-goods-${goodsButton.dataset.receiverGoods}`);
            if (row) row.hidden = !row.hidden;
            goodsButton.textContent = row && !row.hidden ? "إخفاء الأغراض" : "عرض الأغراض";
            return;
        }
        const detailsButton = event.target.closest("[data-receiver-details]");
        if (detailsButton) {
            const record = receiverDirectory.get(detailsButton.dataset.receiverDetails);
            if (!record) return;
            const r = record.receiver;
            const message = [
                `الفاتورة: ${record.invoiceNumber}`,
                `المستلم: ${receiverValue(r,"firstName","first_name")}`,
                `البلد: ${receiverValue(r,"country","country")}`,
                `الشارع: ${receiverValue(r,"street","street")}`,
                `المدينة: ${receiverValue(r,"city","city")}`,
                `الرمز البريدي: ${receiverValue(r,"postCode","post_code")}`,
                `الهاتف: ${receiverValue(r,"mobileNumber","mobile_number")}`,
                `البريد: ${receiverValue(r,"email","email")}`,
                `الدفع عند الاستلام: ${receiverValue(r,"paymentValue","payment_value")} EUR`,
                `الأغراض: ${goodsDescription(record.shipment)}`
            ].join("\n");
            window.alert(message);
        }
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