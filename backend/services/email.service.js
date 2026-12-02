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

// Website enquiry forms (Contact page, home page): the visitor's confirmation
// + the owner's notification, sent together. (No email address: only the owner is emailed.)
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

/* Chatbot emails (kept apart from website enquiries).
   chat: { kind, name, phone, email, property, visitDate, message }
      kind "lead"        the visitor answered the name + phone questions
      kind "enquiry"     the visitor sent the contact form inside the chat
      kind "site_visit"  the same form with "I would like to visit" ticked
   The team always gets an email; the visitor gets a confirmation when
   they gave an email address. */
async function sendChatLeadEmails(chat) {
    let subject = "New chatbot lead - Abi Estates";
    if (chat.kind === "enquiry") {
        subject = "Chatbot enquiry - Abi Estates";
    }
    if (chat.kind === "site_visit") {
        subject = "Chatbot site visit request - Abi Estates";
    }
    const emails = [];
    if (chat.email) {
        let thanks = "Thank you for chatting with us. We have received your request and our team will contact you soon.";
        if (chat.kind === "site_visit") {
            thanks = "Thank you for your site visit request. Our team will call or email you to confirm a time.";
        }
        emails.push(transporter.sendMail({
            from: config.email.user,
            to: chat.email,
            subject: "Thank you for contacting Abi Estates",
            text: `Hello ${chat.name},

${thanks}

Regards,
Abi Estates`
        }));
    }
    emails.push(transporter.sendMail({
        from: config.email.user,
        to: config.email.ownerEmail,
        subject: subject,
        text: `New request from the website chatbot.

Name: ${chat.name}
Phone: ${chat.phone || "Not provided"}
Email: ${chat.email || "Not provided"}
Interested in: ${chat.property || "Not provided"}
Preferred visit date: ${chat.visitDate || "Not provided"}
Details: ${chat.message || "Not provided"}

The full conversation is in the admin panel > Chat conversations.`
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
    sendChatLeadEmails: sendChatLeadEmails,
    sendTestEmail: sendTestEmail
};
