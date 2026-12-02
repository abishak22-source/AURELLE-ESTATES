/* =====================================================================
   ADMIN: DASHBOARD (backend/services/admin/dashboard.admin.js)
   The numbers and lists on the dashboard page. Each part is read on its
   own, so one missing table does not break the whole dashboard - it is
   listed under "setup" instead.
   Editors do not see customer data (enquiries, chats): only admins do.
   Enquiries (website forms) and chat conversations (chatbot) are counted
   separately - a chat is never counted as an enquiry.
   ===================================================================== */
const { database, isMissingTable } = require("../../utils/supabase.js");
const contentStore = require("../content-store.service.js");
const activity = require("../activity.service.js");
const { websiteFormsOnly } = require("./enquiries.admin.js");

const DAYS = 14;   // the activity chart shows the last 14 days

// Note: a "head" count says nothing when a table is missing, so one row is asked for instead
async function count(table, filter) {
    let request = database().from(table).select("*", { count: "exact" }).limit(1);
    if (filter) {
        request = filter(request);
    }
    const result = await request;
    if (result.error) {
        return { value: null, missing: isMissingTable(result.error), error: result.error.message };
    }
    return { value: result.count, missing: false };
}

// "2026-11-20T10:00:00Z" rows -> [{ day: "2026-11-20", count: 3 }, ...] for the last 14 days
function perDay(rows, field) {
    const days = [];
    const counts = {};
    for (let back = DAYS - 1; back >= 0; back--) {
        const day = new Date(Date.now() - back * 86400000).toISOString().slice(0, 10);
        days.push(day);
        counts[day] = 0;
    }
    (rows || []).forEach(function (row) {
        const day = String(row[field] || "").slice(0, 10);
        if (counts[day] !== undefined) {
            counts[day] += 1;
        }
    });
    return days.map(function (day) { return { day: day, count: counts[day] }; });
}

async function summary(admin) {
    const db = database();
    const isAdmin = admin.role === "admin";
    const since = new Date(Date.now() - DAYS * 86400000).toISOString();
    const setup = [];

    // All the totals are asked for at the same time (faster than one after another)
    const jobs = {
        properties: count("properties"),
        publishedProperties: count("properties", function (q) { return q.eq("is_published", true); }),
        publishedBlogs: count("blogs", function (q) { return q.eq("is_published", true); }),
        draftBlogs: count("blogs", function (q) { return q.eq("is_published", false); }),
        media: count("media"),
        unanswered: count("chatbot_unanswered", function (q) { return q.eq("status", "open"); })
    };
    if (isAdmin) {
        jobs.enquiries = count("enquiries", function (q) { return websiteFormsOnly(q); });
        jobs.newEnquiries = count("enquiries", function (q) { return websiteFormsOnly(q).eq("status", "new"); });
        jobs.conversations = count("conversations");
        jobs.newConversations = count("conversations", function (q) { return q.eq("status", "new"); });
    }
    const names = Object.keys(jobs);
    const answers = await Promise.all(names.map(function (name) { return jobs[name]; }));
    const counts = {};
    names.forEach(function (name, index) {
        counts[name] = answers[index];
    });
    Object.keys(counts).forEach(function (key) {
        if (counts[key].missing && key !== "unanswered" && key !== "newConversations") {
            setup.push(key);
        }
    });
    // The chatbot upgrade table is optional: its own notice on the dashboard
    const chatbotUpgradeMissing = counts.unanswered.missing === true;
    // Conversation status comes from separate_enquiries_chats.sql: its own notice too
    let chatSeparationMissing = false;
    if (isAdmin && counts.newConversations.missing === true) {
        chatSeparationMissing = true;
    }

    const data = {
        role: admin.role,
        sources: contentStore.getSources(),
        websiteProperties: contentStore.getProperties().length,
        websiteBlogs: contentStore.getBlogs().length,
        counts: {},
        setupNeeded: setup,
        chatbotUpgradeMissing: chatbotUpgradeMissing,
        chatSeparationMissing: chatSeparationMissing,
        recentEnquiries: [],
        recentConversations: [],
        activityChart: [],
        recentActivity: []
    };
    Object.keys(counts).forEach(function (key) {
        data.counts[key] = counts[key].value;
    });

    if (isAdmin) {
        const [enquiries, conversations, enquiryDays, chatDays, recent] = await Promise.all([
            websiteFormsOnly(db.from("enquiries").select("id, full_name, email, phone, property_interest, status, created_at"))
                .order("created_at", { ascending: false }).limit(6),
            db.from("admin_conversation_list").select("conversation_id, customer_name, customer_phone, message_count, started_at, last_message_at")
                .order("last_message_at", { ascending: false, nullsFirst: false }).limit(6),
            websiteFormsOnly(db.from("enquiries").select("created_at")).gte("created_at", since).limit(5000),
            db.from("conversations").select("started_at").gte("started_at", since).limit(5000),
            activity.list({ page: 1, perPage: 8 }).catch(function () { return { items: [] }; })
        ]);
        data.recentEnquiries = enquiries.data || [];
        data.recentConversations = conversations.data || [];
        const enquiryChart = perDay(enquiryDays.data, "created_at");
        const chatChart = perDay(chatDays.data, "started_at");
        data.activityChart = enquiryChart.map(function (item, index) {
            return { day: item.day, enquiries: item.count, conversations: chatChart[index].count };
        });
        data.recentActivity = recent.items;
    }
    return data;
}

module.exports = {
    summary: summary
};
