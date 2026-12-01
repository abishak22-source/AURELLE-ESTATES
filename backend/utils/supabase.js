/* =====================================================================
   SUPABASE CLIENTS (backend/utils/supabase.js)

   One shared database connection for the whole backend, made with the
   SECRET server key from backend/.env. This key must never reach the
   browser: only backend files may require this file.

   database()    -> the shared client (null if Supabase is not set up)
   authClient()  -> a NEW client for one login / token refresh, so two
                    admins logging in at the same moment never share state
   ===================================================================== */
const { createClient } = require("@supabase/supabase-js");
const config = require("../config");

const OPTIONS = { auth: { persistSession: false, autoRefreshToken: false } };
let shared = null;

function database() {
    if (!config.supabase.isConfigured) {
        return null;
    }
    if (!shared) {
        shared = createClient(config.supabase.url, config.supabase.serviceRoleKey, OPTIONS);
    }
    return shared;
}

function authClient() {
    if (!config.supabase.isConfigured) {
        return null;
    }
    return createClient(config.supabase.url, config.supabase.serviceRoleKey, OPTIONS);
}

// "Could not find the table ... in the schema cache" = the SQL file was not run yet
function isMissingTable(error) {
    if (!error) {
        return false;
    }
    const message = String(error.message || "");
    return error.code === "42P01" || error.code === "PGRST205" || message.indexOf("schema cache") !== -1 ||
        message.indexOf("does not exist") !== -1;
}

module.exports = {
    database: database,
    authClient: authClient,
    isMissingTable: isMissingTable
};
