/* =====================================================================
   ENQUIRY CONTROLLER (backend/controllers/enquiry.controller.js)

   POST /api/enquiry   { name, email, phone, interest, message }
   Used by every enquiry form (JS/enquiry.js) and the AI chat form (JS/chatbot.js).
   The request is already checked and cleaned by middleware/validate-enquiry.js.
   ===================================================================== */
const enquiries = require("../services/enquiry.service.js");

async function create(req, res) {
    const result = await enquiries.saveEnquiry(req.body);

    if (result.duplicate) {
        // Sent twice: the first one was saved, nothing new is stored
        return res.status(200).json({ ok: true, emailSent: result.emailSent, duplicate: true, message: "We already have this enquiry." });
    }
    if (result.emailSent) {
        return res.status(200).json({ ok: true, emailSent: true, message: "Enquiry saved and emails sent." });
    }
    return res.status(200).json({ ok: true, emailSent: false, message: "Enquiry saved, but email sending failed." });
}

module.exports = {
    create: create
};
