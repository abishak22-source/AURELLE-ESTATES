/* =====================================================================
   EMAIL SERVICE (backend/services/email.service.js)

   Sends emails through Gmail SMTP (nodemailer).
   The Gmail address and app password come from backend/.env.
   ===================================================================== */
const nodemailer = require("nodemailer");
const config = require("../config");

const transporter = nodemailer.createTransport({
    service: "gmail",
    auth: {
        user: config.email.user,
        pass: config.email.pass
    }
});

// The visitor's confirmation + the owner's notification, sent together
// (No email address, e.g. a chat lead with a phone number only: only the owner is emailed.)
async function sendEnquiryEmails(enquiry) {
    const emails = [];
    if (enquiry.email) {
        emails.push(transporter.sendMail({
            from: config.email.user,
            to: enquiry.email,
            subject: "Thank you for contacting Abi Estates",
            text: `Hello ${enquiry.name},

Thank you for your enquiry. We have received your request and our team will contact you soon.

Regards,
Abi Estates`
        }));
    }
    emails.push(transporter.sendMail({
            from: config.email.user,
            to: config.email.ownerEmail,
            subject: "New Website Enquiry - Abi Estates",
            text: `New enquiry received.

Name: ${enquiry.name}
Email: ${enquiry.email || "Not provided"}
Phone: ${enquiry.phone || "Not provided"}
Property Interest: ${enquiry.interest || "Not provided"}
Message: ${enquiry.message || "Not provided"}`
    }));
    await Promise.all(emails);
}

// Used by GET /test-email to check the Gmail settings
async function sendTestEmail() {
    await transporter.sendMail({
        from: config.email.user,
        to: config.email.ownerEmail,
        subject: "Abi Landing Page - SMTP Test",
        text: "Gmail SMTP is connected successfully!"
    });
}

module.exports = {
    sendEnquiryEmails: sendEnquiryEmails,
    sendTestEmail: sendTestEmail
};
