/* =====================================================================
   ADMIN: PROPERTY RECORDS (backend/services/admin/property-records.admin.js)

   Everything kept separately for EACH property (by its id):
      1. documents   property_documents (RERA certificate, approvals, land,
                     legal, drawings, brochure...) - see record-documents.admin.js
      2. units       property_units (each flat / villa / plot)
      3. bookings    property_bookings (customer, amounts, booking / payment /
                     registration status; a "sale" = status "sold")
      4. payments    property_payments (money received for a booking)
      5. records()   all of it for one property + the counts from the
                     property_inventory view (never typed-in numbers)

   Every query is filtered by the property id, so changing one property can
   never change another. Customer details (bookings, payments) are only
   returned to admins (role "admin"), not to editors.
   The database keeps the unit status and payment status up to date
   (triggers in backend/supabase/property_blog_records.sql).
   ===================================================================== */
const validate = require("../../utils/validate.js");
const AppError = require("../../utils/app-error.js");
const { db, failed, afterChange, checkId, mustExist } = require("./common.js");
const { makeDocuments, recordsFailed, dateValue } = require("./record-documents.admin.js");

const UNIT_STATUSES = ["available", "reserved", "booked", "sold"];
const BOOKING_STATUSES = ["reserved", "booked", "sold", "cancelled"];
const REGISTRATION_STATUSES = ["not_started", "in_progress", "registered"];
const PAYMENT_METHODS = ["bank_transfer", "upi", "cheque", "cash", "home_loan", "other"];

// ---------- 1. DOCUMENTS ----------
const DOCUMENT_CATEGORIES = [
    { value: "overview", label: "Property overview & specifications" },
    { value: "rera_certificate", label: "RERA registration certificate" },
    { value: "building_approval", label: "Building approval" },
    { value: "land_ownership", label: "Land ownership documents" },
    { value: "legal", label: "Legal documents" },
    { value: "floor_plans", label: "Floor plans" },
    { value: "architectural_drawings", label: "Architectural drawings" },
    { value: "structural_drawings", label: "Structural drawings" },
    { value: "construction_specs", label: "Construction specifications" },
    { value: "brochure", label: "Brochure / project PDF" },
    { value: "interior_specs", label: "Interior specifications" },
    { value: "images", label: "Property images & gallery" },
    { value: "location", label: "Location & nearby facilities" },
    { value: "certificate", label: "Other certificates" },
    { value: "other", label: "Other document" }
];

const documents = makeDocuments({
    table: "property_documents",
    parentColumn: "property_id",
    parentTable: "properties",
    parentLabel: "Property",
    parentName: "name",
    categories: DOCUMENT_CATEGORIES,
    // the standard documents every property should have
    checklist: ["rera_certificate", "building_approval", "land_ownership", "legal", "floor_plans",
        "architectural_drawings", "construction_specs", "brochure", "interior_specs", "certificate"]
});


// ---------- SHARED ----------
async function property(propertyId) {
    const result = await db().from("properties").select("id, name, slug").eq("id", checkId(propertyId)).maybeSingle();
    if (result.error) {
        throw failed("read the property", result.error);
    }
    return mustExist(result.data, "Property");
}

// Money: "12,00,000" or "1200000.50" -> 1200000.5; empty -> fallback
function money(value, label, fallback) {
    let textValue = "";
    if (value !== undefined && value !== null) {
        textValue = String(value).replace(/[,₹\s]/g, "");
    }
    if (textValue === "") {
        return fallback;
    }
    return validate.decimal(textValue, label, 0, 1000000000000);
}

// Customer phone: digits, spaces, + and - only (8-15 digits)
function phoneValue(value) {
    const textValue = validate.text(value, "Customer phone", 20, false);
    if (textValue === "") {
        return "";
    }
    const digits = textValue.replace(/\D/g, "");
    if (!/^[0-9+\-\s()]+$/.test(textValue) || digits.length < 8 || digits.length > 15) {
        validate.fail("Customer phone", "please enter a phone number with 8 to 15 digits.");
    }
    return textValue;
}

function emailValue(value) {
    const textValue = validate.text(value, "Customer email", 160, false);
    if (textValue !== "" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(textValue)) {
        validate.fail("Customer email", "please enter a valid email address.");
    }
    return textValue.toLowerCase();
}


// ---------- 2. UNITS ----------
function cleanUnit(input) {
    return {
        unit_number: validate.text(input.unitNumber, "Unit number", 30, true),
        floor: validate.text(input.floor, "Floor", 30, false),
        bhk: validate.integer(input.bhk, "BHK", 0, 20, null),
        area: validate.text(input.area, "Area", 40, false),
        price: validate.text(input.price, "Price", 40, false),
        status: validate.oneOf(input.status, "Status", UNIT_STATUSES, "available"),
        notes: validate.text(input.notes, "Notes", 300, false)
    };
}

