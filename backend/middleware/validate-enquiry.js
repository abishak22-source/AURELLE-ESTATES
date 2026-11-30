/* =====================================================================
   VALIDATE ENQUIRY (backend/middleware/validate-enquiry.js)

   Checks every enquiry before it is saved (Contact page form, home page
   quick form and the AI chat form all post to /api/enquiry):
       name     required, up to 80 characters
       email    must look like an email address
       phone    digits / spaces / + - ( ) only, 7 to 15 digits
       At least ONE of email or phone is required (the chat assistant
       collects a phone number only).
       interest optional, up to 120 characters
       message  optional, up to 2000 characters
   The cleaned values replace req.body, so the controller only sees safe text.
   ===================================================================== */
const AppError = require("../utils/app-error.js");

function cleanText(value, maxLength) {
    if (value === undefined || value === null) {
        return "";
    }
    return String(value).trim().slice(0, maxLength);
}

function validateEnquiry(req, res, next) {
    const body = req.body || {};
    const enquiry = {
        name: cleanText(body.name, 80),
        email: cleanText(body.email, 120),
        phone: cleanText(body.phone, 25),
        interest: cleanText(body.interest, 120),
        message: cleanText(body.message, 2000)
    };

    if (enquiry.name === "" || (enquiry.email === "" && enquiry.phone === "")) {
        return next(new AppError(400, "Name and an email or phone number are required.", "missing_fields"));
    }
    if (enquiry.email !== "" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(enquiry.email)) {
        return next(new AppError(400, "Please enter a valid email address.", "bad_email"));
    }
    if (enquiry.phone !== "") {
        const digits = enquiry.phone.replace(/[^0-9]/g, "");
        if (!/^[0-9+\-\s()]+$/.test(enquiry.phone) || digits.length < 7 || digits.length > 15) {
            return next(new AppError(400, "Please enter a valid phone number.", "bad_phone"));
        }
    }

    req.body = enquiry;
    next();
}

module.exports = validateEnquiry;
