/* =====================================================================
   ADMIN LOGIN SERVICE (backend/services/admin-auth.service.js)

   Who may use the admin panel:
      - the password is checked by Supabase Auth (auth.users)
      - the person must ALSO have an active row in the admin_users table
        (created with:  npm run create-admin -- email "password" "Name")
   Roles: "admin" (everything) and "editor" (content only).

   Also: change password, and the admin users list (admins only).
   ===================================================================== */
const crypto = require("crypto");
const { database, authClient, isMissingTable } = require("../utils/supabase.js");
const AppError = require("../utils/app-error.js");

const ROLES = ["admin", "editor"];

// Short memory of checked tokens and admin rows, so every click in the panel
// does not ask Supabase again. Change 60 to remember for more/fewer seconds.
const CACHE_SECONDS = 60;
const tokenCache = {};   // sha256(token) -> { user, time }
const adminCache = {};   // user id -> { admin, time }

function hash(textValue) {
    return crypto.createHash("sha256").update(String(textValue)).digest("hex");
}

function requireDatabase() {
    const db = database();
    if (!db) {
        throw new AppError(503, "Supabase is not set up on the server (backend/.env).", "db_not_configured");
    }
    return db;
}

function setupError(error) {
    if (isMissingTable(error)) {
        return new AppError(503, "The admin panel tables are missing. Run backend/supabase/admin_cms.sql in Supabase first.", "admin_tables_missing");
    }
    return new AppError(500, "Could not read the admin users: " + error.message, "db_error");
}

// The admin_users row of a Supabase user (null if they are not an admin)
async function findAdmin(userId, skipCache) {
    const cached = adminCache[userId];
    if (!skipCache && cached && Date.now() - cached.time < CACHE_SECONDS * 1000) {
        return cached.admin;
    }
    const result = await requireDatabase().from("admin_users").select("*").eq("user_id", userId).maybeSingle();
    if (result.error) {
        throw setupError(result.error);
    }
    adminCache[userId] = { admin: result.data, time: Date.now() };
    return result.data;
}

function forgetAdmin(userId) {
    delete adminCache[userId];
}

// Public part of an admin (never the password or tokens)
function publicAdmin(admin) {
    return {
        id: admin.user_id,
        email: admin.email,
        fullName: admin.full_name,
        role: admin.role,
        isActive: admin.is_active,
        lastLoginAt: admin.last_login_at,
        createdAt: admin.created_at
    };
}


/* ---------- LOGIN / TOKENS ---------- */

// Checks the email and password. Returns { session, admin }.
async function login(email, password) {
    requireDatabase();
    const client = authClient();
    const result = await client.auth.signInWithPassword({ email: email, password: password });
    if (result.error || !result.data.session) {
        throw new AppError(401, "The email or password is not correct.", "login_failed");
    }

    const session = result.data.session;
    const admin = await findAdmin(session.user.id, true);
    if (!admin || !admin.is_active) {
        await signOut(session.access_token);
        throw new AppError(403, "This account does not have access to the admin panel.", "not_admin");
    }

    await database().from("admin_users").update({ last_login_at: new Date().toISOString() }).eq("user_id", admin.user_id);
    return { session: session, admin: admin };
}

// The Supabase user of an access token, or null if it is wrong or expired
async function userFromToken(accessToken) {
    if (!accessToken) {
        return null;
    }
    const key = hash(accessToken);
    const cached = tokenCache[key];
    if (cached && Date.now() - cached.time < CACHE_SECONDS * 1000) {
        return cached.user;
    }
    const result = await requireDatabase().auth.getUser(accessToken);
    if (result.error || !result.data.user) {
        return null;
    }
    // Forget old entries now and then
    Object.keys(tokenCache).forEach(function (oldKey) {
        if (Date.now() - tokenCache[oldKey].time > CACHE_SECONDS * 1000) {
            delete tokenCache[oldKey];
        }
    });
    tokenCache[key] = { user: result.data.user, time: Date.now() };
    return result.data.user;
}

// A new session from the refresh token (or null if it was used or expired)
async function refreshSession(refreshToken) {
    if (!refreshToken) {
        return null;
    }
    const client = authClient();
    if (!client) {
        return null;
    }
    const result = await client.auth.refreshSession({ refresh_token: refreshToken });
    if (result.error || !result.data.session) {
        return null;
    }
    return result.data.session;
}

// Ends the session on the Supabase side too (the tokens stop working)
async function signOut(accessToken) {
    if (!accessToken) {
        return;
    }
    delete tokenCache[hash(accessToken)];
    try {
        await requireDatabase().auth.admin.signOut(accessToken, "local");
    } catch (error) {
        // Already expired: nothing to do
    }
}


/* ---------- PASSWORD ---------- */

function checkNewPassword(password) {
    if (typeof password !== "string" || password.length < 10 || password.length > 128) {
        throw new AppError(400, "The new password must be 10 to 128 characters long.", "weak_password");
    }
    if (!/[a-zA-Z]/.test(password) || !/[0-9]/.test(password)) {
        throw new AppError(400, "The new password must contain letters and numbers.", "weak_password");
    }
}

async function changePassword(admin, currentPassword, newPassword) {
    checkNewPassword(newPassword);
    const check = await authClient().auth.signInWithPassword({ email: admin.email, password: String(currentPassword || "") });
    if (check.error) {
        throw new AppError(400, "Your current password is not correct.", "wrong_password");
    }
    await signOut(check.data.session.access_token);
    const result = await requireDatabase().auth.admin.updateUserById(admin.user_id, { password: newPassword });
    if (result.error) {
        throw new AppError(500, "Could not change the password: " + result.error.message, "auth_error");
    }
}