async function getUnit(propertyId, unitId) {
    const result = await db().from("property_units").select("*").eq("id", checkId(unitId)).eq("property_id", checkId(propertyId)).maybeSingle();
    if (result.error) {
        throw recordsFailed("read the unit", result.error);
    }
    return mustExist(result.data, "Unit");
}

// The unit's active (not cancelled) booking, or null
async function activeBooking(unitId) {
    const result = await db().from("property_bookings").select("id, status").eq("unit_id", unitId).neq("status", "cancelled").maybeSingle();
    if (result.error) {
        throw recordsFailed("read the bookings", result.error);
    }
    return result.data;
}

function unitFailed(action, error) {
    if (error && error.code === "23505") {
        return new AppError(409, "This unit number is already used in this property.", "duplicate");
    }
    return recordsFailed(action, error);
}

async function createUnit(admin, propertyId, input) {
    const home = await property(propertyId);
    const row = cleanUnit(input);
    row.property_id = home.id;
    const result = await db().from("property_units").insert([row]).select("*").single();
    if (result.error) {
        throw unitFailed("add the unit", result.error);
    }
    await afterChange(admin, "create", "property_unit", result.data.id, "Added unit " + row.unit_number + " to \"" + home.name + "\"");
    return result.data;
}

async function updateUnit(admin, propertyId, unitId, input) {
    const existing = await getUnit(propertyId, unitId);
    const row = cleanUnit(input);
    // While a booking is active, the booking decides the status
    if (row.status !== existing.status) {
        const booking = await activeBooking(existing.id);
        if (booking) {
            throw new AppError(409, "This unit has an active booking (" + booking.status + "). Change or cancel the booking instead; the unit status follows it.", "unit_has_booking");
        }
    }
    const result = await db().from("property_units").update(row).eq("id", existing.id).eq("property_id", existing.property_id).select("*").single();
    if (result.error) {
        throw unitFailed("save the unit", result.error);
    }
    await afterChange(admin, "update", "property_unit", existing.id, "Updated unit " + row.unit_number);
    return result.data;
}

async function removeUnit(admin, propertyId, unitId) {
    const existing = await getUnit(propertyId, unitId);
    const result = await db().from("property_units").delete().eq("id", existing.id).eq("property_id", existing.property_id);
    if (result.error) {
        if (result.error.code === "23503") {
            throw new AppError(409, "Unit " + existing.unit_number + " has bookings or sales records, so it cannot be deleted. Delete its bookings first.", "in_use");
        }
        throw recordsFailed("delete the unit", result.error);
    }
    await afterChange(admin, "delete", "property_unit", existing.id, "Deleted unit " + existing.unit_number);
}


// ---------- 3. BOOKINGS (and sales) ----------
function cleanBooking(input) {
    if (!input.unitId) {
        validate.fail("Unit", "please choose the unit.");
    }
    const row = {
        unit_id: checkId(input.unitId),
        customer_name: validate.text(input.customerName, "Customer name", 120, true),
        customer_phone: phoneValue(input.customerPhone),
        customer_email: emailValue(input.customerEmail),
        booking_date: dateValue(input.bookingDate, "Booking date") || new Date().toISOString().slice(0, 10),
        booking_amount: money(input.bookingAmount, "Booking amount", 0),
        sale_price: money(input.salePrice, "Sale price", null),
        status: validate.oneOf(input.status, "Booking status", BOOKING_STATUSES, "booked"),
        registration_status: validate.oneOf(input.registrationStatus, "Registration status", REGISTRATION_STATUSES, "not_started"),
        notes: validate.text(input.notes, "Notes", 1000, false)
    };
    if (!row.customer_phone && !row.customer_email) {
        validate.fail("Customer", "please enter a phone number or an email.");
    }
    if (row.status === "sold" && !row.sale_price) {
        validate.fail("Sale price", "please enter the sale price for a sold unit.");
    }
    return row;
}

function bookingFailed(action, error) {
    if (error && error.code === "23505") {
        return new AppError(409, "This unit already has an active booking. Cancel that booking first, or choose another unit.", "unit_taken");
    }
    if (error && error.code === "23503") {
        return new AppError(400, "That unit does not belong to this property.", "wrong_unit");
    }
    return recordsFailed(action, error);
}

async function getBooking(propertyId, bookingId) {
    const result = await db().from("property_bookings").select("*").eq("id", checkId(bookingId)).eq("property_id", checkId(propertyId)).maybeSingle();
    if (result.error) {
        throw recordsFailed("read the booking", result.error);
    }
    return mustExist(result.data, "Booking");
}

async function createBooking(admin, propertyId, input) {
    const home = await property(propertyId);
    const row = cleanBooking(input);
    const unit = await getUnit(home.id, row.unit_id);   // the unit must belong to THIS property
    row.property_id = home.id;
    row.created_by = admin.user_id;
    row.updated_by = admin.user_id;
    const result = await db().from("property_bookings").insert([row]).select("*").single();
    if (result.error) {
        throw bookingFailed("add the booking", result.error);
    }
    await afterChange(admin, "create", "property_booking", result.data.id, "Added a " + row.status + " booking for unit " + unit.unit_number + " of \"" + home.name + "\"");
    return result.data;
}

