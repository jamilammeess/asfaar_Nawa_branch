/* =========================================================
   ASFAAR SHIPPING API
   Cloudflare Worker + D1
   Version 1.2.0
========================================================= */

const API_VERSION = "1.3.0-nawa";

/* =========================================================
   SHIPMENT STATUSES
========================================================= */

const SHIPMENT_STATUSES = [
    "pending_receiver",
    "ready",
    "sent",
    "arrived",
    "delivery",
    "delivered",
    "cancelled"
];

/* =========================================================
   REQUEST ERROR
========================================================= */

class RequestError extends Error {
    constructor(message, status = 400) {
        super(message);
        this.name = "RequestError";
        this.status = status;
    }
}

/* =========================================================
   CORS
========================================================= */

function corsHeaders() {
    return {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type, Authorization",
        "Access-Control-Max-Age": "86400"
    };
}

/* =========================================================
   RESPONSE HELPERS
========================================================= */

function jsonResponse(data, status = 200) {
    return Response.json(data, {
        status,
        headers: {
            ...corsHeaders(),
            "Cache-Control": "no-store"
        }
    });
}

function successResponse(data, status = 200) {
    return jsonResponse({
        success: true,
        data
    }, status);
}

function errorResponse(message, status = 400, details = null) {
    return jsonResponse({
        success: false,
        error: {
            message,
            ...(details ? { details } : {})
        }
    }, status);
}

/* =========================================================
   GENERAL HELPERS
========================================================= */

function nowISO() {
    return new Date().toISOString();
}

function generateId() {
    return crypto.randomUUID();
}

function isValidString(value) {
    return typeof value === "string" && value.trim().length > 0;
}

function isValidShipmentData(value) {
    return (
        value !== null &&
        typeof value === "object" &&
        !Array.isArray(value)
    );
}

function isValidShipmentStatus(status) {
    return (
        typeof status === "string" &&
        SHIPMENT_STATUSES.includes(status)
    );
}

function validateShipmentStatus(status) {
    if (!isValidShipmentStatus(status)) {
        throw new RequestError(
            `حالة الشحنة غير معتمدة. الحالات المسموحة: ${SHIPMENT_STATUSES.join(", ")}`,
            400
        );
    }
}

/* =========================================================
   JSON READER
========================================================= */

async function readJSON(request) {
    const contentType = request.headers.get("Content-Type") || "";

    if (!contentType.toLowerCase().includes("application/json")) {
        throw new RequestError(
            "يجب إرسال البيانات بصيغة JSON",
            400
        );
    }

    let body;

    try {
        body = await request.json();
    } catch {
        throw new RequestError(
            "صيغة JSON غير صحيحة",
            400
        );
    }

    if (
        body === null ||
        typeof body !== "object" ||
        Array.isArray(body)
    ) {
        throw new RequestError(
            "يجب إرسال كائن JSON صالح",
            400
        );
    }

    return body;
}

/* =========================================================
   SHIPMENT PARSER
========================================================= */

function parseShipment(row) {
    if (!row) return null;

    let shipmentData = {};

    try {
        shipmentData = JSON.parse(row.shipment_data);
    } catch {
        shipmentData = null;
    }

    return {
        id: row.id,
        shipmentNumber: row.shipment_number,
        shipmentCategory: row.shipment_category,
        shipmentType: row.shipment_type,
        country: row.country,
        status: row.status,
        shipmentData,
        createdAt: row.created_at,
        updatedAt: row.updated_at
    };
}

/* =========================================================
   ERROR HANDLER
========================================================= */

function handleError(error) {
    // لا نسجل بيانات الطلب أو tokens في سجلات الأخطاء.
    console.error(
        "ASFAAR API ERROR:",
        error?.message || "Unknown error"
    );

    if (error instanceof RequestError) {
        return errorResponse(
            error.message,
            error.status
        );
    }

    const message = error?.message || "";

    if (
        message.includes("UNIQUE constraint failed") ||
        message.includes("PRIMARY KEY")
    ) {
        return errorResponse(
            "البيانات موجودة مسبقاً ولا يمكن تكرارها",
            409
        );
    }

    if (message.includes("FOREIGN KEY constraint failed")) {
        return errorResponse(
            "لا يمكن تنفيذ العملية بسبب ارتباط السجل ببيانات أخرى",
            409
        );
    }

    if (message.includes("CHECK constraint failed")) {
        return errorResponse(
            "البيانات المرسلة لا تحقق شروط قاعدة البيانات",
            400
        );
    }

    return errorResponse(
        "حدث خطأ داخلي أثناء معالجة الطلب",
        500
    );
}

/* =========================================================
   HEALTH CHECK
   GET /health/db
========================================================= */

async function healthCheck(env) {
    try {
        const result = await env.asfaar_nawa_db.prepare(`
            SELECT COUNT(*) AS total
            FROM sqlite_master
            WHERE type = 'table'
              AND name NOT LIKE 'sqlite_%'
              AND name != '_cf_KV'
        `).first();

        return successResponse({
            service: "ASFAAR NAWA API",
            database: "connected",
            tables: result.total,
            version: API_VERSION
        });

    } catch (error) {
        console.error(
            "DATABASE ERROR:",
            error?.message || "Unknown error"
        );

        return errorResponse(
            "تعذر الاتصال بقاعدة البيانات",
            500,
            "Database connection failed"
        );
    }
}

/* =========================================================
   SHIPMENTS - GET ALL
   GET /api/shipments
========================================================= */

async function getShipments(request, env) {
    const url = new URL(request.url);

    const limit = Math.min(
        Math.max(Number(url.searchParams.get("limit")) || 50, 1),
        100
    );

    const offset = Math.max(
        Number(url.searchParams.get("offset")) || 0,
        0
    );

    const conditions = [];
    const values = [];

    const status = url.searchParams.get("status");
    const country = url.searchParams.get("country");
    const category = url.searchParams.get("category");
    const search = url.searchParams.get("search");

    if (status) {
        conditions.push("status = ?");
        values.push(status);
    }

    if (country) {
        conditions.push("country = ?");
        values.push(country);
    }

    if (category) {
        conditions.push("shipment_category = ?");
        values.push(category);
    }

    if (search) {
        conditions.push("shipment_number LIKE ?");
        values.push(`%${search}%`);
    }

    const where = conditions.length
        ? `WHERE ${conditions.join(" AND ")}`
        : "";

    const query = `
        SELECT *
        FROM shipments
        ${where}
        ORDER BY created_at DESC
        LIMIT ? OFFSET ?
    `;

    const countQuery = `
        SELECT COUNT(*) AS total
        FROM shipments
        ${where}
    `;

    const [rows, count] = await Promise.all([
        env.asfaar_nawa_db.prepare(query)
            .bind(...values, limit, offset)
            .all(),

        env.asfaar_nawa_db.prepare(countQuery)
            .bind(...values)
            .first()
    ]);

    return successResponse({
        shipments: rows.results.map(parseShipment),
        pagination: {
            total: count.total,
            limit,
            offset
        }
    });
}

/* =========================================================
   SHIPMENTS - GET ONE
   GET /api/shipments/:id
========================================================= */

async function getShipment(id, env) {
    const row = await env.asfaar_nawa_db.prepare(`
        SELECT *
        FROM shipments
        WHERE id = ?
    `).bind(id).first();

    if (!row) {
        return errorResponse("الشحنة غير موجودة", 404);
    }

    return successResponse(parseShipment(row));
}

/* =========================================================
   SHIPMENTS - CREATE
   POST /api/shipments
========================================================= */

