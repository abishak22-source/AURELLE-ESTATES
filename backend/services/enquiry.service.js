/* =====================================================================
   ENQUIRY SERVICE (backend/services/enquiry.service.js)

   Saves an enquiry in the Supabase "enquiries" table, then emails the
   visitor and the owner. Used by the Contact page form, the home page
   quick form and the AI chat form (all through POST /api/enquiry).
   ===================================================================== */
const { createClient } = require("@supabase/supabase-js");
const config = require("../config");
const AppError = require("../utils/app-error.js");
const email = require("./email.service.js");

// Supabase is only needed for enquiries; the rest of the site works without it
let supabase = null;
if (config.supabase.isConfigured) {
    supabase = createClient(config.supabase.url, config.supabase.serviceRoleKey);
}

/* ---------- DUPLICATE PROTECTION ----------
   The same email + property + message within 10 minutes is treated as the
   same enquiry (double click, page refresh, sending twice), so it is not
   saved or emailed again. */
const DUPLICATE_WINDOW = 10 * 60 * 1000;   // 10 minutes in milliseconds
const recentEnquiries = {};                // "email|property|message" -> { time, emailSent }

function duplicateKey(enquiry) {
    return [enquiry.email || enquiry.phone, enquiry.interest, enquiry.message].join("|").toLowerCase();
}

function findRecent(enquiry) {
    const now = Date.now();
    // Forget old entries
    Object.keys(recentEnquiries).forEach(function (key) {
        if (now - recentEnquiries[key].time > DUPLICATE_WINDOW) {
            delete recentEnquiries[key];
        }
    });
    return recentEnquiries[duplicateKey(enquiry)] || null;
}


/* Returns { emailSent: true/false, duplicate: true/false }.
   Throws an AppError when the enquiry cannot be saved. */
async function saveEnquiry(enquiry) {
    if (!supabase) {
        throw new AppError(503, "Enquiry storage is not configured on this server.", "db_not_configured");
    }

    const earlier = findRecent(enquiry);
    if (earlier) {
        return { emailSent: earlier.emailSent, duplicate: true };
    }

    // Step 1: save the enquiry in Supabase
    const { error: dbError } = await supabase
        .from("enquiries")
        .insert([{
            full_name: enquiry.name,
            email: enquiry.email,
            phone: enquiry.phone || "",
            property_interest: enquiry.interest || "",
            message: enquiry.message || ""
        }]);

    if (dbError) {
        console.error("Supabase Error:", dbError.message);
        throw new AppError(500, "Unable to save enquiry.", "db_error");
    }

    // Step 2: send the emails (the enquiry is already saved, so a failed email is not fatal)
    let emailSent = true;
    try {
        await email.sendEnquiryEmails(enquiry);
    } catch (emailError) {
        console.error("Email Error:", emailError.message);
        emailSent = false;
    }

    recentEnquiries[duplicateKey(enquiry)] = { time: Date.now(), emailSent: emailSent };
    return { emailSent: emailSent, duplicate: false };
}

// Tests can use a pretend database instead of the real one
function setDatabaseForTests(testDatabase) {
    supabase = testDatabase;
}

module.exports = {
    saveEnquiry: saveEnquiry,
    setDatabaseForTests: setDatabaseForTests
};