async function updateBooking(admin, propertyId, bookingId, input) {
    const existing = await getBooking(propertyId, bookingId);
    const row = cleanBooking(input);
    const unit = await getUnit(existing.property_id, row.unit_id);
    row.updated_by = admin.user_id;
    const result = await db().from("property_bookings").update(row).eq("id", existing.id).eq("property_id", existing.property_id).select("*").single();
    if (result.error) {
        throw bookingFailed("save the booking", result.error);
    }
    await afterChange(admin, "update", "property_booking", existing.id, "Updated the booking of unit " + unit.unit_number + " (" + row.status + ")");
    return result.data;
}

async function removeBooking(admin, propertyId, bookingId) {
    const existing = await getBooking(propertyId, bookingId);
    const result = await db().from("property_bookings").delete().eq("id", existing.id).eq("property_id", existing.property_id);
    if (result.error) {
        throw recordsFailed("delete the booking", result.error);
    }
    await afterChange(admin, "delete", "property_booking", existing.id, "Deleted a booking (and its payments)");
}


// ---------- 4. PAYMENTS ----------
async function createPayment(admin, propertyId, bookingId, input) {
    const booking = await getBooking(propertyId, bookingId);
    const amount = money(input.amount, "Amount", null);
    if (!amount || amount <= 0) {
        validate.fail("Amount", "please enter the amount received.");
    }
    const row = {
        booking_id: booking.id,
        property_id: booking.property_id,
        amount: amount,
        paid_on: dateValue(input.paidOn, "Payment date") || new Date().toISOString().slice(0, 10),
        method: validate.oneOf(input.method, "Payment method", PAYMENT_METHODS, "bank_transfer"),
        reference: validate.text(input.reference, "Reference", 120, false),
        notes: validate.text(input.notes, "Notes", 300, false),
        created_by: admin.user_id
    };
    const result = await db().from("property_payments").insert([row]).select("*").single();
    if (result.error) {
        throw recordsFailed("add the payment", result.error);
    }
    await afterChange(admin, "create", "property_payment", result.data.id, "Recorded a payment for a booking");
    return result.data;
}

async function removePayment(admin, propertyId, paymentId) {
    const result = await db().from("property_payments").delete().eq("id", checkId(paymentId)).eq("property_id", checkId(propertyId)).select("id").maybeSingle();
    if (result.error) {
        throw recordsFailed("delete the payment", result.error);
    }
    mustExist(result.data, "Payment");
    await afterChange(admin, "delete", "property_payment", paymentId, "Deleted a payment");
}


// ---------- 5. EVERYTHING FOR ONE PROPERTY ----------
/* Returns { property, setupNeeded, documents, documentStats, units, inventory,
   canSeeBookings, bookings } - bookings (with customer details and payments)
   only for admins. */
async function records(admin, propertyId) {
    const home = await property(propertyId);
    const canSeeBookings = admin.role === "admin";
    const database = db();
    const requests = [
        database.from("property_units").select("*").eq("property_id", home.id).order("unit_number"),
        database.from("property_inventory").select("*").eq("property_id", home.id).maybeSingle()
    ];
    if (canSeeBookings) {
        requests.push(database.from("property_bookings").select("*").eq("property_id", home.id).order("booking_date", { ascending: false }));
        requests.push(database.from("property_payments").select("*").eq("property_id", home.id).order("paid_on", { ascending: false }));
    }
    const results = await Promise.all(requests);
    const firstError = results.map(function (result) { return result.error; }).filter(Boolean)[0];
    if (firstError) {
        const problem = recordsFailed("read the property records", firstError);
        if (problem.status === 503) {
            return { property: home, setupNeeded: true, message: problem.message };
        }
        throw problem;
    }
    const docs = await documents.list(home.id);
    const units = results[0].data;
    const unitNumbers = {};
    units.forEach(function (unit) { unitNumbers[unit.id] = unit.unit_number; });

    let bookings = [];
    if (canSeeBookings) {
        const payments = results[3].data;
        bookings = results[2].data.map(function (booking) {
            return Object.assign({}, booking, {
                unitNumber: unitNumbers[booking.unit_id] || "",
                payments: payments.filter(function (payment) { return payment.booking_id === booking.id; })
            });
        });
    }
    return {
        property: home,
        setupNeeded: false,
        documents: docs.items,
        documentStats: docs.stats,
        units: units,
        inventory: results[1].data,
        canSeeBookings: canSeeBookings,
        bookings: bookings
    };
}

module.exports = {
    DOCUMENT_CATEGORIES: DOCUMENT_CATEGORIES,
    documents: documents,
    createUnit: createUnit,
    updateUnit: updateUnit,
    removeUnit: removeUnit,
    createBooking: createBooking,
    updateBooking: updateBooking,
    removeBooking: removeBooking,
    createPayment: createPayment,
    removePayment: removePayment,
    records: records
};
