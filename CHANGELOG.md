# Macro changelog

## 1.11.3 — 9 Dec 2026
- **Fixed: "Too many AI requests in a minute" when looking up restaurant items.**
  - If Google refuses the web search part of a request (common on free keys), Macro now asks again straight away without search, instead of giving up. It remembers this for a week, so it doesn't happen on every lookup.
  - When Google really does ask Macro to slow down, the app waits as long as Google says (up to a minute), shows a "Retrying by itself…" message, and tries again on its own.
  - A model that Google gives your free key no allowance for is skipped for a week, and the app moves on to another model.
- **One AI request at a time.** Loading a menu and tapping an item no longer hit Google together.
- **Clearer messages.** If something still fails, the error shows Google's own reason. Settings → Photo reading (AI) also shows Google's last message, to make problems easier to spot.

## 1.11.2 — 6 Dec 2026
- **Changelog and What's new screen.** Every update is now listed here. You can read it in the app under Settings → About → What's new, and from your next update on, the app tells you when an update arrives.

## 1.11.1 — 6 Dec 2026
- **Replies in your language.** Ask Macro now answers in whatever language you write each message in. Arabic gets Arabic, English gets English, and it switches back and forth with you. Food or restaurant names (like "البيك") don't flip it.
- **Arabic replies for phone-only actions.** Water, weight, saved foods and undo now reply in Arabic when you write in Arabic.
- **More Arabic water phrases.** "كوبين ماء", "كاسين", "قارورتين" and "لتر" are now understood without using the AI.

## 1.11 — 6 Dec 2026
- **Fixed:** asking Ask Macro to "remove what you just added" could delete a different entry, such as yesterday's lunch.
  - "Undo", "remove what you just added", "delete that", "تراجع" and "شيله" now reverse exactly Macro's last change, on your phone, with no AI.
  - The AI can only remove entries it just added, or ones logged in the last 15 minutes. Anything older shows a **Remove this?** card with Keep and Remove buttons.
- **Undo works any time.** Undo buttons in the chat keep working after you close and reopen it.
- **Recently deleted (new).** Settings → Recently deleted keeps every deleted log entry for 30 days, with Restore.
- **The AI sees more context:** how long ago each entry was logged, and exactly what it added last.

## 1.10 — 6 Dec 2026
- **Send photos to Ask Macro.** Use the camera button in the chat to take or pick a photo, with or without a note.
  - **Photo of a plate:** Macro estimates each item and portion, logs it, and saves the photo to your photo diary.
  - **Photo of a nutrition label:** it becomes a saved food with exact values. Add "I had 150 g" to log it too.

## 1.9 — 6 Dec 2026
- **Uses far fewer of Google's free AI requests.**
  - Text jobs use Flash-Lite, which has a bigger free daily allowance. Photos and restaurant items use Flash.
  - A model whose daily allowance is used up is skipped until 11:00 Saudi time.
  - Google Search is tried once. If your free key doesn't allow it, that's remembered for a week instead of costing two requests per lookup.
  - Fewer retries, and settings a model rejects are remembered.
- **Done on your phone with no AI:**
  - water ("500 ml water")
  - weight ("I weigh 82 kg")
  - saved foods with amounts ("150 g almarai yogurt, 60 g arabic bread")
  - typed meals you've entered before
- **Usage counter.** Settings → Photo reading (AI) shows today's AI requests, how many were saved by the shortcuts, and anything used up.

## 1.8 — 6 Dec 2026
- **Ask Macro (new).** A chat assistant you tell what you ate, and it logs it. Examples: "200 g chicken and a cup of rice for lunch", "Al Baik spicy meal yesterday", "log 500 ml water", "I weigh 82 kg", "remove the toast", "how much protein do I have left?", "what should I eat for dinner?".
  - Every change shows as a card with Undo.
  - It knows your targets, your day and your saved labels.
- **Where to find it:** the green **Ask Macro** button on Today and Search, plus Search → Ask Macro, and a meal's camera button → Tell Macro what you ate.

