# ABI Estates — Chennai Homes

This is a static, multi-page real-estate website built with HTML, CSS and plain JavaScript. It does not use a front-end framework or a build step.

## Learn the project

Start with [`docs/PROJECT-WALKTHROUGH.md`](docs/PROJECT-WALKTHROUGH.md) for the folder map, page-by-page tour, HTML/CSS/JavaScript flow, responsive image sizing, and enquiry form connections. Then copy the study prompt from [`docs/LEARNING-PROMPT.md`](docs/LEARNING-PROMPT.md) into ChatGPT to work through the code as a beginner.

## Folder map

```text
RLS Landing page/
├── index.html              Home page and its sections
├── PAGES/                  One folder and index.html for each inner page, including property details
├── CSS/                    Site styles, split by responsibility
├── JS/                     Shared scripts, page scripts and sample home data
├── IMAGES/                 WebP photos in several width variants, icons/ and SVG drawings
├── backend/                Node.js API for property search and enquiries
└── docs/                   Project guide and the ChatGPT study prompt
```

The existing `PAGES`, `CSS`, `JS`, and `IMAGES` names are kept because the HTML, CSS and JavaScript already refer to those paths. `docs/` is the learning area; read it before changing paths or moving source files.

## Run it locally

Open the project folder in VS Code and use the Live Server extension to serve `index.html`. In a second terminal, start the API with `cd backend`, `npm install`, and `node server.js`. The Find a Home page calls `http://localhost:5000/api/properties`; update `apiBaseUrl` in `JS/site-config.js` when the API is deployed elsewhere.

`backend/.env` (never commit it; it is git-ignored) needs: `PORT=5000`, `ANTHROPIC_API_KEY` (AI chat, from platform.claude.com), `SUPABASE_URL` + server-only `SUPABASE_SECRET_KEY` (or a legacy `SUPABASE_SERVICE_ROLE_KEY`) for enquiries and chat sessions, `EMAIL_USER` + `EMAIL_PASS` + `OWNER_EMAIL` (Gmail SMTP). Do not use a `sb_publishable_...` key for backend database writes. Optional: `ALLOWED_ORIGINS=https://your-site.com` to allow only your website to call the API. When the server starts it prints which parts are ON; `http://localhost:5000/api/health` shows the same.

API endpoints: `GET /` (running check), `GET /api/health`, `GET /api/properties`, `GET /api/properties/:slug`, `POST /api/enquiry` (validated, 5 per minute, repeated identical enquiries within 10 minutes are not saved twice), `POST /api/chat` (AI assistant, 20 per minute), `GET /test-email` (only from the server computer itself).

## Where to edit common things

