/* =====================================================================
   CREATE AN ADMIN LOGIN (backend/scripts/create-admin.js)

   Run it once after the SQL files, to make your own admin account:
       cd backend
       npm run create-admin -- you@example.com "A-strong-password-123" "Your Name"
   Optional 4th value: editor  (default: admin)

   - The password is stored by Supabase Auth (never in a file or table here).
   - It must be 10+ characters with letters and numbers.
   - Running it again for the same email sets the new password and role.
   Then open http://localhost:5000/admin/ and log in.
   ===================================================================== */
const config = require("../config");
const auth = require("../services/admin-auth.service.js");

async function main() {
    const email = process.argv[2];
    const password = process.argv[3];
    const fullName = process.argv[4] || "";
    const role = process.argv[5] || "admin";

    if (!config.supabase.isConfigured) {
        console.log("FAIL  Supabase is not configured. Set SUPABASE_URL and the secret server key in backend/.env.");
        process.exit(1);
    }
    if (!email || !password) {
        console.log("Usage: npm run create-admin -- you@example.com \"A-strong-password-123\" \"Your Name\" [admin|editor]");
        process.exit(1);
    }

    const admin = await auth.createAdmin({ email: email, password: password, fullName: fullName, role: role });
    console.log("OK    " + admin.email + " can now log in to the admin panel as " + admin.role + ".");
    console.log("      Open http://localhost:" + config.port + "/admin/ (start the server first: node server.js)");
}

main().catch(function (error) {
    console.log("FAIL  " + error.message);
    process.exit(1);
});
