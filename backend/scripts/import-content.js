/* =====================================================================
   IMPORT THE WEBSITE FILES INTO THE DATABASE (backend/scripts/import-content.js)

   Copies the homes, blogs and chatbot FAQs that are still in the website
   files into Supabase, so they can be managed in the admin panel:
       cd backend
       npm run import-content                 (everything)
       npm run import-content -- blogs        (only one part: properties, blogs or faqs)
   Items already in the database (same slug) are skipped, so running it
   twice is safe and never overwrites edits made in the admin panel.
   The same import is on the admin dashboard ("Import website data").
   ===================================================================== */
const config = require("../config");
const importer = require("../services/admin/import.admin.js");

async function main() {
    if (!config.supabase.isConfigured) {
        console.log("FAIL  Supabase is not configured. Set SUPABASE_URL and the secret server key in backend/.env.");
        process.exit(1);
    }
    let parts = process.argv.slice(2);
    if (parts.length === 0) {
        parts = importer.PARTS;
    }
    const report = await importer.importContent(null, parts);
    Object.keys(report).forEach(function (part) {
        const item = report[part];
        console.log("OK    " + part + ": " + item.added + " added, " + item.skipped + " already in the database (" + item.inFile + " in the file)");
    });
    console.log("\nRestart the backend (node server.js) or wait a minute: the website then shows the database content.");
}

main().catch(function (error) {
    console.log("FAIL  " + error.message);
    process.exit(1);
});