/* ---------- ADMIN USERS (admins only) ---------- */

async function listAdmins() {
    const result = await requireDatabase().from("admin_users").select("*").order("created_at", { ascending: true });
    if (result.error) {
        throw setupError(result.error);
    }
    return result.data.map(publicAdmin);
}

async function countActiveAdmins() {
    const result = await requireDatabase().from("admin_users").select("user_id", { count: "exact", head: true })
        .eq("role", "admin").eq("is_active", true);
    if (result.error) {
        throw setupError(result.error);
    }
    return result.count;
}

// Finds a Supabase Auth user by email (looks through the user pages)
async function findAuthUserByEmail(email) {
    const db = requireDatabase();
    for (let page = 1; page <= 20; page++) {
        const result = await db.auth.admin.listUsers({ page: page, perPage: 200 });
        if (result.error) {
            throw new AppError(500, "Could not read the users: " + result.error.message, "auth_error");
        }
        const found = result.data.users.find(function (user) {
            return String(user.email || "").toLowerCase() === email;
        });
        if (found) {
            return found;
        }
        if (result.data.users.length < 200) {
            break;
        }
    }
    return null;
}

// Creates the login (or reuses an existing one) and gives it admin panel access
async function createAdmin(details) {
    const email = String(details.email || "").trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || email.length > 200) {
        throw new AppError(400, "Please enter a valid email address.", "invalid_input");
    }
    if (ROLES.indexOf(details.role) === -1) {
        throw new AppError(400, "Role must be admin or editor.", "invalid_input");
    }
    checkNewPassword(details.password);
    const db = requireDatabase();

    let user = null;
    const created = await db.auth.admin.createUser({ email: email, password: details.password, email_confirm: true });
    if (created.error) {
        user = await findAuthUserByEmail(email);
        if (!user) {
            throw new AppError(400, "Could not create the login: " + created.error.message, "auth_error");
        }
        // The login already existed: set the new password so the person can log in with it
        await db.auth.admin.updateUserById(user.id, { password: details.password });
    } else {
        user = created.data.user;
    }

    const row = {
        user_id: user.id,
        email: email,
        full_name: String(details.fullName || "").trim().slice(0, 120),
        role: details.role,
        is_active: true
    };
    const saved = await db.from("admin_users").upsert(row, { onConflict: "user_id" }).select("*").single();
    if (saved.error) {
        throw setupError(saved.error);
    }
    forgetAdmin(user.id);
    return publicAdmin(saved.data);
}

/* ---------- MY PROFILE ----------
   Every admin user may change their OWN display name (shown in the top
   bar and the activity log). Role, email and on/off stay with admins. */
async function updateOwnProfile(currentAdmin, fullName) {
    if (!currentAdmin.user_id) {
        throw new AppError(400, "The API key has no profile to change.", "invalid_input");
    }
    const name = String(fullName === undefined || fullName === null ? "" : fullName).trim();
    if (name.length < 2 || name.length > 120) {
        throw new AppError(400, "Name: please enter 2 to 120 characters.", "invalid_input");
    }
    const saved = await requireDatabase().from("admin_users").update({ full_name: name })
        .eq("user_id", currentAdmin.user_id).select("*").single();
    if (saved.error) {
        throw setupError(saved.error);
    }
    forgetAdmin(currentAdmin.user_id);
    return publicAdmin(saved.data);
}

async function updateAdmin(currentAdmin, userId, changes) {
    const db = requireDatabase();
    const existing = await findAdmin(userId, true);
    if (!existing) {
        throw new AppError(404, "Admin user not found.", "not_found");
    }
    const update = {};
    if (changes.fullName !== undefined) {
        update.full_name = String(changes.fullName).trim().slice(0, 120);
    }
    if (changes.role !== undefined) {
        if (ROLES.indexOf(changes.role) === -1) {
            throw new AppError(400, "Role must be admin or editor.", "invalid_input");
        }
        update.role = changes.role;
    }
    if (changes.isActive !== undefined) {
        update.is_active = changes.isActive === true;
    }

    // Never lock everyone out: the last active admin cannot be demoted or switched off
    const losesAdmin = existing.role === "admin" && existing.is_active &&
        ((update.role && update.role !== "admin") || update.is_active === false);
    if (losesAdmin && (await countActiveAdmins()) <= 1) {
        throw new AppError(400, "There must always be at least one active admin.", "last_admin");
    }
    if (userId === currentAdmin.user_id && update.is_active === false) {
        throw new AppError(400, "You cannot switch off your own account.", "self_disable");
    }

    const saved = await db.from("admin_users").update(update).eq("user_id", userId).select("*").single();
    if (saved.error) {
        throw setupError(saved.error);
    }
    forgetAdmin(userId);
    return publicAdmin(saved.data);
}

async function setPasswordFor(userId, newPassword) {
    checkNewPassword(newPassword);
    const existing = await findAdmin(userId, true);
    if (!existing) {
        throw new AppError(404, "Admin user not found.", "not_found");
    }
    const result = await requireDatabase().auth.admin.updateUserById(userId, { password: newPassword });
    if (result.error) {
        throw new AppError(500, "Could not set the password: " + result.error.message, "auth_error");
    }
}

module.exports = {
    ROLES: ROLES,
    login: login,
    userFromToken: userFromToken,
    refreshSession: refreshSession,
    signOut: signOut,
    findAdmin: findAdmin,
    publicAdmin: publicAdmin,
    changePassword: changePassword,
    updateOwnProfile: updateOwnProfile,
    listAdmins: listAdmins,
    createAdmin: createAdmin,
    updateAdmin: updateAdmin,
    setPasswordFor: setPasswordFor,
    findAuthUserByEmail: findAuthUserByEmail
};