async function createShipment(request, env) {
    const body = await readJSON(request);

    if (!isValidString(body.shipmentNumber)) {
        return errorResponse("رقم الشحنة مطلوب");
    }

    if (!isValidString(body.shipmentCategory)) {
        return errorResponse("تصنيف الشحنة مطلوب");
    }

    if (!isValidString(body.country)) {
        return errorResponse("دولة الشحن مطلوبة");
    }

    if (!isValidShipmentData(body.shipmentData)) {
        return errorResponse(
            "بيانات الشحنة shipmentData يجب أن تكون كائن JSON صالحاً"
        );
    }

    if (
        body.id !== undefined &&
        !isValidString(body.id)
    ) {
        return errorResponse("معرّف الشحنة غير صالح");
    }

    if (
        body.createdAt !== undefined &&
        !isValidString(body.createdAt)
    ) {
        return errorResponse("تاريخ إنشاء الشحنة غير صالح");
    }

    if (
        body.shipmentType !== undefined &&
        body.shipmentType !== null &&
        typeof body.shipmentType !== "string"
    ) {
        return errorResponse("نوع الشحنة غير صالح");
    }

    const id = body.id || generateId();
    const createdAt = body.createdAt || nowISO();

    const shipmentType =
        isValidString(body.shipmentType)
            ? body.shipmentType.trim()
            : null;

    const status = body.status !== undefined
        ? body.status
        : "pending_receiver";

    validateShipmentStatus(status);

    await env.asfaar_nawa_db.prepare(`
        INSERT INTO shipments (
            id,
            shipment_number,
            shipment_category,
            shipment_type,
            country,
            status,
            shipment_data,
            created_at,
            updated_at
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).bind(
        id,
        body.shipmentNumber.trim(),
        body.shipmentCategory.trim(),
        shipmentType,
        body.country.trim(),
        status,
        JSON.stringify(body.shipmentData),
        createdAt,
        nowISO()
    ).run();

    const row = await env.asfaar_nawa_db.prepare(`
        SELECT *
        FROM shipments
        WHERE id = ?
    `).bind(id).first();

    return successResponse(
        parseShipment(row),
        201
    );
}

/* =========================================================
   SHIPMENTS - UPDATE
   PUT /api/shipments/:id
========================================================= */

async function updateShipment(id, request, env) {
    const body = await readJSON(request);

    const existing = await env.asfaar_nawa_db.prepare(`
        SELECT *
        FROM shipments
        WHERE id = ?
    `).bind(id).first();

    if (!existing) {
        return errorResponse("الشحنة غير موجودة", 404);
    }

    const allowedFields = [
        "shipmentNumber",
        "shipmentCategory",
        "shipmentType",
        "country",
        "status",
        "shipmentData"
    ];

    const hasChanges = allowedFields.some(
        field => Object.prototype.hasOwnProperty.call(body, field)
    );

    if (!hasChanges) {
        return errorResponse("لم يتم إرسال أي بيانات للتعديل");
    }

    const shipmentNumber =
        body.shipmentNumber !== undefined
            ? body.shipmentNumber
            : existing.shipment_number;

    const shipmentCategory =
        body.shipmentCategory !== undefined
            ? body.shipmentCategory
            : existing.shipment_category;

    const shipmentType =
        body.shipmentType !== undefined
            ? body.shipmentType
            : existing.shipment_type;

    const country =
        body.country !== undefined
            ? body.country
            : existing.country;

    const status =
        body.status !== undefined
            ? body.status
            : existing.status;

    if (!isValidString(shipmentNumber)) {
        return errorResponse("رقم الشحنة غير صالح");
    }

    if (!isValidString(shipmentCategory)) {
        return errorResponse("تصنيف الشحنة غير صالح");
    }

    if (!isValidString(country)) {
        return errorResponse("دولة الشحن غير صالحة");
    }

    validateShipmentStatus(status);

    if (
        shipmentType !== null &&
        typeof shipmentType !== "string"
    ) {
        return errorResponse("نوع الشحنة غير صالح");
    }

    let shipmentData = existing.shipment_data;

    if (body.shipmentData !== undefined) {
        if (!isValidShipmentData(body.shipmentData)) {
            return errorResponse("بيانات الشحنة غير صالحة");
        }

        shipmentData = JSON.stringify(body.shipmentData);
    }

    const normalizedType =
        shipmentType === null || shipmentType === ""
            ? null
            : shipmentType.trim();

    await env.asfaar_nawa_db.prepare(`
        UPDATE shipments
        SET
            shipment_number = ?,
            shipment_category = ?,
            shipment_type = ?,
            country = ?,
            status = ?,
            shipment_data = ?,
            updated_at = ?
        WHERE id = ?
    `).bind(
        shipmentNumber.trim(),
        shipmentCategory.trim(),
        normalizedType,
        country.trim(),
        status,
        shipmentData,
        nowISO(),
        id
    ).run();

    const updated = await env.asfaar_nawa_db.prepare(`
        SELECT *
        FROM shipments
        WHERE id = ?
    `).bind(id).first();

    return successResponse(parseShipment(updated));
}


/* =========================================================
   SHIPMENTS - DELETE
   DELETE /api/shipments/:id

   Deletes:
   1. Trip associations
   2. Receiver tokens
   3. Receiver records
   4. Shipment

   Existing D1 schema remains unchanged.
========================================================= */

async function deleteShipment(id, env) {
    const existing = await env.asfaar_nawa_db.prepare(`
        SELECT id, shipment_number
        FROM shipments
        WHERE id = ?
    `).bind(id).first();

    if (!existing) {
        return errorResponse(
            "الشحنة غير موجودة",
            404
        );
    }

    /*
       Delete related records in a single D1 batch.

       The batch is transactional in D1.
       We do not delete trips themselves.
    */

    const results = await env.asfaar_nawa_db.batch([
        // 1. Remove shipment from associated trips
        env.asfaar_nawa_db.prepare(`
            DELETE FROM trip_shipments
            WHERE shipment_id = ?
        `).bind(id),

        // 2. Remove receiver tokens
        env.asfaar_nawa_db.prepare(`
            DELETE FROM receiver_tokens
            WHERE shipment_id = ?
        `).bind(id),

        // 3. Remove receiver data
        env.asfaar_nawa_db.prepare(`
            DELETE FROM receivers
            WHERE shipment_id = ?
        `).bind(id),

        // 4. Delete the shipment itself
        env.asfaar_nawa_db.prepare(`
            DELETE FROM shipments
            WHERE id = ?
        `).bind(id)
    ]);

    if (!results || results.length !== 4) {
        throw new Error(
            "تعذر التحقق من اكتمال عملية حذف الشحنة"
        );
    }

    const shipmentDeleteResult = results[3];

    if (
        shipmentDeleteResult?.meta?.changes !== 1
    ) {
        throw new Error(
            "لم يتم حذف الشحنة من قاعدة البيانات"
        );
    }

    return successResponse({
        id,
        shipmentNumber: existing.shipment_number,
        deleted: true,
        message: "تم حذف الشحنة وبيانات المستلم وارتباطاتها بالرحلات بنجاح"
    });
}


/* =========================================================
   RECEIVER TOKEN HELPERS
========================================================= */

/*
   Generates a cryptographically random token.
   The raw token is never stored in D1.
*/

function generateReceiverToken() {
    const bytes = new Uint8Array(32);
    crypto.getRandomValues(bytes);

    let binary = "";

    for (const byte of bytes) {
        binary += String.fromCharCode(byte);
    }

    return btoa(binary)
        .replace(/\+/g, "-")
        .replace(/\//g, "_")
        .replace(/=/g, "");
}

/*
   SHA-256 token hashing.
*/

async function hashReceiverToken(token) {
    const data = new TextEncoder().encode(token);

    const digest = await crypto.subtle.digest(
        "SHA-256",
        data
    );

    const bytes = new Uint8Array(digest);

    return Array.from(bytes)
        .map(byte => byte.toString(16).padStart(2, "0"))
        .join("");
}

/*
   Optional receiver page URL configuration.

   If RECEIVER_PAGE_URL is configured,
   token will be appended as a query parameter.

   Otherwise link will be returned as null
   and the raw token will be returned separately.
*/

function buildReceiverLink(token, env) {
    const base = env.RECEIVER_PAGE_URL;

    if (!isValidString(base)) {
        return null;
    }

    try {
        const url = new URL(base.trim());

        url.searchParams.set("token", token);

        return url.toString();

    } catch {
        return null;
    }
}

/* =========================================================
   RECEIVER LINK - CREATE / RENEW
   POST /api/shipments/:id/receiver-link
========================================================= */

async function createReceiverLink(id, env) {
    const shipment = await env.asfaar_nawa_db.prepare(`
        SELECT id, shipment_number, status
        FROM shipments
        WHERE id = ?
    `).bind(id).first();

    if (!shipment) {
        return errorResponse("الشحنة غير موجودة", 404);
    }

    if (shipment.status !== "pending_receiver") {
        return errorResponse(
            "لا يمكن إنشاء رابط المستلم إلا للشحنة التي تنتظر بيانات المستلم",
            409
        );
    }

    const receiverExists = await env.asfaar_nawa_db.prepare(`
        SELECT id
        FROM receivers
        WHERE shipment_id = ?
        LIMIT 1
    `).bind(id).first();

    if (receiverExists) {
        return errorResponse(
            "تم تسجيل بيانات المستلم لهذه الشحنة مسبقاً",
            409
        );
    }

    const existingToken = await env.asfaar_nawa_db.prepare(`
        SELECT used_at
        FROM receiver_tokens
        WHERE shipment_id = ?
    `).bind(id).first();

    if (existingToken?.used_at) {
        return errorResponse(
            "تم استخدام رابط المستلم مسبقاً",
            409
        );
    }

    const rawToken = generateReceiverToken();
    const tokenHash = await hashReceiverToken(rawToken);
    const createdAt = nowISO();

    /*
       Upsert token record.
       The previous token is replaced.

       expires_at remains NULL.
       used_at remains NULL.
    */

    const result = await env.asfaar_nawa_db.prepare(`
        INSERT INTO receiver_tokens (
            id,
            shipment_id,
            token,
            expires_at,
            used_at,
            created_at
        )
        SELECT
            ?,
            s.id,
            ?,
            NULL,
            NULL,
            ?
        FROM shipments s
        WHERE s.id = ?
          AND s.status = 'pending_receiver'
          AND NOT EXISTS (
              SELECT 1
              FROM receivers r
              WHERE r.shipment_id = s.id
          )
        ON CONFLICT(shipment_id)
        DO UPDATE SET
            token = excluded.token,
            expires_at = NULL,
            used_at = NULL,
            created_at = excluded.created_at
        WHERE receiver_tokens.used_at IS NULL
          AND EXISTS (
              SELECT 1
              FROM shipments s2
              WHERE s2.id = receiver_tokens.shipment_id
                AND s2.status = 'pending_receiver'
          )
          AND NOT EXISTS (
              SELECT 1
              FROM receivers r2
              WHERE r2.shipment_id = receiver_tokens.shipment_id
          )
    `).bind(
        generateId(),
        tokenHash,
        createdAt,
        id
    ).run();

    if (
        !result.meta ||
        result.meta.changes !== 1
    ) {
        return errorResponse(
            "تعذر إنشاء رابط المستلم. ربما تغيرت حالة الشحنة",
            409
        );
    }

    const link = buildReceiverLink(rawToken, env);

    return successResponse({
        shipmentId: id,
        shipmentNumber: shipment.shipment_number,
        token: rawToken,
        link,
        expiresAt: null,
        message: link
            ? "تم إنشاء رابط المستلم بنجاح"
            : "تم إنشاء الرمز بنجاح. لم يتم إعداد RECEIVER_PAGE_URL بعد"
    }, 201);
}

/* =========================================================
   RECEIVER - GET EMPLOYEE DATA
   GET /api/shipments/:id/receiver
========================================================= */

async function getReceiverByShipment(id, env) {
    const shipment = await env.asfaar_nawa_db.prepare(`
        SELECT id, shipment_number, status
        FROM shipments
        WHERE id = ?
    `).bind(id).first();

    if (!shipment) {
        return errorResponse("الشحنة غير موجودة", 404);
    }

    const receiver = await env.asfaar_nawa_db.prepare(`
        SELECT *
        FROM receivers
        WHERE shipment_id = ?
    `).bind(id).first();

    if (!receiver) {
        return successResponse({
            shipmentId: id,
            shipmentNumber: shipment.shipment_number,
            status: shipment.status,
            receiver: null
        });
    }

    return successResponse({
        shipmentId: id,
        shipmentNumber: shipment.shipment_number,
        status: shipment.status,
        receiver: {
            id: receiver.id,
            country: receiver.country,
            firstName: receiver.first_name,
            street: receiver.street,
            mobileNumber: receiver.mobile_number,
            postCode: receiver.post_code,
            city: receiver.city,
            email: receiver.email,
            paymentValue: receiver.payment_value,
            paymentCurrency: "EUR",
            submittedAt: receiver.submitted_at
        }
    });
}

/* =========================================================
   RECEIVER LINK - VALIDATE
   GET /api/receiver-links/:token

   Public endpoint.
   Returns no sensitive shipment information.
========================================================= */

async function validateReceiverLink(rawToken, env) {
    if (
        !isValidString(rawToken) ||
        rawToken.length > 256
    ) {
        return errorResponse(
            "رابط المستلم غير صالح",
            400
        );
    }

    const tokenHash = await hashReceiverToken(rawToken);

    const row = await env.asfaar_nawa_db.prepare(`
        SELECT
            rt.shipment_id,
            rt.used_at,
            rt.expires_at,
            s.status
        FROM receiver_tokens rt
        JOIN shipments s
          ON s.id = rt.shipment_id
        WHERE rt.token = ?
        LIMIT 1
    `).bind(tokenHash).first();

    if (!row) {
        return errorResponse(
            "الرابط غير صالح أو تم استبداله",
            404
        );
    }

    if (row.used_at) {
        return errorResponse(
            "تم استخدام هذا الرابط مسبقاً",
            409
        );
    }

    if (
        row.expires_at &&
        new Date(row.expires_at).getTime() <= Date.now()
    ) {
        return errorResponse(
            "انتهت صلاحية رابط المستلم",
            410
        );
    }

    if (row.status !== "pending_receiver") {
        return errorResponse(
            "لم يعد هذا الرابط صالحاً لاستكمال البيانات",
            409
        );
    }

    const receiverExists = await env.asfaar_nawa_db.prepare(`
        SELECT id
        FROM receivers
        WHERE shipment_id = ?
        LIMIT 1
    `).bind(row.shipment_id).first();

    if (receiverExists) {
        return errorResponse(
            "تم تسجيل بيانات المستلم مسبقاً",
            409
        );
    }

    return successResponse({
        valid: true,
        currency: "EUR",
        paymentType: "COD",
        paymentValueCanBeZero: true,
        fields: [
            "country",
            "first_name",
            "street",
            "mobile_number",
            "post_code",
            "city",
            "email",
            "payment_value"
        ]
    });
}

/* =========================================================
   RECEIVER DATA VALIDATION
========================================================= */

function validateReceiverData(body) {
    const requiredFields = [
        "country",
        "first_name",
        "street",
        "mobile_number",
        "post_code",
        "city",
        "email"
    ];

    for (const field of requiredFields) {
        if (!isValidString(body[field])) {
            throw new RequestError(
                `الحقل ${field} مطلوب`,
                400
            );
        }
    }

    if (
        body.country.trim().length > 100 ||
        body.first_name.trim().length > 200 ||
        body.street.trim().length > 500 ||
        body.mobile_number.trim().length > 100 ||
        body.post_code.trim().length > 100 ||
        body.city.trim().length > 200 ||
        body.email.trim().length > 320
    ) {
        throw new RequestError(
            "أحد الحقول يتجاوز الحد المسموح",
            400
        );
    }

    const email = body.email.trim();

    if (
        !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
    ) {
        throw new RequestError(
            "البريد الإلكتروني غير صالح",
            400
        );
    }

    /*
       COD payment value is always EUR.

       Zero is accepted.

       Numeric strings are accepted.
       Negative values and invalid values are rejected.
    */

    if (
        body.payment_value === undefined ||
        body.payment_value === null ||
        typeof body.payment_value === "boolean"
    ) {
        throw new RequestError(
            "قيمة الدفع عند الاستلام payment_value مطلوبة",
            400
        );
    }

    const paymentValueString =
        typeof body.payment_value === "number"
            ? String(body.payment_value)
            : typeof body.payment_value === "string"
                ? body.payment_value.trim()
                : "";

    if (
        !/^(?:\d+|\d*\.\d+)$/.test(paymentValueString)
    ) {
        throw new RequestError(
            "قيمة الدفع عند الاستلام يجب أن تكون رقماً صالحاً باليورو",
            400
        );
    }

    const paymentValueNumber = Number(paymentValueString);

    if (
        !Number.isFinite(paymentValueNumber) ||
        paymentValueNumber < 0
    ) {
        throw new RequestError(
            "قيمة الدفع عند الاستلام يجب ألا تكون سالبة",
            400
        );
    }

    /*
       Normalize numeric string.
       Store as text in the existing TEXT column.
    */

    const normalizedPaymentValue =
        paymentValueNumber.toFixed(2);

    return {
        country: body.country.trim(),
        first_name: body.first_name.trim(),
        street: body.street.trim(),
        mobile_number: body.mobile_number.trim(),
        post_code: body.post_code.trim(),
        city: body.city.trim(),
        email,
        payment_value: normalizedPaymentValue
    };
}

/* =========================================================
   RECEIVER LINK - SUBMIT
   POST /api/receiver-links/:token/submit

   Atomic D1 batch:
   1. Insert receiver only if token is valid.
   2. Consume token only after receiver exists.
   3. Update shipment status to ready.

   D1 batch is used for transactional execution.
========================================================= */

async function submitReceiverData(rawToken, request, env) {
    if (
        !isValidString(rawToken) ||
        rawToken.length > 256
    ) {
        return errorResponse(
            "رابط المستلم غير صالح",
            400
        );
    }

    const body = await readJSON(request);
    const receiverData = validateReceiverData(body);

    const tokenHash = await hashReceiverToken(rawToken);
    const submittedAt = nowISO();
    const receiverId = generateId();

    /*
       Insert receiver only when:
       - token hash matches
       - token not consumed
       - shipment status is pending_receiver
       - token not expired
       - receiver does not already exist
    */

    const insertReceiver = env.asfaar_nawa_db.prepare(`
        INSERT INTO receivers (
            id,
            shipment_id,
            country,
            first_name,
            street,
            mobile_number,
            post_code,
            city,
            email,
            payment_value,
            submitted_at
        )
        SELECT
            ?,
            rt.shipment_id,
            ?,
            ?,
            ?,
            ?,
            ?,
            ?,
            ?,
            ?,
            ?
        FROM receiver_tokens rt
        JOIN shipments s
          ON s.id = rt.shipment_id
        WHERE rt.token = ?
          AND rt.used_at IS NULL
          AND (
              rt.expires_at IS NULL
              OR rt.expires_at > ?
          )
          AND s.status = 'pending_receiver'
          AND NOT EXISTS (
              SELECT 1
              FROM receivers r
              WHERE r.shipment_id = rt.shipment_id
          )
    `).bind(
        receiverId,
        receiverData.country,
        receiverData.first_name,
        receiverData.street,
        receiverData.mobile_number,
        receiverData.post_code,
        receiverData.city,
        receiverData.email,
        receiverData.payment_value,
        submittedAt,
        tokenHash,
        submittedAt
    );

    /*
       Consume token only when the receiver record
       exists for the shipment connected to this token.
    */

    const consumeToken = env.asfaar_nawa_db.prepare(`
        UPDATE receiver_tokens
        SET used_at = ?
        WHERE token = ?
          AND used_at IS NULL
          AND EXISTS (
              SELECT 1
              FROM receivers r
              WHERE r.shipment_id = receiver_tokens.shipment_id
                AND r.id = ?
          )
    `).bind(
        submittedAt,
        tokenHash,
        receiverId
    );

    /*
       Update shipment status only when:
       - receiver was inserted
       - token was consumed
       - shipment remains pending_receiver
    */

    const updateShipmentStatus = env.asfaar_nawa_db.prepare(`
        UPDATE shipments
        SET
            status = 'ready',
            updated_at = ?
        WHERE id = (
            SELECT shipment_id
            FROM receivers
            WHERE id = ?
        )
          AND status = 'pending_receiver'
          AND EXISTS (
              SELECT 1
              FROM receiver_tokens rt
              WHERE rt.shipment_id = shipments.id
                AND rt.token = ?
                AND rt.used_at IS NOT NULL
          )
    `).bind(
        submittedAt,
        receiverId,
        tokenHash
    );

    /*
       Batch execution.
       Conditional SQL protects against stale tokens
       and concurrent submissions.
    */

    const results = await env.asfaar_nawa_db.batch([
        insertReceiver,
        consumeToken,
        updateShipmentStatus
    ]);

    /*
       Verify that all three operations changed
       exactly one row.

       If the insert failed due to a constraint,
       D1 batch execution rejects the batch.
    */

    if (
        !results ||
        results.length !== 3 ||
        results[0]?.meta?.changes !== 1 ||
        results[1]?.meta?.changes !== 1 ||
        results[2]?.meta?.changes !== 1
    ) {
        return errorResponse(
            "تعذر حفظ بيانات المستلم. قد يكون الرابط مستخدماً أو لم يعد صالحاً",
            409
        );
    }

    return successResponse({
        submitted: true,
        receiverId,
        submittedAt,
        paymentValue: receiverData.payment_value,
        paymentCurrency: "EUR",
        shipmentStatus: "ready",
        message: "تم حفظ بيانات المستلم بنجاح"
    });
}

/* =========================================================
   RECEIVER ROUTER
========================================================= */

async function receiverRouter(request, env, url) {
    const method = request.method;
    const pathname = url.pathname;

    /*
       POST /api/shipments/:id/receiver-link
    */

    const linkMatch = pathname.match(
        /^\/api\/shipments\/([^/]+)\/receiver-link$/
    );

    if (linkMatch) {
        if (method !== "POST") {
            return errorResponse(
                "الطريقة غير مدعومة لهذا المسار",
                405
            );
        }

        let id;

        try {
            id = decodeURIComponent(linkMatch[1]);
        } catch {
            return errorResponse(
                "معرّف الشحنة غير صالح"
            );
        }

        if (!id) {
            return errorResponse(
                "معرّف الشحنة مطلوب"
            );
        }

        return await createReceiverLink(id, env);
    }

    /*
       GET /api/shipments/:id/receiver
    */

    const receiverMatch = pathname.match(
        /^\/api\/shipments\/([^/]+)\/receiver$/
    );

    if (receiverMatch) {
        if (method !== "GET") {
            return errorResponse(
                "الطريقة غير مدعومة لهذا المسار",
                405
            );
        }

        let id;

        try {
            id = decodeURIComponent(receiverMatch[1]);
        } catch {
            return errorResponse(
                "معرّف الشحنة غير صالح"
            );
        }

        if (!id) {
            return errorResponse(
                "معرّف الشحنة مطلوب"
            );
        }

        return await getReceiverByShipment(id, env);
    }

    /*
       GET /api/receiver-links/:token

       POST /api/receiver-links/:token/submit
    */

    const publicMatch = pathname.match(
        /^\/api\/receiver-links\/([^/]+)(\/submit)?$/
    );

    if (publicMatch) {
        let token;

        try {
            token = decodeURIComponent(publicMatch[1]);
        } catch {
            return errorResponse(
                "رمز المستلم غير صالح"
            );
        }

        if (!isValidString(token)) {
            return errorResponse(
                "رمز المستلم مطلوب"
            );
        }

        const isSubmit = Boolean(publicMatch[2]);

        if (!isSubmit && method === "GET") {
            return await validateReceiverLink(token, env);
        }

        if (isSubmit && method === "POST") {
            return await submitReceiverData(token, request, env);
        }

        return errorResponse(
            "الطريقة غير مدعومة لهذا المسار",
            405
        );
    }

    return errorResponse(
        "مسار المستلمين غير موجود",
        404
    );
}

/* =========================================================
   SHIPMENT STATUS - MANUAL CONTROL
   PATCH /api/shipments/:id/status
   Allowed manual transitions: pending_receiver -> ready -> sent
========================================================= */
async function updateShipmentStatus(id, request, env) {
    const body = await readJSON(request);
    const nextStatus = body.status;
    if (!["ready", "sent"].includes(nextStatus)) {
        return errorResponse("الحالة المطلوبة غير مسموحة عبر هذا المسار", 400);
    }

    const existing = await env.asfaar_nawa_db.prepare(`SELECT id, status FROM shipments WHERE id = ?`).bind(id).first();
    if (!existing) return errorResponse("الشحنة غير موجودة", 404);

    const allowed = (existing.status === "pending_receiver" && nextStatus === "ready")
        || (existing.status === "ready" && nextStatus === "sent");
    if (!allowed) {
        return errorResponse(`لا يمكن نقل حالة الشحنة من «${existing.status}» إلى «${nextStatus}» بهذه العملية`, 409);
    }

    const result = await env.asfaar_nawa_db.prepare(`
        UPDATE shipments SET status = ?, updated_at = ?
        WHERE id = ? AND status = ?
    `).bind(nextStatus, nowISO(), id, existing.status).run();

    if (result?.meta?.changes !== 1) return errorResponse("تغيرت حالة الشحنة أثناء تنفيذ العملية. حدّث الصفحة وحاول مجدداً", 409);
    const updated = await env.asfaar_nawa_db.prepare(`SELECT * FROM shipments WHERE id = ?`).bind(id).first();
    return successResponse(parseShipment(updated));
}

/* =========================================================
   SHIPMENTS ROUTER
========================================================= */

async function shipmentsRouter(request, env, url) {
    const method = request.method;
    const pathname = url.pathname;

    const statusMatch = pathname.match(/^\/api\/shipments\/([^/]+)\/status$/);
    if (statusMatch) {
        if (method !== "PATCH") return errorResponse("الطريقة غير مدعومة لهذا المسار", 405);
        let statusId;
        try { statusId = decodeURIComponent(statusMatch[1]); }
        catch { return errorResponse("معرّف الشحنة غير صالح"); }
        if (!statusId) return errorResponse("معرّف الشحنة مطلوب");
        return await updateShipmentStatus(statusId, request, env);
    }

    if (pathname === "/api/shipments") {
        if (method === "GET") {
            return await getShipments(request, env);
        }

        if (method === "POST") {
            return await createShipment(request, env);
        }

        return errorResponse(
            "الطريقة غير مدعومة لهذا المسار",
            405
        );
    }

    const match = pathname.match(
        /^\/api\/shipments\/([^/]+)$/
    );

    if (match) {
        let id;

        try {
            id = decodeURIComponent(match[1]);
        } catch {
            return errorResponse(
                "معرّف الشحنة غير صالح"
            );
        }

        if (!id) {
            return errorResponse(
                "معرّف الشحنة مطلوب"
            );
        }

        if (method === "GET") {
            return await getShipment(id, env);
        }

        if (method === "PUT" || method === "PATCH") {
            return await updateShipment(id, request, env);
        }

        if (method === "DELETE") {
            return await deleteShipment(id, env);
        }

        return errorResponse(
            "الطريقة غير مدعومة لهذا المسار",
            405
        );
    }

    return errorResponse(
        "المسار غير موجود",
        404
    );
}



/* =========================================================
   NAWA PRICING API
   GET /api/pricing
   PUT /api/pricing
   Uses the exact frontend settings shape.
========================================================= */

const GULF_COUNTRIES = ["الإمارات", "الكويت", "السعودية", "قطر"];
const GULF_CATEGORIES = ["oil", "food", "clothes", "soap", "honey", "ghee"];

function numberOrNull(value, field, { min = 0, allowNull = false } = {}) {
    if (value === null && allowNull) return null;
    if (typeof value === "string" && value.trim() === "" && allowNull) return null;
    const number = Number(value);
    if (!Number.isFinite(number) || number < min) {
        throw new RequestError(`قيمة ${field} غير صالحة`, 400);
    }
    return number;
}

async function getPricing(env) {
    const db = env.asfaar_nawa_db;
    const [master, syria, tiers, gulf] = await Promise.all([
        db.prepare(`SELECT * FROM pricing_settings WHERE id = 1`).first(),
        db.prepare(`SELECT country, europe_rate, syria_rate FROM pricing_syria_rates ORDER BY country`).all(),
        db.prepare(`SELECT id, country, min_weight, max_weight, extra_price FROM pricing_europe_tiers ORDER BY country, min_weight`).all(),
        db.prepare(`SELECT category, country, price FROM pricing_gulf_rates ORDER BY category, country`).all()
    ]);

    const syriaRates = {};
    for (const row of syria.results || []) {
        syriaRates[row.country] = {
            europe: Number(row.europe_rate),
            syria: Number(row.syria_rate)
        };
    }

    const europeTiers = {};
    for (const row of tiers.results || []) {
        if (!europeTiers[row.country]) europeTiers[row.country] = [];
        europeTiers[row.country].push({
            id: row.id,
            min: Number(row.min_weight),
            max: row.max_weight === null ? null : Number(row.max_weight),
            extra: Number(row.extra_price)
        });
    }

    const gulfPricing = {
        oilWeight: Number(master?.gulf_oil_weight ?? 17),
        oil: {}, food: {}, clothes: {}, soap: {}, honey: {}, ghee: {}
    };
    for (const row of gulf.results || []) {
        gulfPricing[row.category][row.country] = Number(row.price);
    }
    for (const category of GULF_CATEGORIES) {
        for (const country of GULF_COUNTRIES) {
            if (gulfPricing[category][country] === undefined) {
                gulfPricing[category][country] = null;
            }
        }
    }

    return successResponse({
        settings: {
            syriaRates,
            europeTiers,
            europeBaseRate: Number(master?.europe_base_rate ?? 7.60),
            foodFee: Number(master?.food_fee ?? 35000),
            eurUsd: master?.eur_usd === null || master?.eur_usd === undefined ? null : Number(master.eur_usd),
            usdSyp: master?.usd_syp === null || master?.usd_syp === undefined ? null : Number(master.usd_syp),
            gulfPricing
        }
    });
}

async function savePricing(request, env) {
    const body = await readJSON(request);
    const settings = body.settings && typeof body.settings === "object"
        ? body.settings
        : body;

    const db = env.asfaar_nawa_db;
    const europeBaseRate = numberOrNull(settings.europeBaseRate, "سعر أوروبا الأساسي");
    const foodFee = numberOrNull(settings.foodFee, "رسم تغليف الغذائيات");
    const eurUsd = numberOrNull(settings.eurUsd, "سعر صرف اليورو والدولار", { min: 0.0000001, allowNull: true });
    const usdSyp = numberOrNull(settings.usdSyp, "سعر صرف الدولار والليرة", { min: 0.0000001, allowNull: true });
    const gulf = settings.gulfPricing;
    if (!gulf || typeof gulf !== "object" || Array.isArray(gulf)) {
        throw new RequestError("بيانات أسعار الخليج غير موجودة", 400);
    }
    const oilWeight = numberOrNull(gulf.oilWeight, "وزن تنكة الزيت", { min: 0.0000001 });

    const statements = [
        db.prepare(`
            UPDATE pricing_settings
            SET europe_base_rate = ?, food_fee = ?, eur_usd = ?, usd_syp = ?,
                gulf_oil_weight = ?, updated_at = ?
            WHERE id = 1
        `).bind(europeBaseRate, foodFee, eurUsd, usdSyp, oilWeight, nowISO()),

        db.prepare(`DELETE FROM pricing_syria_rates`),
        db.prepare(`DELETE FROM pricing_europe_tiers`),
        db.prepare(`DELETE FROM pricing_gulf_rates`)
    ];

    const syriaRates = settings.syriaRates || {};
    if (typeof syriaRates !== "object" || Array.isArray(syriaRates)) {
        throw new RequestError("جدول أسعار سوريا غير صالح", 400);
    }
    for (const [country, rate] of Object.entries(syriaRates)) {
        if (!isValidString(country) || !rate || typeof rate !== "object") {
            throw new RequestError("يوجد سجل غير صالح في أسعار سوريا", 400);
        }
        const europe = numberOrNull(rate.europe, `سعر أوروبا في ${country}`);
        const syria = numberOrNull(rate.syria, `سعر سوريا في ${country}`, { min: 0.0000001 });
        statements.push(db.prepare(`
            INSERT INTO pricing_syria_rates (id, country, europe_rate, syria_rate, updated_at)
            VALUES (?, ?, ?, ?, ?)
        `).bind(generateId(), country.trim(), europe, syria, nowISO()));
    }

    const europeTiers = settings.europeTiers || {};
    if (typeof europeTiers !== "object" || Array.isArray(europeTiers)) {
        throw new RequestError("جدول شرائح أوروبا غير صالح", 400);
    }
    for (const [country, list] of Object.entries(europeTiers)) {
        if (!isValidString(country) || !Array.isArray(list)) {
            throw new RequestError("يوجد سجل غير صالح في شرائح أوروبا", 400);
        }
        for (const tier of list) {
            const min = numberOrNull(tier.min, "الحد الأدنى للوزن", { min: 0.0000001 });
            const max = tier.max === null || tier.max === "" || tier.max === undefined
                ? null
                : numberOrNull(tier.max, "الحد الأعلى للوزن", { min: 0.0000001 });
            const extra = numberOrNull(tier.extra, "الزيادة السعرية");
            if (max !== null && max < min) {
                throw new RequestError(`الحد الأعلى أقل من الحد الأدنى في ${country}`, 400);
            }
            statements.push(db.prepare(`
                INSERT INTO pricing_europe_tiers
                    (id, country, min_weight, max_weight, extra_price, created_at)
                VALUES (?, ?, ?, ?, ?, ?)
            `).bind(
                tier.id && isValidString(tier.id) ? tier.id : generateId(),
                country.trim(),
                min,
                max,
                extra,
                nowISO()
            ));
        }
    }

    const gulfCurrency = category => category === "soap" ? "AED" : "USD";
    const gulfUnit = category => category === "oil" ? "تنكة" : category === "soap" ? "قطعة" : "كغ";
    for (const category of GULF_CATEGORIES) {
        const values = gulf[category] || {};
        if (typeof values !== "object" || Array.isArray(values)) {
            throw new RequestError(`جدول ${category} غير صالح`, 400);
        }
        for (const country of GULF_COUNTRIES) {
            const raw = values[country];
            if (raw === null || raw === undefined || raw === "") continue;
            const price = numberOrNull(raw, `سعر ${category} في ${country}`, { min: 0.0000001 });
            statements.push(db.prepare(`
                INSERT INTO pricing_gulf_rates
                    (id, category, country, price, currency, unit, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?)
            `).bind(generateId(), category, country, price, gulfCurrency(category), gulfUnit(category), nowISO()));
        }
    }

    // D1 batch is transactional: either all pricing tables update, or none do.
    await db.batch(statements);
    return await getPricing(env);
}


/* =========================================================
   PROFIT SHARE API
   GET /api/profit-shares
   PUT /api/profit-shares
   API accepts percentages; D1 stores basis points.
========================================================= */

async function getProfitShares(env) {
    const row = await env.asfaar_nawa_db.prepare(`
        SELECT branch_share_bp, developer_share_bp, owner_share_bp, updated_at
        FROM profit_share_settings
        WHERE id = 1
    `).first();

    if (!row) {
        return successResponse({ configured: false, shares: null });
    }

    return successResponse({
        configured: true,
        shares: {
            branchPercent: row.branch_share_bp / 100,
            developerPercent: row.developer_share_bp / 100,
            ownerPercent: row.owner_share_bp / 100,
            updatedAt: row.updated_at
        }
    });
}

async function saveProfitShares(request, env) {
    const body = await readJSON(request);
    const shares = body.shares && typeof body.shares === "object" ? body.shares : body;

    const branch = numberOrNull(shares.branchPercent, "نسبة الفرع");
    const developer = numberOrNull(shares.developerPercent, "نسبة المطور");
    const owner = numberOrNull(shares.ownerPercent, "نسبة المالك");

    for (const [label, value] of [["الفرع", branch], ["المطور", developer], ["المالك", owner]]) {
        if (value > 100) throw new RequestError(`نسبة ${label} لا يمكن أن تتجاوز 100%`, 400);
        if (Math.round(value * 100) !== value * 100) {
            throw new RequestError(`نسبة ${label} يجب ألا تتجاوز منزلتين عشريتين`, 400);
        }
    }

    const totalBp = Math.round(branch * 100) + Math.round(developer * 100) + Math.round(owner * 100);
    if (totalBp !== 10000) {
        throw new RequestError(`مجموع النسب يجب أن يساوي 100%، والمجموع الحالي ${((branch + developer + owner)).toFixed(2)}%`, 400);
    }

    await env.asfaar_nawa_db.prepare(`
        INSERT INTO profit_share_settings
            (id, branch_share_bp, developer_share_bp, owner_share_bp, updated_at)
        VALUES (1, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
            branch_share_bp = excluded.branch_share_bp,
            developer_share_bp = excluded.developer_share_bp,
            owner_share_bp = excluded.owner_share_bp,
            updated_at = excluded.updated_at
    `).bind(Math.round(branch * 100), Math.round(developer * 100), Math.round(owner * 100), nowISO()).run();

    return await getProfitShares(env);
}



/* =========================================================
   NAWA MONTHLY FINANCIAL CYCLES
   Month membership is based only on shipments.created_at.
   All amounts are normalized to EUR, matching shipment.totalEuro.
========================================================= */

function validMonthKey(value) {
    return typeof value === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(value);
}

function monthBounds(month) {
    if (!validMonthKey(month)) throw new RequestError("الشهر يجب أن يكون بصيغة YYYY-MM", 400);
    const [year, monthNumber] = month.split("-").map(Number);
    // Branch accounting calendar: Asia/Damascus (UTC+03:00).
    const start = new Date(`${month}-01T00:00:00+03:00`).toISOString();
    const nextYear = monthNumber === 12 ? year + 1 : year;
    const nextMonth = monthNumber === 12 ? 1 : monthNumber + 1;
    const nextMonthKey = `${nextYear}-${String(nextMonth).padStart(2, "0")}`;
    const next = new Date(`${nextMonthKey}-01T00:00:00+03:00`).toISOString();
    const lastDay = new Date(Date.UTC(nextYear, nextMonth - 1, 0)).getUTCDate();
    return { start, startDate: `${month}-01`, end: `${month}-${String(lastDay).padStart(2, "0")}`, next };
}

function financeNumber(value, label) {
    const number = Number(value ?? 0);
    if (!Number.isFinite(number) || number < 0 || number > 1000000000000) {
        throw new RequestError(`${label} يجب أن يكون رقماً موجباً أو صفراً`, 400);
    }
    return Math.round(number * 100) / 100;
}

async function ensureFinancialCycle(env, month) {
    const bounds = monthBounds(month);
    await env.asfaar_nawa_db.prepare(`
        INSERT OR IGNORE INTO monthly_financial_cycles
            (id, period_month, period_start, period_end, status, created_at, updated_at)
        VALUES (?, ?, ?, ?, 'draft', ?, ?)
    `).bind(generateId(), month, bounds.startDate, bounds.end, nowISO(), nowISO()).run();
    return await env.asfaar_nawa_db.prepare(`
        SELECT * FROM monthly_financial_cycles WHERE period_month = ?
    `).bind(month).first();
}

function shipmentFinanceView(row) {
    let data = {};
    try { data = JSON.parse(row.shipment_data || "{}"); } catch { data = {}; }
    const total = Math.max(0, Number(data.totalEuro) || 0);
    const collected = Math.max(0, Number(data.actualPaid) || 0);
    const capital = Math.max(0, Number(row.capital_eur) || 0);
    const expenses = Math.max(0, Number(row.expenses_eur) || 0);
    const cancelled = row.status === "cancelled";
    const collectedEur = cancelled ? 0 : Math.min(collected, total);
    return {
        id: row.id,
        shipmentNumber: row.shipment_number,
        country: row.country,
        status: row.status,
        createdAt: row.created_at,
        shipmentCategory: row.shipment_category,
        totalEur: cancelled ? 0 : total,
        collectedEur,
        outstandingEur: cancelled ? 0 : Math.max(0, total - collectedEur),
        capitalEur: capital,
        expensesEur: expenses,
        netProfitEur: cancelled ? 0 : collectedEur - capital - expenses,
        cancelled
    };
}

async function getFinancialCycle(env, month) {
    const cycle = await ensureFinancialCycle(env, month);
    const bounds = monthBounds(month);
    const [shipmentRows, shareSettings, savedShares] = await Promise.all([
        env.asfaar_nawa_db.prepare(`
            SELECT s.id, s.shipment_number, s.country, s.status, s.created_at,
                   s.shipment_category, s.shipment_data,
                   COALESCE(f.capital_eur, 0) AS capital_eur,
                   COALESCE(f.expenses_eur, 0) AS expenses_eur
            FROM shipments s
            LEFT JOIN shipment_financials f ON f.shipment_id = s.id
            WHERE s.created_at >= ? AND s.created_at < ?
            ORDER BY s.created_at ASC, s.shipment_number ASC
        `).bind(bounds.start, bounds.next).all(),
        env.asfaar_nawa_db.prepare(`
            SELECT branch_share_bp, developer_share_bp, owner_share_bp
            FROM profit_share_settings WHERE id = 1
        `).first(),
        env.asfaar_nawa_db.prepare(`
            SELECT beneficiary, share_bp, amount_eur
            FROM monthly_financial_cycle_shares WHERE cycle_id = ?
        `).bind(cycle.id).all()
    ]);

    let shipments = (shipmentRows.results || []).map(shipmentFinanceView);
    if (cycle.status === "closed") {
        const snapshots = await env.asfaar_nawa_db.prepare(`
            SELECT * FROM monthly_financial_cycle_shipments
            WHERE cycle_id = ? ORDER BY created_at ASC, shipment_number ASC
        `).bind(cycle.id).all();
        shipments = (snapshots.results || []).map(row => ({
            id: row.shipment_id,
            shipmentNumber: row.shipment_number,
            country: row.country,
            status: row.status,
            createdAt: row.created_at,
            totalEur: row.sales_total_eur,
            collectedEur: row.collected_total_eur,
            outstandingEur: row.outstanding_total_eur,
            capitalEur: row.capital_eur,
            expensesEur: row.expenses_eur,
            netProfitEur: row.net_profit_eur,
            cancelled: Boolean(row.cancelled)
        }));
    }
    const active = shipments.filter(item => !item.cancelled);
    const sum = (items, key) => items.reduce((total, item) => total + item[key], 0);
    const generalExpenses = Number(cycle.general_expenses_eur) || 0;
    const sales = cycle.status === "closed" ? Number(cycle.sales_total_eur) || 0 : sum(active, "totalEur");
    const collected = cycle.status === "closed" ? Number(cycle.collected_total_eur) || 0 : sum(active, "collectedEur");
    const outstanding = cycle.status === "closed" ? Number(cycle.outstanding_total_eur) || 0 : sum(active, "outstandingEur");
    const capital = cycle.status === "closed" ? Number(cycle.capital_total_eur) || 0 : sum(active, "capitalEur");
    const shipmentExpenses = cycle.status === "closed"
        ? Math.max(0, (Number(cycle.expenses_total_eur) || 0) - generalExpenses)
        : sum(active, "expensesEur");
    const totalExpenses = cycle.status === "closed" ? Number(cycle.expenses_total_eur) || 0 : shipmentExpenses + generalExpenses;
    const netProfit = cycle.status === "closed" ? Number(cycle.net_profit_eur) || 0 : collected - capital - totalExpenses;

    const currentShares = shareSettings ? {
        branchPercent: shareSettings.branch_share_bp / 100,
        developerPercent: shareSettings.developer_share_bp / 100,
        ownerPercent: shareSettings.owner_share_bp / 100
    } : null;
    const savedShareRows = savedShares.results || [];
    const shares = cycle.status === "closed"
        ? savedShareRows.map(row => ({ beneficiary: row.beneficiary, percent: row.share_bp / 100, amountEur: row.amount_eur }))
        : (currentShares ? [
            { beneficiary: "branch", percent: currentShares.branchPercent, amountEur: Math.max(0, netProfit) * currentShares.branchPercent / 100 },
            { beneficiary: "developer", percent: currentShares.developerPercent, amountEur: Math.max(0, netProfit) * currentShares.developerPercent / 100 },
            { beneficiary: "owner", percent: currentShares.ownerPercent, amountEur: Math.max(0, netProfit) * currentShares.ownerPercent / 100 }
        ] : []);

    return successResponse({
        cycle: {
            id: cycle.id,
            month,
            periodStart: cycle.period_start,
            periodEnd: cycle.period_end,
            status: cycle.status,
            closedAt: cycle.closed_at,
            generalExpensesEur: generalExpenses,
            notes: cycle.notes || ""
        },
        summary: {
            shipmentCount: shipments.length,
            activeShipmentCount: active.length,
            cancelledShipmentCount: shipments.length - active.length,
            salesTotalEur: sales,
            collectedTotalEur: collected,
            outstandingTotalEur: outstanding,
            capitalTotalEur: capital,
            shipmentExpensesEur: shipmentExpenses,
            generalExpensesEur: generalExpenses,
            expensesTotalEur: totalExpenses,
            netProfitEur: netProfit,
            distributableProfitEur: Math.max(0, netProfit)
        },
        shareSettings: currentShares,
        shares,
        shipments
    });
}

async function getFinancialCycleHistory(env, url) {
    const requestedLimit = Number(url.searchParams.get("limit")) || 36;
    const limit = Math.min(Math.max(Math.trunc(requestedLimit), 1), 60);
    const rows = await env.asfaar_nawa_db.prepare(`
        SELECT period_month
        FROM monthly_financial_cycles
        ORDER BY period_month DESC
        LIMIT ?
    `).bind(limit).all();

    const cycles = await Promise.all((rows.results || []).map(async row => {
        const response = await getFinancialCycle(env, row.period_month);
        const payload = await response.json();
        if (!response.ok || payload?.success === false) {
            throw new Error(payload?.error?.message || "تعذر تحميل إحدى الدورات السابقة");
        }
        const report = payload.data;
        return {
            month: report.cycle.month,
            status: report.cycle.status,
            closedAt: report.cycle.closedAt,
            shipmentCount: report.summary.shipmentCount,
            cancelledShipmentCount: report.summary.cancelledShipmentCount,
            salesTotalEur: report.summary.salesTotalEur,
            collectedTotalEur: report.summary.collectedTotalEur,
            outstandingTotalEur: report.summary.outstandingTotalEur,
            capitalTotalEur: report.summary.capitalTotalEur,
            expensesTotalEur: report.summary.expensesTotalEur,
            netProfitEur: report.summary.netProfitEur
        };
    }));

    return successResponse({ cycles });
}

async function updateFinancialCycle(month, request, env) {
    const cycle = await ensureFinancialCycle(env, month);
    if (cycle.status === "closed") throw new RequestError("هذه الدورة مغلقة ولا يمكن تعديلها", 409);
    const body = await readJSON(request);
    const generalExpenses = financeNumber(body.generalExpensesEur, "مصاريف الدورة");
    const notes = typeof body.notes === "string" ? body.notes.trim().slice(0, 2000) : (cycle.notes || "");
    await env.asfaar_nawa_db.prepare(`
        UPDATE monthly_financial_cycles
        SET general_expenses_eur = ?, notes = ?, updated_at = ?
        WHERE id = ? AND status = 'draft'
    `).bind(generalExpenses, notes, nowISO(), cycle.id).run();
    return await getFinancialCycle(env, month);
}

async function updateShipmentFinancials(month, shipmentId, request, env) {
    const cycle = await ensureFinancialCycle(env, month);
    if (cycle.status === "closed") throw new RequestError("هذه الدورة مغلقة ولا يمكن تعديل تكاليف شحناتها", 409);
    const bounds = monthBounds(month);
    const shipment = await env.asfaar_nawa_db.prepare(`
        SELECT id, created_at FROM shipments WHERE id = ?
    `).bind(shipmentId).first();
    if (!shipment) return errorResponse("الشحنة غير موجودة", 404);
    if (shipment.created_at < bounds.start || shipment.created_at >= bounds.next) {
        throw new RequestError("الشحنة لا تنتمي إلى هذه الدورة الشهرية", 400);
    }
    const body = await readJSON(request);
    const capital = financeNumber(body.capitalEur, "رأس مال الشحنة");
    const expenses = financeNumber(body.expensesEur, "مصاريف الشحنة");
    const notes = typeof body.notes === "string" ? body.notes.trim().slice(0, 1000) : "";
    await env.asfaar_nawa_db.prepare(`
        INSERT INTO shipment_financials
            (shipment_id, capital_eur, expenses_eur, notes, updated_at)
        VALUES (?, ?, ?, ?, ?)
        ON CONFLICT(shipment_id) DO UPDATE SET
            capital_eur = excluded.capital_eur,
            expenses_eur = excluded.expenses_eur,
            notes = excluded.notes,
            updated_at = excluded.updated_at
    `).bind(shipmentId, capital, expenses, notes, nowISO()).run();
    return await getFinancialCycle(env, month);
}

async function closeFinancialCycle(month, request, env) {
    const cycle = await ensureFinancialCycle(env, month);
    if (cycle.status === "closed") throw new RequestError("الدورة مغلقة مسبقاً", 409);
    const reportResponse = await getFinancialCycle(env, month);
    const report = (await reportResponse.json()).data;
    if (!report.shareSettings) throw new RequestError("يجب ضبط نسب توزيع الأرباح الثلاث أولاً من تبويب إدارة النسب", 409);
    const shares = [
        { beneficiary: "branch", bp: Math.round(report.shareSettings.branchPercent * 100) },
        { beneficiary: "developer", bp: Math.round(report.shareSettings.developerPercent * 100) },
        { beneficiary: "owner", bp: Math.round(report.shareSettings.ownerPercent * 100) }
    ];
    if (shares.reduce((total, item) => total + item.bp, 0) !== 10000) {
        throw new RequestError("مجموع نسب التوزيع الحالية لا يساوي 100%", 409);
    }
    const statements = [env.asfaar_nawa_db.prepare(`
        UPDATE monthly_financial_cycles
        SET status = 'closed', sales_total_eur = ?, collected_total_eur = ?,
            outstanding_total_eur = ?, capital_total_eur = ?, expenses_total_eur = ?,
            net_profit_eur = ?, closed_at = ?, updated_at = ?
        WHERE id = ? AND status = 'draft'
    `).bind(
        report.summary.salesTotalEur,
        report.summary.collectedTotalEur,
        report.summary.outstandingTotalEur,
        report.summary.capitalTotalEur,
        report.summary.expensesTotalEur,
        report.summary.netProfitEur,
        nowISO(), nowISO(), cycle.id
    )];
    for (const shipment of report.shipments) {
        statements.push(env.asfaar_nawa_db.prepare(`
            INSERT INTO monthly_financial_cycle_shipments
                (id, cycle_id, shipment_id, shipment_number, country, status, created_at,
                 sales_total_eur, collected_total_eur, outstanding_total_eur,
                 capital_eur, expenses_eur, net_profit_eur, cancelled)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).bind(
            generateId(), cycle.id, shipment.id, shipment.shipmentNumber, shipment.country,
            shipment.status, shipment.createdAt, shipment.totalEur, shipment.collectedEur,
            shipment.outstandingEur, shipment.capitalEur, shipment.expensesEur,
            shipment.netProfitEur, shipment.cancelled ? 1 : 0
        ));
    }
    for (const share of shares) {
        const amount = Math.max(0, report.summary.netProfitEur) * share.bp / 10000;
        statements.push(env.asfaar_nawa_db.prepare(`
            INSERT INTO monthly_financial_cycle_shares
                (id, cycle_id, beneficiary, share_bp, amount_eur)
            VALUES (?, ?, ?, ?, ?)
        `).bind(generateId(), cycle.id, share.beneficiary, share.bp, amount));
    }
    await env.asfaar_nawa_db.batch(statements);
    return await getFinancialCycle(env, month);
}