- Page text and section order: `index.html` or the matching `PAGES/<page>/index.html`.
- Colours, fonts, rounded corners, shadows and shared spacing: `CSS/variables.css`.
- The premium look (cards, glass panels, icons, footer): `CSS/premium.css`, loaded last.
- Home/property sample content: `JS/properties-data.js`.
- Menu, footer and business contact details: `JS/site-config.js`.
- Search results, property detail pages and the backend API share entries from `JS/properties-data.js`.
- Shared interactions: `JS/core.js`; home-only interactions: `JS/home.js`.
- Responsive layout: `CSS/responsive.css`.
- Contact-form flow: `JS/enquiry.js` and the `data-enquiry-form` forms.
- AI chat assistant ("ABI Property Assistant": asks name, phone, budget, property type and location one at a time, sends the lead to `/api/enquiry`, answers from the website data if the AI is offline; chat button bottom-right on every page): window and behaviour in `JS/chatbot.js` (loaded by `JS/core.js` part 13), look in `CSS/premium.css` part 19. The AI runs on the server (Anthropic Claude API): `backend/services/chat.service.js` (instructions, property search tools, answer format), `backend/services/ai.service.js` (the only file that calls the AI), `backend/services/knowledge.service.js` (company, contact and offer facts from `JS/site-config.js` and the About/Approach/Contact text) and `backend/services/property.service.js` (searches `JS/properties-data.js`). It needs `ANTHROPIC_API_KEY=...` in `backend/.env`; restart the server after changing homes or site-config. Chat enquiries go to the existing `/api/enquiry`.
- Backend layout: `backend/server.js` starts `backend/app.js`; settings in `backend/config/`, URLs in `backend/routes/`, request handling in `backend/controllers/`, the real work in `backend/services/`, limits/checks/errors in `backend/middleware/`. `GET /api/health` shows which parts are set up (AI, database, email) without showing secrets.
- Flash offer ("🔥 FLASH OFFER" tab + popup on every page): offer text in `JS/site-config.js` (`flashOffer`), built by `JS/core.js` part 12, look in `CSS/premium.css` part 18, movement in `CSS/animations.css`. "Get This Deal" opens the Contact page enquiry form with the message filled in. The saving, offer price, perks and end date are sample values.
- Home page, page 1 ("1. WELCOME HERO SECTION" in `index.html`): main heading, short description and ONE search panel (location, type, bedrooms and the Search button together) on the left; the welcoming property advisor in a green blazer (transparent cutout `IMAGES/hero-assistant-900.webp` / `-520.webp`, CSS in `CSS/premium.css` part 22a) on the right. Look in `CSS/premium.css` part 4 (laptops/tablets/phones in part 15). Search opens the Find a home page with the filters (`JS/home.js` part 2).
- Home page, page 2: "2. THE COLLECTION SECTION" (sideways-scrolling cards with arrows and tabs Featured / Under ₹2 Cr / All homes), "3. SPECIAL OFFERS SECTION" (cards built from `flashOffer` and `launchOffer` in `JS/site-config.js`) and "4. CUSTOMER REVIEWS SECTION" (built from `customerReviews` in `JS/site-config.js`; only add real reviews, the list starts empty). Code: `JS/home.js` parts 1, 2, 6 and 7; look: `CSS/premium.css` part 20.
- Affordable homes: every home at or below `affordableLimitCr` (`JS/site-config.js`, default 2 = ₹2 Cr) gets a green "Under ₹2 Cr" badge (`JS/core.js`, property card).
- Nearby facilities: `JS/nearby-data.js` lists the facility types (parks, schools, hospitals, airport, rail, bus, IT parks, business hubs, shopping, dining) and well-known places per neighbourhood. Property cards show small "Nearby" chips; the property details page shows a "What's nearby" grid. Distances are never typed in: every chip and box links to Google Maps, which shows the real nearest places and distances. Check the place names before going live.
- Fonts: Playfair Display (headings) + Manrope (everything else), loaded in the `<head>` of every page and named in `CSS/variables.css`. Site-wide text sizes, weights and prices: `CSS/premium.css` part 20h.
- The quick enquiry form is in the Contact section ("8. CONTACT SECTION"). The longer "Our approach" text lives on its own page.
- Home page, page 3: "5. NEARBY FACILITIES SECTION" (photos `IMAGES/nearby-*-800.webp`, credited on the Credits page; links open Google Maps for real distances; the neighbourhood drop-down is in `JS/home.js` part 8) and "6. APPROVALS & REGISTRATION SECTION" (TNRERA, CMDA, DTCP, EC, patta and building approval, with links to the official sites, plus a 6-step registration guide). It is general guidance and does not claim any home has these approvals.
- Header logo: one image on every page, `IMAGES/abi-estates-logo.webp` (the ABI ESTATES lockup from `IMAGES/abi-estates-banner.png`, transparent background). Size: `.brand-logo` in `CSS/premium.css` part 24. The footer still uses the small mark + text.
- Responsive fixes (tested at 320, 375, 425, 768, 1024, 1440 and 1920px): `CSS/premium.css` part 25. On screens wider than 1440px the content of every section stops at `--content-max` (1232px) and stays centred; the header menu stays on one line from 901px to 1180px; on phones the property and review sliders show one centred card with the arrows underneath.
- Chatbot database (Supabase): every chat message is saved the moment it is sent. Tables `customers` -> `conversations` -> `chat_messages` (created by `backend/supabase/chat_database.sql`, Row Level Security on, server-only access). The chatbot asks the full name, then the mobile number, then the normal AI chat starts; messages go to `POST /api/chat/messages` (numbered `seq`, saved in order, retried if the server is unreachable, never duplicated) and the customer to `POST /api/chat/lead`. Restart / close starts a new conversation for the same customer (old ones are kept). Admin API (header `x-admin-key: <ADMIN_API_KEY>`): `GET /api/admin/conversations`, `/api/admin/conversations/:id`, `/api/admin/customers`, `/api/admin/customers/:id`. Check the setup with `cd backend` then `npm run check-db` (or `npm run check-db:write` to save one test conversation). Code: `backend/services/chat-store.service.js`, `backend/routes/chat-store.routes.js`, `JS/chatbot.js` part 2b. The older `/api/chat-session` route and `chat_sessions` table are no longer used by the chatbot.
- Spacing and corners: card/panel corners come from `--radius-small` (4px), `--radius` (8px) and `--radius-large` (12px) in `CSS/variables.css`. Section spacing for every page is in `CSS/premium.css` part 21 (change `.page-section` there to make inner pages tighter or roomier).
- Small content blocks (part 21): short "points" lists under the photo sections (Approach, Properties, Search, Contact), neighbourhood links on About (each opens Find a home for that area), "Four checks before you buy" on Blogs, "Before you buy" next to the reviews note on the home page, and "Similar homes" on every property details page (`JS/property-details.js`, same area first, then same type).
- Flat offer popup banner (home page, once per browser session): text, prices and photo in `index.html` part 10, look in `CSS/premium.css` part 17, open/close in `JS/home.js` part 5. Its project name, RERA number and prices are placeholders: replace them with the real project.

## Important data distinction

The 128 residences (9 featured homes plus 14–16 homes for each of the nine locations) are sample listings in `JS/properties-data.js`. Photographs are reused and representative. The Node API imports that shared catalog and its `homeMatchesFilters()` rule, and filters results by location, property type and bedrooms (1–4 BHK exactly, or 5+ BHK). The Find a home page uses the same rule in the browser, so it shows only the matching homes even when the backend is not running; these are not database-backed live listings. Enquiry submissions are also handled by the backend and use Supabase and email when those credentials are configured. See the walkthrough for details.
