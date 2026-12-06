# Macro: calorie and macro tracker (web app for iPhone)

A free, private calorie and macro tracker that runs in Safari and installs on your Home Screen like a normal app.

## What it does
- Barcode scanning with the iPhone camera. Products are looked up in Open Food Facts, with USDA as a second source, and then saved on your phone so they work offline next time.
- If a product isn't found, you type its values once from the label, linked to the barcode.
- Search covers your own foods first, then USDA generic foods (needs a free key), then Open Food Facts packaged foods.
- Also included: quick add, custom foods, recipes (per-serving maths), meal templates, copy yesterday, favourites, smart recents, and undo after delete.
- My Plan builds daily calorie, protein, carb, fat, fibre and water targets. It uses Mifflin-St Jeor, or Katch-McArdle when you enter body fat, and enforces safety floors. It also has a projected weight chart, manual adjustment, and a weekly check-in that suggests changes but never applies them on its own.
- Progress shows calories against target, average macros, streaks, a weight trend with a 7-day average, a nutrient report and your plan history.
- **Meal photos and photo diary:** tap the camera on any meal to take or choose a photo of what you ate. Photos show on that meal and are collected day by day in Progress → Photo diary. Tap one to see it full screen, with that meal's calories and foods, and jump to that day.
- **Product pictures:** scanned products save their package picture from Open Food Facts, and it shows in your log, search and history, offline too. You can also add your own photo of any product, for example ones you typed in from the label.
- **Photo reading (AI, optional):** take a photo of a nutrition label and the numbers are filled in for you to check and save, or take a photo of your plate for an estimate of each item, its grams and its macros, which you can adjust before adding. This uses Google's free Gemini AI with your own free key from aistudio.google.com/apikey (Settings → Photo reading). Photos you read are sent to Google, and on the free tier Google may use them to improve its products. You can also type what you ate with grams, e.g. "200 g rice, 150 g chicken breast", and the macros are worked out using your exact amounts. Foods you've saved from a label are recognised when you type or photograph them, and their exact label values are used. You can also attach a label, or pick a saved food, for any item in an estimate. Nothing is logged until you confirm it.
- **Restaurants:** browse 80+ Saudi and international chains in the Kingdom (Al Baik, Kudu, Herfy, Al Romansiah, Shawarmer, McDonald's, Starbucks and more), with Arabic names, or type any restaurant that isn't listed. Pick a menu item or type what you ordered, and Google AI searches for the restaurant's published calories, which Saudi chains must display. It falls back to a clearly labelled estimate when no official figure exists. Items are saved, so ordering them again is instant and works offline. "Load the menu" fetches a chain's current menu items.
- You can export to CSV, back up and restore everything as JSON (photos included), and use the app in light or dark mode.

Everything except photo reading and online lookups works offline. Not possible in a web app: Apple Health sync, Home Screen widgets and iCloud sync. Use **Back up** in Settings to keep a copy of your data.

## Put it on your iPhone (about 10 minutes, free)
1. **Create a GitHub account** at github.com, if you don't have one.
2. **New repository:** click **+ → New repository**, name it `macro`, set it to **Public**, and click **Create repository**.
3. **Upload the files:** on the new repo page click **uploading an existing file**. Unzip `macro-web.zip` on your laptop, open the `macro-web` folder, select **everything inside it** (`index.html`, `styles.css`, `sw.js`, `manifest.webmanifest`, and the `js`, `vendor`, `icons` folders) and drag it onto the page. Click **Commit changes**. `index.html` must sit at the top level of the repo, not inside a sub-folder.
4. **Turn on Pages:** go to **Settings → Pages**. Under *Build and deployment* choose **Deploy from a branch**, branch **main**, folder **/ (root)**, then **Save**. After about a minute the page shows your link: `https://<your-username>.github.io/macro/`.
5. **On your iPhone:** open that link in **Safari**, tap **Share → Add to Home Screen → Add**.
6. **Open Macro from the new icon.** Always use the icon. Data entered in a Safari tab is stored separately from the Home Screen app.
7. Allow camera access the first time you scan.
8. (Optional) Get a free USDA key at https://fdc.nal.usda.gov/api-key-signup and paste it in **Settings → Food databases**. This adds generic foods such as "banana" and "chicken breast" to search.

### Updating later
To update, upload the changed files to the repo again, replacing the old ones. Raise `VERSION` in `sw.js` by one, for example `macro-v1.0.1`, or phones will keep the old cached version. Close the app fully and reopen it twice to pick up the update.

## Your data
Everything is stored on your phone (IndexedDB) and nothing is sent anywhere except barcode and search lookups to Open Food Facts and USDA. iOS keeps Home Screen web app data, but deleting the app from the Home Screen deletes its data. Back up from Settings from time to time.

## For developers
- **Every release:** bump `APP_VERSION` in `js/core.js` and `VERSION` in `sw.js` (both must change or phones keep the old copy), and add an entry at the top of `CHANGELOG.md`.
- No build step, no frameworks. ES modules: `calc.js` (all maths, pure), `db.js` (IndexedDB, photos stored as compressed JPEG blobs), `photos.js` (capture, compression, viewer, diary), `ai.js` (Gemini photo reading: label → prefilled food, meal → editable estimate; finds the current Flash model automatically), `api.js` (OFF/USDA with timeouts, retries and rate limiting), `scanner.js` (BarcodeDetector or vendored ZXing 0.21.3), `core.js` (state and UI primitives), `food.js`, `plan.js`, `views.js`, `app.js`.
- Tests: `node --test tests/calc.test.mjs` (Node 22+). They cover serving conversions, per-100 g scaling, recipe totals, BMR/TDEE/macros, safety floors, check-in logic, GTIN handling and the OFF/USDA mappers.
- Run locally with `python3 -m http.server` in this folder and open http://localhost:8000. The camera needs https or localhost.
- Plan constants are in `PLAN_CONST` in `calc.js`. The training adjustment is +0.025 to the activity multiplier per training day, and Recomp is −5%.
- Open Food Facts allows 10 searches per minute. Its text search only runs when you press Search or tap the button, while local results and USDA update as you type (300 ms debounce).