async function financialCycleRouter(request, env, url) {
    const configuredToken = env.FINANCE_ADMIN_TOKEN;
    if (!configuredToken) {
        return errorResponse("لم يتم إعداد مفتاح حماية المحاسبة على الخادم. أضف FINANCE_ADMIN_TOKEN أولاً.", 503);
    }
    const suppliedToken = (request.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
    if (!suppliedToken || suppliedToken !== configuredToken) {
        return errorResponse("غير مصرح بالوصول إلى الحسابات المالية. أدخل مفتاح الإدارة الصحيح.", 401);
    }
    const path = url.pathname;
    const method = request.method;
    if (path === "/api/financial-cycles/history" && method === "GET") {
        return await getFinancialCycleHistory(env, url);
    }
    if (path === "/api/financial-cycles" && method === "GET") {
        const month = url.searchParams.get("month");
        return await getFinancialCycle(env, month);
    }
    const shipmentMatch = path.match(/^\/api\/financial-cycles\/(\d{4}-(?:0[1-9]|1[0-2]))\/shipments\/([^/]+)$/);
    if (shipmentMatch && method === "PUT") {
        return await updateShipmentFinancials(shipmentMatch[1], decodeURIComponent(shipmentMatch[2]), request, env);
    }
    const closeMatch = path.match(/^\/api\/financial-cycles\/(\d{4}-(?:0[1-9]|1[0-2]))\/close$/);
    if (closeMatch && method === "POST") {
        return await closeFinancialCycle(closeMatch[1], request, env);
    }
    const monthMatch = path.match(/^\/api\/financial-cycles\/(\d{4}-(?:0[1-9]|1[0-2]))$/);
    if (monthMatch && (method === "GET" || method === "PUT")) {
        return method === "GET"
            ? await getFinancialCycle(env, monthMatch[1])
            : await updateFinancialCycle(monthMatch[1], request, env);
    }
    return errorResponse("الطريقة أو المسار غير مدعوم للدورة المالية", 405);
}


/* =========================================================
   TRIPS API
   GET/POST /api/trips
   GET/PUT/DELETE /api/trips/:id
   POST /api/trips/:id/shipments { shipmentId }
   DELETE /api/trips/:id/shipments/:shipmentId
========================================================= */

function parseTrip(row, shipments = []) {
    return row ? {
        id: row.id,
        tripName: row.trip_name,
        createdAt: row.created_at,
        exportedAt: row.exported_at,
        notes: row.notes,
        shipments
    } : null;
}

async function getTrips(env) {
    const db = env.asfaar_nawa_db;
    const trips = await db.prepare(`SELECT * FROM trips ORDER BY created_at DESC`).all();
    const output = [];
    for (const trip of trips.results || []) {
        const linked = await db.prepare(`
            SELECT s.*
            FROM shipments s
            INNER JOIN trip_shipments ts ON ts.shipment_id = s.id
            WHERE ts.trip_id = ?
            ORDER BY ts.added_at DESC
        `).bind(trip.id).all();
        output.push(parseTrip(trip, (linked.results || []).map(parseShipment)));
    }
    return successResponse({ trips: output });
}

async function tripRouter(request, env, url) {
    const method = request.method;
    const path = url.pathname;
    const db = env.asfaar_nawa_db;

    if (path === "/api/trips") {
        if (method === "GET") return await getTrips(env);
        if (method === "POST") {
            const body = await readJSON(request);
            if (!isValidString(body.tripName)) throw new RequestError("اسم الرحلة مطلوب", 400);
            const id = isValidString(body.id) ? body.id.trim() : generateId();
            await db.prepare(`
                INSERT INTO trips (id, trip_name, created_at, exported_at, notes)
                VALUES (?, ?, ?, ?, ?)
            `).bind(id, body.tripName.trim(), nowISO(), body.exportedAt || null,
                typeof body.notes === "string" ? body.notes : null).run();
            const row = await db.prepare(`SELECT * FROM trips WHERE id = ?`).bind(id).first();
            return successResponse(parseTrip(row), 201);
        }
        return errorResponse("الطريقة غير مدعومة لهذا المسار", 405);
    }

    const assignmentMatch = path.match(/^\/api\/trips\/([^/]+)\/shipments$/);
    if (assignmentMatch) {
        const tripId = decodeURIComponent(assignmentMatch[1]);
        if (method !== "POST") return errorResponse("الطريقة غير مدعومة لهذا المسار", 405);
        const body = await readJSON(request);
        if (!isValidString(body.shipmentId)) throw new RequestError("معرّف الشحنة مطلوب", 400);
        const trip = await db.prepare(`SELECT id FROM trips WHERE id = ?`).bind(tripId).first();
        if (!trip) return errorResponse("الرحلة غير موجودة", 404);
        const shipment = await db.prepare(`SELECT id FROM shipments WHERE id = ?`).bind(body.shipmentId).first();
        if (!shipment) return errorResponse("الشحنة غير موجودة", 404);
        await db.prepare(`
            INSERT OR IGNORE INTO trip_shipments (trip_id, shipment_id, added_at)
            VALUES (?, ?, ?)
        `).bind(tripId, body.shipmentId, nowISO()).run();
        return successResponse({ tripId, shipmentId: body.shipmentId, assigned: true });
    }

    const unlinkMatch = path.match(/^\/api\/trips\/([^/]+)\/shipments\/([^/]+)$/);
    if (unlinkMatch) {
        if (method !== "DELETE") return errorResponse("الطريقة غير مدعومة لهذا المسار", 405);
        const tripId = decodeURIComponent(unlinkMatch[1]);
        const shipmentId = decodeURIComponent(unlinkMatch[2]);
        const result = await db.prepare(`
            DELETE FROM trip_shipments WHERE trip_id = ? AND shipment_id = ?
        `).bind(tripId, shipmentId).run();
        return successResponse({ tripId, shipmentId, removed: result?.meta?.changes === 1 });
    }

    const match = path.match(/^\/api\/trips\/([^/]+)$/);
    if (!match) return errorResponse("مسار الرحلات غير موجود", 404);
    const id = decodeURIComponent(match[1]);

    if (method === "GET") {
        const trip = await db.prepare(`SELECT * FROM trips WHERE id = ?`).bind(id).first();
        if (!trip) return errorResponse("الرحلة غير موجودة", 404);
        const linked = await db.prepare(`
            SELECT s.* FROM shipments s
            INNER JOIN trip_shipments ts ON ts.shipment_id = s.id
            WHERE ts.trip_id = ? ORDER BY ts.added_at DESC
        `).bind(id).all();
        return successResponse(parseTrip(trip, (linked.results || []).map(parseShipment)));
    }

    if (method === "PUT" || method === "PATCH") {
        const body = await readJSON(request);
        const existing = await db.prepare(`SELECT * FROM trips WHERE id = ?`).bind(id).first();
        if (!existing) return errorResponse("الرحلة غير موجودة", 404);
        const name = body.tripName === undefined ? existing.trip_name : body.tripName;
        if (!isValidString(name)) throw new RequestError("اسم الرحلة غير صالح", 400);
        await db.prepare(`
            UPDATE trips SET trip_name = ?, exported_at = ?, notes = ? WHERE id = ?
        `).bind(name.trim(),
            body.exportedAt === undefined ? existing.exported_at : body.exportedAt,
            body.notes === undefined ? existing.notes : body.notes,
            id).run();
        const updated = await db.prepare(`SELECT * FROM trips WHERE id = ?`).bind(id).first();
        return successResponse(parseTrip(updated));
    }

    if (method === "DELETE") {
        const result = await db.prepare(`DELETE FROM trips WHERE id = ?`).bind(id).run();
        return successResponse({ id, deleted: result?.meta?.changes === 1 });
    }

    return errorResponse("الطريقة غير مدعومة لهذا المسار", 405);
}


/* =========================================================
   NAWA EXTENSION ROUTER
========================================================= */

async function nawaRouter(request, env, url) {
    const path = url.pathname;
    const method = request.method;

    if (path === "/api/pricing") {
        if (method === "GET") return await getPricing(env);
        if (method === "PUT" || method === "POST") return await savePricing(request, env);
        return errorResponse("الطريقة غير مدعومة لهذا المسار", 405);
    }

    if (path === "/api/profit-shares") {
        if (method === "GET") return await getProfitShares(env);
        if (method === "PUT" || method === "POST") return await saveProfitShares(request, env);
        return errorResponse("الطريقة غير مدعومة لهذا المسار", 405);
    }

    if (path === "/api/financial-cycles" || path.startsWith("/api/financial-cycles/")) {
        return await financialCycleRouter(request, env, url);
    }

    if (path === "/api/trips" || path.startsWith("/api/trips/")) {
        return await tripRouter(request, env, url);
    }

    return null;
}


/* =========================================================
   MAIN ROUTER
========================================================= */

export default {
    async fetch(request, env) {
        const url = new URL(request.url);

        if (!env.asfaar_nawa_db) {
            return errorResponse("قاعدة بيانات نوى غير مربوطة بالـ Worker", 500);
        }

        // CORS preflight
        if (request.method === "OPTIONS") {
            return new Response(null, {
                status: 204,
                headers: corsHeaders()
            });
        }

        try {
            // API HOME
            if (url.pathname === "/") {
                return successResponse({
                    service: "ASFAAR NAWA API",
                    message: "ASFAAR NAWA SHIPPING API is running",
                    version: API_VERSION,
                    database: "D1",

                    endpoints: [
                        "GET /health/db",

                        "GET /api/shipments",
                        "GET /api/shipments/:id",
                        "POST /api/shipments",
                        "PUT /api/shipments/:id",
                        "PATCH /api/shipments/:id",
                        "PATCH /api/shipments/:id/status",
                        "DELETE /api/shipments/:id",

                        "POST /api/shipments/:id/receiver-link",
                        "GET /api/shipments/:id/receiver",

                        "GET /api/receiver-links/:token",
                        "POST /api/receiver-links/:token/submit",
                        "GET /api/pricing",
                        "PUT /api/pricing",
                        "GET /api/profit-shares",
                        "PUT /api/profit-shares",
                        "GET /api/financial-cycles?month=YYYY-MM",
                        "PUT /api/financial-cycles/:month",
                        "PUT /api/financial-cycles/:month/shipments/:id",
                        "POST /api/financial-cycles/:month/close",
                        "GET /api/trips",
                        "POST /api/trips",
                        "GET /api/trips/:id",
                        "PUT /api/trips/:id",
                        "DELETE /api/trips/:id",
                        "POST /api/trips/:id/shipments",
                        "DELETE /api/trips/:id/shipments/:shipmentId"
                    ],

                    shipmentStatuses: SHIPMENT_STATUSES,

                    receiverModule: {
                        enabled: true,
                        tokenStorage: "SHA-256",
                        expiresAutomatically: false,
                        paymentCurrency: "EUR",
                        paymentValueMinimum: 0,
                        zeroPaymentAllowed: true
                    }
                });
            }

            // DATABASE HEALTH CHECK
            if (url.pathname === "/health/db") {
                return await healthCheck(env);
            }

            // RECEIVER ROUTES
            if (
                url.pathname.startsWith(
                    "/api/shipments/"
                ) &&
                (
                    url.pathname.endsWith("/receiver") ||
                    url.pathname.endsWith("/receiver-link")
                )
            ) {
                return await receiverRouter(
                    request,
                    env,
                    url
                );
            }

            if (
                url.pathname.startsWith(
                    "/api/receiver-links/"
                )
            ) {
                return await receiverRouter(
                    request,
                    env,
                    url
                );
            }

            // NAWA PRICING / PROFIT SHARES / TRIPS
            if (
                url.pathname === "/api/pricing" ||
                url.pathname === "/api/profit-shares" ||
                url.pathname === "/api/financial-cycles" ||
                url.pathname.startsWith("/api/financial-cycles/") ||
                url.pathname === "/api/trips" ||
                url.pathname.startsWith("/api/trips/")
            ) {
                const nawaResponse = await nawaRouter(request, env, url);
                if (nawaResponse) return nawaResponse;
            }

            // SHIPMENTS ROUTES
            if (
                url.pathname === "/api/shipments" ||
                url.pathname.startsWith(
                    "/api/shipments/"
                )
            ) {
                return await shipmentsRouter(
                    request,
                    env,
                    url
                );
            }

            return errorResponse(
                "المسار غير موجود",
                404
            );

        } catch (error) {
            return handleError(error);
        }
    }
};