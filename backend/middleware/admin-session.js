/* =====================================================================
   ADMIN SESSION (backend/middleware/admin-session.js)

   Protects every /api/admin/... address. A request is allowed when:
      1. it carries a valid login cookie (set by POST /api/admin/auth/login),
         and the person is an ACTIVE row in admin_users, with a role that
         is allowed for this address;  or
      2. (scripts only) it sends the ADMIN_API_KEY from backend/.env in the
         x-admin-key header - this counts as an "admin".

   The cookies:
      abi_admin_at  short-lived access token  (about 1 hour)
      abi_admin_rt  refresh token             (used to get a new access token)
   Both are httpOnly (JavaScript cannot read them), SameSite=Strict (other
   websites cannot send them) and Secure on the live https site.

   CSRF protection: every request that CHANGES something must also send the
   header  X-Requested-With: abi-admin  (other websites cannot add it).
   ===================================================================== */
const crypto = require("crypto");
const config = require("../config");
const AppError = require("../utils/app-error.js");
const auth = require("../services/admin-auth.service.js");

const ACCESS_COOKIE = "abi_admin_at";
const REFRESH_COOKIE = "abi_admin_rt";
const COOKIE_PATH = "/api/admin";

// "a=1; b=2" -> { a: "1", b: "2" }
function readCookies(req) {
    const cookies = {};
    String(req.get("cookie") || "").split(";").forEach(function (part) {
        const index = part.indexOf("=");
        if (index > 0) {
            const name = part.slice(0, index).trim();
            try {
                cookies[name] = decodeURIComponent(part.slice(index + 1).trim());
            } catch (error) {
                cookies[name] = "";
            }
        }
    });
    return cookies;
}

function cookieOptions(maxAgeMs) {
    return {
        httpOnly: true,
        sameSite: "strict",
        secure: config.admin.cookieSecure,
        path: COOKIE_PATH,
        maxAge: maxAgeMs
    };
}

function setSessionCookies(res, session) {
    const accessMs = Math.max(60, Number(session.expires_in) || 3600) * 1000;
    res.cookie(ACCESS_COOKIE, session.access_token, cookieOptions(accessMs));
    res.cookie(REFRESH_COOKIE, session.refresh_token, cookieOptions(config.admin.sessionDays * 24 * 60 * 60 * 1000));
}

function clearSessionCookies(res) {
    res.clearCookie(ACCESS_COOKIE, cookieOptions(0));
    res.clearCookie(REFRESH_COOKIE, cookieOptions(0));
}

function sameKey(given, expected) {
    const a = crypto.createHash("sha256").update(String(given)).digest();
    const b = crypto.createHash("sha256").update(String(expected)).digest();
    return crypto.timingSafeEqual(a, b);
}

// Requests that change data must carry the X-Requested-With header
function checkCsrf(req) {
    if (req.method === "GET" || req.method === "HEAD" || req.method === "OPTIONS") {
        return;
    }
    if (req.get("x-requested-with") !== "abi-admin") {
        throw new AppError(403, "Request blocked (missing X-Requested-With header).", "csrf");
    }
}

/* Works out who is calling. Returns the admin row (with req.accessToken set),
   or throws 401 (not logged in) / 403 (not an admin). */
async function identify(req, res) {
    // 1. Scripts: the ADMIN_API_KEY header (only when it is set in .env)
    const apiKey = req.get("x-admin-key");
    if (apiKey && config.admin.isConfigured) {
        if (!sameKey(apiKey, config.admin.apiKey)) {
            throw new AppError(401, "Admin key is wrong.", "admin_unauthorized");
        }
        return { user_id: null, email: "api-key", full_name: "API key", role: "admin", is_active: true };
    }

    // 2. The login cookies
    const cookies = readCookies(req);
    let token = cookies[ACCESS_COOKIE] || "";
    let user = await auth.userFromToken(token);
    if (!user && cookies[REFRESH_COOKIE]) {
        const session = await auth.refreshSession(cookies[REFRESH_COOKIE]);
        if (session) {
            setSessionCookies(res, session);
            token = session.access_token;
            user = session.user;
        }
    }
    if (!user) {
        clearSessionCookies(res);
        throw new AppError(401, "Please log in to the admin panel.", "not_logged_in");
    }

    const admin = await auth.findAdmin(user.id);
    if (!admin || !admin.is_active) {
        clearSessionCookies(res);
        throw new AppError(403, "This account does not have access to the admin panel.", "not_admin");
    }
    req.accessToken = token;
    return admin;
}

/* requireAdmin()                -> any active admin user (admin or editor)
   requireAdmin(["admin"])       -> only the "admin" role */
function requireAdmin(allowedRoles) {
    return async function (req, res, next) {
        try {
            checkCsrf(req);
            const admin = await identify(req, res);
            if (allowedRoles && allowedRoles.indexOf(admin.role) === -1) {
                throw new AppError(403, "Your role (" + admin.role + ") cannot use this part of the admin panel.", "forbidden_role");
            }
            req.admin = admin;
            next();
        } catch (error) {
            next(error);
        }
    };
}

module.exports = {
    requireAdmin: requireAdmin,
    checkCsrf: checkCsrf,
    readCookies: readCookies,
    setSessionCookies: setSessionCookies,
    clearSessionCookies: clearSessionCookies,
    ACCESS_COOKIE: ACCESS_COOKIE,
    REFRESH_COOKIE: REFRESH_COOKIE
};