## 1.7 — 6 Dec 2026
- **Fixed:** the scanner could re-scan the same barcode while a product screen was open on top.
- **Fixed:** after you adjusted targets or accepted a check-in, the weekly pace, target date and later check-ins still used the old numbers.
- **More reliable AI connection.** It retries with a different setting when a model rejects one, and error messages include Google's actual reason.
- **Faster and more accurate AI.** Lookups skip the AI's thinking step, photos keep a short one, and slow web searches switch to a quick answer after about 25 seconds.
- **Smooth animations:**
  - tab and day transitions, and cards appearing one after another
  - the calorie number counts up and down
  - newly added foods light up
  - swipe pop-up screens down to close them
  - water glasses fill, and buttons and tabs spring when tapped
  - all of it switches off with Reduce Motion

## 1.6 — 6 Dec 2026
- **Faster AI replies.**
- **Fix for "Couldn't reach Google AI".** A backup connection method is tried automatically, and stray spaces in pasted keys are removed.
- **Test connection.** Settings → Photo reading (AI) → Test connection shows exactly where a problem is.

## 1.5.2 — 5 Dec 2026
- **102 restaurants.** Added Shawarma House, Lorenzo Pizza, Malek Al Tawouk, Fire Grill, Shawayet Al Khaleej, Al Iwan, Sultan Delight, Century Burger, The California Burger, Burger Boutique, Black Tap, Arby's, Al Saudi Restaurant, Al Saddah, Cabrito, Sheikh Al Mandi, Kyan, Mezaj Maghribi, Row, Drip Coffee, Elixir Bunn, The Coffee Address, EL&N and Bateel.
- **Starter menu items** for Section-B and Herfy.

## 1.5.1 — 5 Dec 2026
- **Added Deep Fries (ديب فرايز)** with starter menu items.

## 1.5 — 5 Dec 2026
- **Restaurants (new).** About 80 Saudi and international chains, searchable in English or Arabic, with categories. Any other restaurant can be added by typing its name.
  - Pick an item or type what you ordered, and the AI looks for the restaurant's published calories ("Official") or estimates them ("AI estimate").
  - Items are saved, so the next time is instant and works offline.
  - **Load the menu** pulls a chain's current menu.

## 1.4 — 5 Dec 2026
- **Your saved labels are used automatically.** When you type or photograph a meal, foods you've saved a label for use the exact label values (marked ✓ label).
- **Add label** on any estimated item: snap its label or pick one of your saved foods.

## 1.3.1 — 5 Dec 2026
- **Fixed:** updates could load old cached files on the phone. Updates now come through after a reopen or two.

## 1.3 — 5 Dec 2026
- **Type what you ate, with grams**, e.g. "200 g rice, 150 g chicken", and the macros are worked out using your exact amounts.
- **Fix wrong guesses.** Change any item's grams in an estimate, or type a correction and tap Redo.
- **Version number** shown in Settings → About.

## 1.2 — 5 Dec 2026
- **Photo reading with Google's free AI** (needs a free key from aistudio.google.com/apikey).
  - **Nutrition label photo:** the numbers are filled into a new food for you to check.
  - **Plate photo:** an editable estimate of each item, its grams and macros.

## 1.1 — 5 Dec 2026
- **Meal photos and photo diary.** Use the camera on any meal, and browse your photos day by day in Progress → Photo diary.
- **Product pictures** from Open Food Facts, shown in your log and search and available offline, plus your own package photos.
- **Backups include photos.**

## 1.0 — 5 Dec 2026
- **First release.** A free, private calorie and macro tracker that installs on the iPhone Home Screen and works offline.
  - Barcode scanning (Open Food Facts, with USDA as backup), the not-found label flow, and a product cache.
  - Search (your foods, USDA generic foods, Open Food Facts), quick add, custom foods, recipes, meal templates, copy yesterday, favourites, smart recents and undo.
  - My Plan: body stats, goal and full macro targets (Mifflin-St Jeor or Katch-McArdle, with safety floors), a projection chart, manual adjust, and a weekly check-in that suggests changes.
  - Progress charts, weight trend, nutrient report and plan history.
  - Water tracking, CSV export, JSON backup and restore, metric or imperial units, light and dark mode.
