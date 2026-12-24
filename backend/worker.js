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
        SELECT shipment_id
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
            token_hash,
            expires_at,
            used_at,
            revoked_at,
            created_at
        )
        SELECT
            ?,
            s.id,
            ?,
            NULL,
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
            token_hash = excluded.token_hash,
            expires_at = NULL,
            used_at = NULL,
            revoked_at = NULL,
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
            id: receiver.shipment_id,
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
            rt.revoked_at,
            rt.expires_at,
            s.status
        FROM receiver_tokens rt
        JOIN shipments s
          ON s.id = rt.shipment_id
        WHERE rt.token_hash = ?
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

    if (row.revoked_at) {
        return errorResponse(
            "تم إلغاء رابط المستلم. اطلب رابطاً جديداً",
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
        SELECT shipment_id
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

    /*
       Nawa D1 schema:
       - receiver_tokens stores token_hash, never the raw token.
       - receivers uses shipment_id as its primary key and has no id column.
       - The three statements run in one transactional D1 batch.
    */

    const insertReceiver = env.asfaar_nawa_db.prepare(`
        INSERT INTO receivers (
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
        WHERE rt.token_hash = ?
          AND rt.used_at IS NULL
          AND rt.revoked_at IS NULL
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

    const consumeToken = env.asfaar_nawa_db.prepare(`
        UPDATE receiver_tokens
        SET used_at = ?
        WHERE token_hash = ?
          AND used_at IS NULL
          AND revoked_at IS NULL
          AND EXISTS (
              SELECT 1
              FROM receivers r
              WHERE r.shipment_id = receiver_tokens.shipment_id
          )
    `).bind(
        submittedAt,
        tokenHash
    );

    const updateShipmentStatus = env.asfaar_nawa_db.prepare(`
        UPDATE shipments
        SET
            status = 'ready',
            updated_at = ?
        WHERE id = (
            SELECT shipment_id
            FROM receiver_tokens
            WHERE token_hash = ?
              AND used_at IS NOT NULL
        )
          AND status = 'pending_receiver'
          AND EXISTS (
              SELECT 1
              FROM receivers r
              WHERE r.shipment_id = shipments.id
          )
    `).bind(
        submittedAt,
        tokenHash
    );

    const results = await env.asfaar_nawa_db.batch([
        insertReceiver,
        consumeToken,
        updateShipmentStatus
    ]);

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

    const receiverRow = await env.asfaar_nawa_db.prepare(`
        SELECT shipment_id
        FROM receiver_tokens
        WHERE token_hash = ?
        LIMIT 1
    `).bind(tokenHash).first();

    return successResponse({
        submitted: true,
        shipmentId: receiverRow?.shipment_id || null,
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
    return successResponse({
        configured: true,
        shares: { branchPercent: 50, developerPercent: 15, ownerPercent: 35, fixed: true }
    });
}

async function saveProfitShares(request, env) {
    throw new RequestError("نسب توزيع الأرباح ثابتة: الفرع 50%، المطور 15%، المركز 35%، ولا يمكن تعديلها من API.", 409);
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

    const currentShares = {
        branchPercent: 50,
        developerPercent: 15,
        ownerPercent: 35
    };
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
        throw new RequestError(
            "تم إيقاف مسار الإغلاق القديم لحماية الدورة من الإغلاق دون حفظ التقسيم المحاسبي. استخدم مسار /api/financial-reports/:month/close.",
            409
        );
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
   SPLIT FINANCIAL REPORTS (OFFICE / EUROPE COD)
   New tables are created by the accompanying migration SQL.
   Existing monthly cycle snapshots remain untouched.
========================================================= */

const NAWA_FIXED_PROFIT_SHARES = Object.freeze({ branch: 50, developer: 15, owner: 35 });

function financePaymentType(shipmentData) {
    return shipmentData?.paymentMethod === "cod" ? "cod" : "office";
}

function financeLocalMonth(dateValue = new Date()) {
    const date = new Date(dateValue);
    const local = new Date(date.getTime() + 3 * 60 * 60 * 1000);
    return `${local.getUTCFullYear()}-${String(local.getUTCMonth() + 1).padStart(2, "0")}`;
}

function financeSegmentSummary(items, type, generalExpenses) {
    const active = items.filter(item => !item.cancelled);
    const sum = key => active.reduce((total, item) => total + Number(item[key] || 0), 0);
    const sales = sum("totalEur");
    const collected = sum("collectedEur");
    const outstanding = sum("outstandingEur");
    const capital = sum("capitalEur");
    const shipmentExpenses = sum("expensesEur");
    const expenses = shipmentExpenses + generalExpenses;
    // Office revenue is cash received. COD revenue is recognized once at shipment creation;
    // later COD collection is settlement of the receivable and never creates new profit.
    const netProfit = (type === "cod" ? sales : collected) - capital - expenses;
    const distributable = Math.max(0, netProfit);
    const positiveShipmentProfit = active.reduce((total, item) => total + Math.max(0, Number(item.netProfitEur || 0)), 0);
    const shares = Object.entries(NAWA_FIXED_PROFIT_SHARES).map(([beneficiary, percent]) => ({
        beneficiary, percent, amountEur: distributable * percent / 100
    }));
    for (const item of items) {
        const positive = Math.max(0, Number(item.netProfitEur || 0));
        const allocatedProfit = positiveShipmentProfit > 0 ? distributable * positive / positiveShipmentProfit : 0;
        item.branchDueEur = allocatedProfit * NAWA_FIXED_PROFIT_SHARES.branch / 100;
    }
    return {
        shipmentCount: items.length,
        activeShipmentCount: active.length,
        cancelledShipmentCount: items.length - active.length,
        salesTotalEur: sales,
        collectedTotalEur: collected,
        outstandingTotalEur: outstanding,
        capitalTotalEur: capital,
        shipmentExpensesEur: shipmentExpenses,
        generalExpensesEur: generalExpenses,
        expensesTotalEur: expenses,
        netProfitEur: netProfit,
        distributableProfitEur: distributable,
        shares
    };
}

async function getSplitFinancialReport(env, month) {
    const cycle = await ensureFinancialCycle(env, month);
    const bounds = monthBounds(month);
    const [shipmentRows, segmentSettings, savedSummaries, savedShares, settlements] = await Promise.all([
        env.asfaar_nawa_db.prepare(`
            SELECT s.id, s.shipment_number, s.country, s.status, s.created_at,
                   s.shipment_category, s.shipment_data,
                   COALESCE(f.capital_eur, 0) AS capital_eur,
                   COALESCE(f.expenses_eur, 0) AS expenses_eur,
                   r.payment_value AS receiver_payment_value
            FROM shipments s
            LEFT JOIN shipment_financials f ON f.shipment_id = s.id
            LEFT JOIN receivers r ON r.shipment_id = s.id
            WHERE s.created_at >= ? AND s.created_at < ?
            ORDER BY s.created_at ASC, s.shipment_number ASC
        `).bind(bounds.start, bounds.next).all(),
        env.asfaar_nawa_db.prepare(`SELECT payment_method, general_expenses_eur, notes
            FROM monthly_financial_cycle_segment_settings WHERE cycle_id = ?`).bind(cycle.id).all(),
        env.asfaar_nawa_db.prepare(`SELECT * FROM monthly_financial_cycle_segment_summaries WHERE cycle_id = ?`).bind(cycle.id).all(),
        env.asfaar_nawa_db.prepare(`SELECT payment_method, beneficiary, share_bp, amount_eur
            FROM monthly_financial_cycle_segment_shares WHERE cycle_id = ?`).bind(cycle.id).all(),
        env.asfaar_nawa_db.prepare(`SELECT shipment_id, collected_amount_eur, collection_status, collected_at,
            settlement_month, transfer_status, transferred_amount_eur, transferred_at
            FROM nawa_cod_settlements`).all()
    ]);

    const settlementMap = new Map((settlements.results || []).map(row => [row.shipment_id, row]));
    const settingsMap = new Map((segmentSettings.results || []).map(row => [row.payment_method, row]));
    const live = (shipmentRows.results || []).map(row => {
        let data = {};
        try { data = JSON.parse(row.shipment_data || "{}"); } catch { data = {}; }
        const type = financePaymentType(data);
        const total = Math.max(0, Number(data.totalEuro) || 0);
        const cancelled = row.status === "cancelled";
        const settlement = type === "cod" ? settlementMap.get(row.id) : null;
        const expectedCod = row.receiver_payment_value === null || row.receiver_payment_value === undefined
            ? total : Math.min(total, Math.max(0, Number(row.receiver_payment_value) || 0));
        const collected = type === "cod"
            ? (settlement?.collection_status === "collected" ? Math.min(expectedCod, Number(settlement.collected_amount_eur) || 0) : 0)
            : Math.min(total, Math.max(0, Number(data.actualPaid) || 0));
        const capital = Math.max(0, Number(row.capital_eur) || 0);
        const expenses = Math.max(0, Number(row.expenses_eur) || 0);
        const revenueBasis = type === "cod" ? total : collected;
        return {
            id: row.id, shipmentNumber: row.shipment_number, country: row.country,
            status: row.status, createdAt: row.created_at, shipmentCategory: row.shipment_category,
            paymentType: type, totalEur: cancelled ? 0 : total,
            expectedCodEur: expectedCod,
            collectedEur: cancelled ? 0 : collected,
            outstandingEur: cancelled ? 0 : Math.max(0, (type === "cod" ? expectedCod : total) - collected),
            capitalEur: capital, expensesEur: expenses,
            netProfitEur: cancelled ? 0 : revenueBasis - capital - expenses,
            cancelled,
            collectionStatus: expectedCod <= 0 ? "not_required" : (settlement?.collection_status || "pending"),
            collectedAt: settlement?.collected_at || null,
            settlementMonth: settlement?.settlement_month || null,
            transferStatus: settlement?.transfer_status || "pending",
            transferredAmountEur: Number(settlement?.transferred_amount_eur) || 0,
            transferredAt: settlement?.transferred_at || null
        };
    });

    const hasSplitSnapshots = cycle.status === "closed" && (savedSummaries.results || []).length > 0;
    let officeItems, codItems, summaries = {}, shareMap = new Map();
    let legacyClosed = false;
    if (hasSplitSnapshots) {
        const snapshots = await env.asfaar_nawa_db.prepare(`SELECT * FROM monthly_financial_cycle_segment_shipments
            WHERE cycle_id = ? ORDER BY created_at ASC, shipment_number ASC`).bind(cycle.id).all();
        const rows = snapshots.results || [];
        const convert = row => {
            const item = {
                id: row.shipment_id, shipmentNumber: row.shipment_number, country: row.country,
                status: row.status, createdAt: row.created_at, paymentType: row.payment_method,
                totalEur: Number(row.sales_total_eur) || 0,
                collectedEur: Number(row.collected_total_eur) || 0,
                outstandingEur: Number(row.outstanding_total_eur) || 0,
                capitalEur: Number(row.capital_eur) || 0,
                expensesEur: Number(row.expenses_eur) || 0,
                netProfitEur: Number(row.net_profit_eur) || 0,
                cancelled: Boolean(row.cancelled), expectedCodEur: Number(row.expected_cod_eur) || 0,
                // D1 permits only pending/collected in the snapshot; reconstruct UI-only state from amount.
                collectionStatus: Number(row.expected_cod_eur) <= 0 ? "not_required" : (row.collection_status || "pending"),
                collectedAt: row.collected_at || null,
                settlementMonth: row.settlement_month || null, transferStatus: row.transfer_status || "pending",
                transferredAmountEur: Number(row.transferred_amount_eur) || 0, transferredAt: row.transferred_at || null
            };
            return item;
        };
        officeItems = rows.filter(row => row.payment_method === "office").map(convert);
        codItems = rows.filter(row => row.payment_method === "cod").map(convert);
        for (const row of savedSummaries.results || []) summaries[row.payment_method] = row;
        for (const row of savedShares.results || []) {
            const key = `${row.payment_method}:${row.beneficiary}`;
            shareMap.set(key, { beneficiary: row.beneficiary, percent: row.share_bp / 100, amountEur: Number(row.amount_eur) || 0 });
        }
        // Settlement flags are operational state and may change after the financial cycle closes.
        for (const item of codItems) {
            const current = settlementMap.get(item.id);
            if (current) {
                item.collectionStatus = current.collection_status;
                item.settlementAmountEur = Number(current.collected_amount_eur) || 0;
                item.collectedAt = current.collected_at;
                item.settlementMonth = current.settlement_month;
                item.transferStatus = current.transfer_status;
                item.transferredAmountEur = Number(current.transferred_amount_eur) || 0;
                item.transferredAt = current.transferred_at;
            }
        }
    } else {
        officeItems = live.filter(item => item.paymentType === "office");
        codItems = live.filter(item => item.paymentType === "cod");
        legacyClosed = cycle.status === "closed";
    }

    const officeGeneral = Number(settingsMap.get("office")?.general_expenses_eur) || 0;
    const codGeneral = Number(settingsMap.get("cod")?.general_expenses_eur) || 0;
    const officeSummary = hasSplitSnapshots ? {
        shipmentCount: Number(summaries.office?.shipment_count) || officeItems.length,
        activeShipmentCount: officeItems.filter(x => !x.cancelled).length,
        cancelledShipmentCount: officeItems.filter(x => x.cancelled).length,
        salesTotalEur: Number(summaries.office?.sales_total_eur) || 0,
        collectedTotalEur: Number(summaries.office?.collected_total_eur) || 0,
        outstandingTotalEur: Number(summaries.office?.outstanding_total_eur) || 0,
        capitalTotalEur: Number(summaries.office?.capital_total_eur) || 0,
        shipmentExpensesEur: Number(summaries.office?.shipment_expenses_eur) || 0,
        generalExpensesEur: Number(summaries.office?.general_expenses_eur) || 0,
        expensesTotalEur: Number(summaries.office?.expenses_total_eur) || 0,
        netProfitEur: Number(summaries.office?.net_profit_eur) || 0,
        distributableProfitEur: Math.max(0, Number(summaries.office?.net_profit_eur) || 0),
        shares: ["branch", "developer", "owner"].map(b => shareMap.get(`office:${b}`)).filter(Boolean)
    } : financeSegmentSummary(officeItems, "office", officeGeneral);
    const codSummary = hasSplitSnapshots ? {
        shipmentCount: Number(summaries.cod?.shipment_count) || codItems.length,
        activeShipmentCount: codItems.filter(x => !x.cancelled).length,
        cancelledShipmentCount: codItems.filter(x => x.cancelled).length,
        salesTotalEur: Number(summaries.cod?.sales_total_eur) || 0,
        collectedTotalEur: Number(summaries.cod?.collected_total_eur) || 0,
        outstandingTotalEur: Number(summaries.cod?.outstanding_total_eur) || 0,
        capitalTotalEur: Number(summaries.cod?.capital_total_eur) || 0,
        shipmentExpensesEur: Number(summaries.cod?.shipment_expenses_eur) || 0,
        generalExpensesEur: Number(summaries.cod?.general_expenses_eur) || 0,
        expensesTotalEur: Number(summaries.cod?.expenses_total_eur) || 0,
        netProfitEur: Number(summaries.cod?.net_profit_eur) || 0,
        distributableProfitEur: Math.max(0, Number(summaries.cod?.net_profit_eur) || 0),
        shares: ["branch", "developer", "owner"].map(b => shareMap.get(`cod:${b}`)).filter(Boolean)
    } : financeSegmentSummary(codItems, "cod", codGeneral);

    // Allocate the fixed branch share across positive shipment contributions only.
    for (const [items, summary] of [[officeItems, officeSummary], [codItems, codSummary]]) {
        const positiveTotal = items.reduce((total, item) => total + Math.max(0, Number(item.netProfitEur) || 0), 0);
        for (const item of items) {
            if (item.branchDueEur === undefined) {
                const positive = Math.max(0, Number(item.netProfitEur) || 0);
                const allocated = positiveTotal > 0 ? Math.max(0, Number(summary.netProfitEur) || 0) * positive / positiveTotal : 0;
                item.branchDueEur = allocated * NAWA_FIXED_PROFIT_SHARES.branch / 100;
            }
        }
    }

    // For legacy closed cycles, never recalculate or split historic totals from live shipment data.
    if (legacyClosed) {
        officeSummary.legacyUnavailable = true;
        codSummary.legacyUnavailable = true;
    }

    const lateSettlements = (settlements.results || []).filter(row => row.collection_status === "collected" && row.settlement_month === month)
        .map(row => row.shipment_id);
    let lateRows = [];
    if (lateSettlements.length) {
        const placeholders = lateSettlements.map(() => "?").join(",");
        const late = await env.asfaar_nawa_db.prepare(`SELECT id, shipment_number, country, created_at FROM shipments
            WHERE id IN (${placeholders}) AND created_at < ? ORDER BY created_at ASC`).bind(...lateSettlements, bounds.start).all();
        const byId = new Map((settlements.results || []).map(row => [row.shipment_id, row]));
        lateRows = (late.results || []).map(row => {
            const state = byId.get(row.id);
            return { shipmentId: row.id, shipmentNumber: row.shipment_number, country: row.country,
                createdAt: row.created_at, collectedAt: state.collected_at, amountEur: Number(state.collected_amount_eur) || 0,
                transferStatus: state.transfer_status, transferredAmountEur: Number(state.transferred_amount_eur) || 0 };
        });
    }

    return successResponse({
        cycle: { id: cycle.id, month, periodStart: cycle.period_start, periodEnd: cycle.period_end,
            status: cycle.status, closedAt: cycle.closed_at, legacyClosed },
        fixedShares: NAWA_FIXED_PROFIT_SHARES,
        office: { summary: officeSummary, shipments: officeItems, generalExpensesEur: officeGeneral,
            notes: settingsMap.get("office")?.notes || "" },
        cod: { summary: codSummary, shipments: codItems, generalExpensesEur: codGeneral,
            notes: settingsMap.get("cod")?.notes || "" },
        lateSettlements: lateRows
    });
}

async function updateSplitSegment(month, type, request, env) {
    if (!['office', 'cod'].includes(type)) throw new RequestError("نوع التقرير غير صالح", 400);
    const cycle = await ensureFinancialCycle(env, month);
    if (cycle.status === "closed") throw new RequestError("هذه الدورة مغلقة ولا يمكن تعديل مصاريفها", 409);
    const body = await readJSON(request);
    const expenses = financeNumber(body.generalExpensesEur, "المصاريف العامة");
    const notes = typeof body.notes === "string" ? body.notes.trim().slice(0, 2000) : "";
    await env.asfaar_nawa_db.prepare(`INSERT INTO monthly_financial_cycle_segment_settings
        (id, cycle_id, payment_method, general_expenses_eur, notes, updated_at)
        VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT(cycle_id, payment_method) DO UPDATE SET
        general_expenses_eur = excluded.general_expenses_eur, notes = excluded.notes, updated_at = excluded.updated_at`)
        .bind(generateId(), cycle.id, type, expenses, notes, nowISO()).run();
    return await getSplitFinancialReport(env, month);
}

async function recordCodCollection(shipmentId, request, env) {
    const body = await readJSON(request);
    const amount = financeNumber(body.amountEur, "مبلغ التحصيل");
    const row = await env.asfaar_nawa_db.prepare(`SELECT s.id, s.status, s.shipment_data, r.payment_value AS receiver_payment_value
        FROM shipments s LEFT JOIN receivers r ON r.shipment_id = s.id WHERE s.id = ?`).bind(shipmentId).first();
    if (!row) return errorResponse("الشحنة غير موجودة", 404);
    let data = {}; try { data = JSON.parse(row.shipment_data || "{}"); } catch {}
    if (financePaymentType(data) !== "cod") throw new RequestError("هذه الشحنة ليست من شحنات الدفع عند الاستلام", 400);
    if (row.status === "cancelled") throw new RequestError("لا يمكن تسجيل تحصيل لشحنة ملغاة", 409);
    const total = Math.max(0, Number(data.totalEuro) || 0);
    const expected = row.receiver_payment_value === null || row.receiver_payment_value === undefined
        ? total : Math.min(total, Math.max(0, Number(row.receiver_payment_value) || 0));
    if (expected <= 0) throw new RequestError("هذه الشحنة لا يوجد عليها مبلغ مطلوب للتحصيل", 409);
    if (amount <= 0 || Math.abs(amount - expected) > 0.01) throw new RequestError(`يجب تسجيل كامل مبلغ التحصيل المتوقع (${expected.toFixed(2)} €) في قيد واحد`, 400);
    const existing = await env.asfaar_nawa_db.prepare(`SELECT collection_status FROM nawa_cod_settlements WHERE shipment_id = ?`).bind(shipmentId).first();
    if (existing?.collection_status === "collected") throw new RequestError("تم تسجيل تحصيل هذه الشحنة مسبقاً؛ لا يمكن تكراره أو استبدال قيمته", 409);
    const month = financeLocalMonth();
    const inserted = await env.asfaar_nawa_db.prepare(`INSERT INTO nawa_cod_settlements
        (shipment_id, collected_amount_eur, collection_status, collected_at, settlement_month,
         transfer_status, transferred_amount_eur, created_at, updated_at)
        VALUES (?, ?, 'collected', ?, ?, 'pending', 0, ?, ?)
        ON CONFLICT(shipment_id) DO NOTHING RETURNING shipment_id`)
        .bind(shipmentId, amount, nowISO(), month, nowISO(), nowISO()).first();
    if (!inserted) throw new RequestError("تم تسجيل تحصيل هذه الشحنة مسبقاً؛ لم يُنشأ قيد مكرر", 409);
    return successResponse({ shipmentId, collectionStatus: "collected", amountEur: amount, settlementMonth: month });
}

async function recordCodTransfer(shipmentId, request, env) {
    const existing = await env.asfaar_nawa_db.prepare(`SELECT collection_status, transfer_status
        FROM nawa_cod_settlements WHERE shipment_id = ?`).bind(shipmentId).first();
    if (!existing || existing.collection_status !== "collected") throw new RequestError("يجب تسجيل تحصيل المبلغ أولاً قبل تحويل مستحقات الفرع", 409);
    if (existing.transfer_status === "transferred") throw new RequestError("تم تسجيل تحويل مستحقات هذه الشحنة مسبقاً", 409);
    const shipment = await env.asfaar_nawa_db.prepare(`SELECT created_at FROM shipments WHERE id = ?`).bind(shipmentId).first();
    if (!shipment) return errorResponse("الشحنة غير موجودة", 404);
    const month = financeLocalMonth(new Date(shipment.created_at));
    const reportResponse = await getSplitFinancialReport(env, month);
    const report = (await reportResponse.json()).data;
    if (report.cycle.legacyClosed) throw new RequestError("هذه دورة تاريخية مغلقة قبل فصل المحاسبة؛ لا يمكن اعتماد حصة تحويل تلقائية لها. يلزم تسوية يدوية خارج التقرير دون تعديل الدورة.", 409);
    if (report.cycle.status !== "closed") throw new RequestError("يجب إغلاق الدورة المالية أولاً لاعتماد حصة فرع نوى", 409);
    const item = report.cod.shipments.find(x => x.id === shipmentId);
    if (!item) throw new RequestError("لم يتم العثور على الشحنة ضمن تقرير COD", 404);
    const amount = Math.max(0, Number(item.branchDueEur) || 0);
    if (amount <= 0) throw new RequestError("لا توجد حصة ربح موجبة مستحقة لفرع نوى على هذه الشحنة؛ لا يُسجل تحويل عند وجود خسارة أو نتيجة صفرية", 409);
    const updated = await env.asfaar_nawa_db.prepare(`UPDATE nawa_cod_settlements SET transfer_status = 'transferred',
        transferred_amount_eur = ?, transferred_at = ?, updated_at = ?
        WHERE shipment_id = ? AND transfer_status = 'pending' RETURNING shipment_id`)
        .bind(amount, nowISO(), nowISO(), shipmentId).first();
    if (!updated) throw new RequestError("تم تسجيل تحويل مستحقات هذه الشحنة مسبقاً؛ لم يُنشأ تحويل مكرر", 409);
    return successResponse({ shipmentId, transferStatus: "transferred", transferredAmountEur: amount });
}

async function reopenSplitFinancialCycle(month, env) {
    const cycle = await ensureFinancialCycle(env, month);
    if (cycle.status !== "closed") throw new RequestError("الدورة ليست مغلقة؛ لا تحتاج إلى إعادة فتح", 409);

    const snapshotCheck = await env.asfaar_nawa_db.prepare(`
        SELECT COUNT(*) AS summary_count
        FROM monthly_financial_cycle_segment_summaries
        WHERE cycle_id = ?
    `).bind(cycle.id).first();
    if (Number(snapshotCheck?.summary_count || 0) !== 2) {
        throw new RequestError("تعذر إعادة فتح الدورة: لقطات القسمين الماليين غير مكتملة. لم يتم تغيير أي بيانات.", 409);
    }

    const updated = await env.asfaar_nawa_db.prepare(`
        UPDATE monthly_financial_cycles
        SET status = 'draft', closed_at = NULL, updated_at = ?
        WHERE id = ? AND status = 'closed'
        RETURNING id
    `).bind(nowISO(), cycle.id).first();
    if (!updated) throw new RequestError("تعذر إعادة فتح الدورة؛ ربما تغيرت حالتها في طلب آخر", 409);

    return await getSplitFinancialReport(env, month);
}

async function closeSplitFinancialCycle(month, env) {
    const cycle = await ensureFinancialCycle(env, month);
    if (cycle.status === "closed") throw new RequestError("الدورة مغلقة مسبقاً", 409);
    const reportResponse = await getSplitFinancialReport(env, month);
    const report = (await reportResponse.json()).data;
    const statements = [];
    const allItems = [...report.office.shipments, ...report.cod.shipments];

    for (const type of ["office", "cod"]) {
        const segment = report[type];
        const summary = segment.summary;
        statements.push(env.asfaar_nawa_db.prepare(`INSERT INTO monthly_financial_cycle_segment_summaries
            (id, cycle_id, payment_method, shipment_count, sales_total_eur, collected_total_eur,
             outstanding_total_eur, capital_total_eur, shipment_expenses_eur, general_expenses_eur,
             expenses_total_eur, net_profit_eur, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(cycle_id, payment_method) DO UPDATE SET
                shipment_count = excluded.shipment_count,
                sales_total_eur = excluded.sales_total_eur,
                collected_total_eur = excluded.collected_total_eur,
                outstanding_total_eur = excluded.outstanding_total_eur,
                capital_total_eur = excluded.capital_total_eur,
                shipment_expenses_eur = excluded.shipment_expenses_eur,
                general_expenses_eur = excluded.general_expenses_eur,
                expenses_total_eur = excluded.expenses_total_eur,
                net_profit_eur = excluded.net_profit_eur,
                created_at = excluded.created_at`)
            .bind(generateId(), cycle.id, type, summary.shipmentCount, summary.salesTotalEur,
                summary.collectedTotalEur, summary.outstandingTotalEur, summary.capitalTotalEur,
                summary.shipmentExpensesEur, summary.generalExpensesEur, summary.expensesTotalEur,
                summary.netProfitEur, nowISO()));

        for (const item of segment.shipments) {
            statements.push(env.asfaar_nawa_db.prepare(`INSERT INTO monthly_financial_cycle_segment_shipments
                (id, cycle_id, payment_method, shipment_id, shipment_number, country, status, created_at,
                 sales_total_eur, collected_total_eur, outstanding_total_eur, capital_eur, expenses_eur,
                 net_profit_eur, cancelled, expected_cod_eur, collection_status, collected_at, settlement_month,
                 transfer_status, transferred_amount_eur, transferred_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(cycle_id, shipment_id) DO UPDATE SET
                    payment_method = excluded.payment_method,
                    shipment_number = excluded.shipment_number,
                    country = excluded.country,
                    status = excluded.status,
                    created_at = excluded.created_at,
                    sales_total_eur = excluded.sales_total_eur,
                    collected_total_eur = excluded.collected_total_eur,
                    outstanding_total_eur = excluded.outstanding_total_eur,
                    capital_eur = excluded.capital_eur,
                    expenses_eur = excluded.expenses_eur,
                    net_profit_eur = excluded.net_profit_eur,
                    cancelled = excluded.cancelled,
                    expected_cod_eur = excluded.expected_cod_eur,
                    collection_status = excluded.collection_status,
                    collected_at = excluded.collected_at,
                    settlement_month = excluded.settlement_month,
                    transfer_status = excluded.transfer_status,
                    transferred_amount_eur = excluded.transferred_amount_eur,
                    transferred_at = excluded.transferred_at`)
                .bind(generateId(), cycle.id, type, item.id, item.shipmentNumber || "", item.country || "", item.status || "",
                    item.createdAt || nowISO(), item.totalEur, item.collectedEur, item.outstandingEur, item.capitalEur,
                    item.expensesEur, item.netProfitEur, item.cancelled ? 1 : 0, item.expectedCodEur || 0,
                    item.collectionStatus === "not_required" ? "pending" : (item.collectionStatus || "pending"),
                    item.collectedAt, item.settlementMonth, item.transferStatus || "pending",
                    item.transferredAmountEur || 0, item.transferredAt));
        }

        for (const share of summary.shares) {
            statements.push(env.asfaar_nawa_db.prepare(`INSERT INTO monthly_financial_cycle_segment_shares
                (id, cycle_id, payment_method, beneficiary, share_bp, amount_eur)
                VALUES (?, ?, ?, ?, ?, ?)
                ON CONFLICT(cycle_id, payment_method, beneficiary) DO UPDATE SET
                    share_bp = excluded.share_bp,
                    amount_eur = excluded.amount_eur`)
                .bind(generateId(), cycle.id, type, share.beneficiary, Math.round(share.percent * 100), share.amountEur));
        }
    }

    const office = report.office.summary, cod = report.cod.summary;
    const combined = key => Number(office[key] || 0) + Number(cod[key] || 0);
    statements.push(env.asfaar_nawa_db.prepare(`UPDATE monthly_financial_cycles SET
        status = 'closed', sales_total_eur = ?, collected_total_eur = ?, outstanding_total_eur = ?,
        capital_total_eur = ?, expenses_total_eur = ?, general_expenses_eur = ?, net_profit_eur = ?,
        closed_at = ?, updated_at = ? WHERE id = ? AND status = 'draft'`)
        .bind(combined("salesTotalEur"), combined("collectedTotalEur"), combined("outstandingTotalEur"),
            combined("capitalTotalEur"), combined("expensesTotalEur"), combined("generalExpensesEur"),
            Number(office.netProfitEur || 0) + Number(cod.netProfitEur || 0), nowISO(), nowISO(), cycle.id));

    // Legacy shipment snapshots have no UNIQUE constraint: update existing rows, then insert only missing rows.
    for (const item of allItems) {
        const values = [item.shipmentNumber || "", item.country || "", item.status || "",
            item.createdAt || nowISO(), item.totalEur, item.collectedEur, item.outstandingEur,
            item.capitalEur, item.expensesEur, item.netProfitEur, item.cancelled ? 1 : 0];
        statements.push(env.asfaar_nawa_db.prepare(`UPDATE monthly_financial_cycle_shipments SET
            shipment_number = ?, country = ?, status = ?, created_at = ?, sales_total_eur = ?,
            collected_total_eur = ?, outstanding_total_eur = ?, capital_eur = ?, expenses_eur = ?,
            net_profit_eur = ?, cancelled = ?
            WHERE cycle_id = ? AND shipment_id = ?`)
            .bind(...values, cycle.id, item.id));
        statements.push(env.asfaar_nawa_db.prepare(`INSERT INTO monthly_financial_cycle_shipments
            (id, cycle_id, shipment_id, shipment_number, country, status, created_at,
             sales_total_eur, collected_total_eur, outstanding_total_eur, capital_eur, expenses_eur, net_profit_eur, cancelled)
            SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
            WHERE NOT EXISTS (SELECT 1 FROM monthly_financial_cycle_shipments WHERE cycle_id = ? AND shipment_id = ?)`)
            .bind(generateId(), cycle.id, item.id, item.shipmentNumber || "", item.country || "", item.status || "",
                item.createdAt || nowISO(), item.totalEur, item.collectedEur, item.outstandingEur, item.capitalEur,
                item.expensesEur, item.netProfitEur, item.cancelled ? 1 : 0, cycle.id, item.id));
    }

    for (const beneficiary of ["branch", "developer", "owner"]) {
        const amount = report.office.summary.shares.find(x => x.beneficiary === beneficiary)?.amountEur || 0;
        const codAmount = report.cod.summary.shares.find(x => x.beneficiary === beneficiary)?.amountEur || 0;
        const percent = NAWA_FIXED_PROFIT_SHARES[beneficiary];
        statements.push(env.asfaar_nawa_db.prepare(`INSERT INTO monthly_financial_cycle_shares
            (id, cycle_id, beneficiary, share_bp, amount_eur) VALUES (?, ?, ?, ?, ?)
            ON CONFLICT(cycle_id, beneficiary) DO UPDATE SET
                share_bp = excluded.share_bp, amount_eur = excluded.amount_eur`)
            .bind(generateId(), cycle.id, beneficiary, percent * 100, amount + codAmount));
    }

    await env.asfaar_nawa_db.batch(statements);
    return await getSplitFinancialReport(env, month);
}

async function splitFinancialRouter(request, env, url) {
    const configuredToken = env.FINANCE_ADMIN_TOKEN;
    if (!configuredToken) return errorResponse("لم يتم إعداد مفتاح حماية المحاسبة على الخادم. أضف FINANCE_ADMIN_TOKEN أولاً.", 503);
    const suppliedToken = (request.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
    if (!suppliedToken || suppliedToken !== configuredToken) return errorResponse("غير مصرح بالوصول إلى الحسابات المالية. أدخل مفتاح الإدارة الصحيح.", 401);
    const path = url.pathname, method = request.method;
    if (path === "/api/financial-reports" && method === "GET") {
        const month = url.searchParams.get("month");
        return await getSplitFinancialReport(env, month);
    }
    const collectionMatch = path.match(/^\/api\/financial-reports\/cod\/([^/]+)\/collection$/);
    if (collectionMatch && method === "PUT") return await recordCodCollection(decodeURIComponent(collectionMatch[1]), request, env);
    const transferMatch = path.match(/^\/api\/financial-reports\/cod\/([^/]+)\/transfer$/);
    if (transferMatch && method === "PUT") return await recordCodTransfer(decodeURIComponent(transferMatch[1]), request, env);
    const segmentMatch = path.match(/^\/api\/financial-reports\/(\d{4}-(?:0[1-9]|1[0-2]))\/segments\/(office|cod)$/);
    if (segmentMatch && method === "PUT") return await updateSplitSegment(segmentMatch[1], segmentMatch[2], request, env);
    const shipmentMatch = path.match(/^\/api\/financial-reports\/(\d{4}-(?:0[1-9]|1[0-2]))\/shipments\/([^/]+)$/);
    if (shipmentMatch && method === "PUT") return await updateShipmentFinancials(shipmentMatch[1], decodeURIComponent(shipmentMatch[2]), request, env);
    const reopenMatch = path.match(/^\/api\/financial-reports\/(\d{4}-(?:0[1-9]|1[0-2]))\/reopen$/);
    if (reopenMatch && method === "POST") return await reopenSplitFinancialCycle(reopenMatch[1], env);
    const closeMatch = path.match(/^\/api\/financial-reports\/(\d{4}-(?:0[1-9]|1[0-2]))\/close$/);
    if (closeMatch && method === "POST") return await closeSplitFinancialCycle(closeMatch[1], env);
    return errorResponse("الطريقة أو المسار غير مدعوم للتقرير المالي", 405);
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

    if (path === "/api/financial-reports" || path.startsWith("/api/financial-reports/")) {
        return await splitFinancialRouter(request, env, url);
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
                        "GET /api/financial-cycles/history?limit=60",
                        "GET /api/financial-cycles?month=YYYY-MM",
                        "PUT /api/financial-cycles/:month",
                        "PUT /api/financial-cycles/:month/shipments/:id",
                        "GET /api/financial-reports?month=YYYY-MM",
                        "PUT /api/financial-reports/:month/segments/:type",
                        "PUT /api/financial-reports/:month/shipments/:id",
                        "PUT /api/financial-reports/cod/:id/collection",
                        "PUT /api/financial-reports/cod/:id/transfer",
                        "POST /api/financial-reports/:month/close",
                        "POST /api/financial-reports/:month/reopen",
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
                url.pathname === "/api/financial-reports" ||
                url.pathname.startsWith("/api/financial-reports/") ||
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