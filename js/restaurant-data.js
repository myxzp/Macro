// Restaurants in Saudi Arabia. Item names are starting suggestions only (menus change);
// calories are never stored here — they are looked up / estimated when you pick an item.
// [id, English name, Arabic name, category, [popular items]]
export const CATS = [
  ['saudi', 'Saudi favourites'], ['burgers', 'Burgers'], ['chicken', 'Chicken'], ['pizza', 'Pizza & Italian'],
  ['arabic', 'Arabic, Mandi & grills'], ['coffee', 'Coffee & bakery'], ['dessert', 'Desserts & sweets'],
  ['casual', 'Casual dining'], ['asian', 'Asian'], ['healthy', 'Healthy & juices'],
];

const R = [
  // Saudi chains
  ['albaik', 'Al Baik', 'البيك', 'saudi', ['Chicken Meal (4 pieces)', 'Spicy Chicken Meal (4 pieces)', 'Chicken Nuggets Meal (10 pieces)', 'Chicken Fillet Sandwich', 'Big Baik Sandwich', 'Shrimp Meal', 'Fish Fillet Meal', 'Garlic Sauce', 'French Fries']],
  ['kudu', 'Kudu', 'كودو', 'saudi', []],
  ['herfy', 'Herfy', 'هرفي', 'saudi', []],
  ['altazaj', 'Al Tazaj', 'الطازج', 'saudi', ['Half Grilled Chicken', 'Quarter Grilled Chicken']],
  ['maestro', 'Maestro Pizza', 'مايسترو بيتزا', 'saudi', ['Margherita Pizza (medium)', 'Pepperoni Pizza (medium)']],
  ['shawarmer', 'Shawarmer', 'شاورمر', 'saudi', ['Chicken Shawarma Sandwich', 'Meat Shawarma Sandwich', 'Chicken Shawarma Plate']],
  ['hamburgini', 'Hamburgini', 'همبرجيني', 'saudi', []],
  ['burgerizzr', 'Burgerizzr', 'برقرايزر', 'saudi', []],
  ['sectionb', 'Section-B', 'سكشن بي', 'saudi', []],
  ['romansiah', 'Al Romansiah', 'الرومانسية', 'saudi', ['Chicken Mandi (quarter)', 'Lamb Mandi', 'Chicken Kabsa']],
  ['mamanoura', 'Mama Noura', 'ماما نورة', 'saudi', ['Chicken Shawarma Sandwich', 'Fresh Orange Juice']],
  ['najdvillage', 'Najd Village', 'قرية نجد', 'saudi', ['Lamb Kabsa', 'Jareesh', 'Saleeg']],
  ['najdiyah', 'Al Najdiyah', 'النجدية', 'saudi', []],
  ['shawayahouse', 'Shawaya House', 'بيت الشواية', 'saudi', ['Half Grilled Chicken with Rice']],
  ['steakhouse', 'Steak House', 'ستيك هاوس', 'saudi', []],
  ['hashibasha', 'Hashi Basha', 'حاشي باشا', 'saudi', []],
  ['shrimpnation', 'Shrimp Nation', 'شرمب نيشن', 'saudi', []],
  ['lusin', 'Lusin', 'لوسين', 'saudi', []],
  ['barns', "Barn's", 'بارنز', 'saudi', ['Spanish Latte', 'Iced Spanish Latte', 'Cappuccino']],
  ['drcafe', 'Dr.Cafe Coffee', 'د.كيف', 'saudi', ['Spanish Latte', 'Caffe Latte']],
  ['halfmillion', 'Half Million', 'هاف مليون', 'saudi', ['Spanish Latte', 'Flat White']],
  ['overdose', 'Overdose', 'أوفردوز', 'saudi', []],
  ['brew92', 'Brew92', 'برو٩٢', 'saudi', []],
  ['camelstep', 'Camel Step', 'كامل ستيب', 'saudi', []],
  ['saadeddin', 'Saadeddin Pastry', 'حلويات سعد الدين', 'saudi', ['Kunafa (one piece)']],
  // Burgers
  ['mcdonalds', "McDonald's", 'ماكدونالدز', 'burgers', ['Big Mac', 'Big Tasty', 'McChicken', 'Quarter Pounder with Cheese', 'McArabia Chicken', 'Chicken McNuggets (6 pieces)', 'French Fries (medium)', 'McFlurry Oreo']],
  ['burgerking', 'Burger King', 'برجر كنج', 'burgers', ['Whopper', 'Whopper Jr.', 'Chicken Royale', 'Onion Rings (medium)', 'French Fries (medium)']],
  ['hardees', "Hardee's", 'هارديز', 'burgers', ["Mushroom 'N' Swiss Burger", 'Chicken Fillet Sandwich', 'Curly Fries (medium)']],
  ['fiveguys', 'Five Guys', 'فايف قايز', 'burgers', ['Cheeseburger', 'Little Cheeseburger', 'Hamburger', 'Regular Fries', 'Vanilla Milkshake']],
  ['shakeshack', 'Shake Shack', 'شيك شاك', 'burgers', ['ShackBurger', 'SmokeShack', 'Chicken Shack', 'Crinkle Cut Fries']],
  ['wendys', "Wendy's", 'وينديز', 'burgers', ["Dave's Single", 'Spicy Chicken Sandwich', 'Fries (medium)', 'Frosty (small)']],
  ['fatburger', 'Fatburger', 'فات برجر', 'burgers', []],
  ['carlsjr', "Carl's Jr.", 'كارلز جونيور', 'burgers', ['Famous Star with Cheese', 'Western Bacon Cheeseburger']],
  ['johnnyrockets', 'Johnny Rockets', 'جوني روكتس', 'burgers', []],
  ['fuddruckers', 'Fuddruckers', 'فدركرز', 'burgers', []],
  ['steaknshake', "Steak 'n Shake", 'ستيك اند شيك', 'burgers', []],
  ['elevation', 'Elevation Burger', 'إليفيشن برجر', 'burgers', []],
  ['salt', 'SALT', 'سولت', 'burgers', []],
  ['subway', 'Subway', 'صب واي', 'burgers', ['6-inch Chicken Teriyaki', '6-inch Italian B.M.T.', '6-inch Turkey Breast', '6-inch Tuna', 'Footlong Chicken Teriyaki']],
  // Chicken
  ['kfc', 'KFC', 'كنتاكي', 'chicken', ['Original Recipe Chicken (1 piece)', 'Zinger Sandwich', 'Mighty Zinger', 'Twister', 'Popcorn Chicken (regular)', 'Coleslaw']],
  ['popeyes', 'Popeyes', 'بوبايز', 'chicken', ['Chicken Sandwich (spicy)', '2-Piece Chicken', 'Chicken Tenders (3 pieces)', 'Cajun Fries (regular)']],
  ['texaschicken', 'Texas Chicken', 'تكساس تشكن', 'chicken', []],
  ['daveshot', "Dave's Hot Chicken", 'ديفز هوت تشكن', 'chicken', ['Hot Chicken Slider', 'Hot Chicken Tender']],
  ['wingstop', 'Wingstop', 'وينق ستوب', 'chicken', ['Classic Wings (6 pieces)', 'Boneless Wings (6 pieces)', 'Seasoned Fries (regular)']],
  ['bww', 'Buffalo Wild Wings', 'بفلو وايلد وينقز', 'chicken', []],
  ['nandos', "Nando's", 'ناندوز', 'chicken', ['1/4 Chicken (breast)', '1/2 Chicken', 'Chicken Wrap', 'Peri-Peri Chips (regular)']],
  // Pizza & Italian
  ['pizzahut', 'Pizza Hut', 'بيتزا هت', 'pizza', ['Pepperoni Pizza (medium, 1 slice)', 'Margherita Pizza (medium, 1 slice)', 'Super Supreme Pizza (medium, 1 slice)']],
  ['dominos', "Domino's", 'دومينوز', 'pizza', ['Pepperoni Pizza (medium, 1 slice)', 'Margherita Pizza (medium, 1 slice)', 'Chicken Wings (6 pieces)']],
  ['papajohns', "Papa John's", 'بابا جونز', 'pizza', ['Pepperoni Pizza (medium, 1 slice)', 'Garlic Sauce']],
  ['littlecaesars', 'Little Caesars', 'ليتل سيزرز', 'pizza', ['Pepperoni Pizza (1 slice)', 'Crazy Bread (1 piece)']],
  ['sbarro', 'Sbarro', 'سبارو', 'pizza', []],
  ['piatto', 'Piatto', 'بياتو', 'pizza', []],
  // Arabic & grills
  ['zaatarwzeit', 'Zaatar w Zeit', 'زعتر وزيت', 'arabic', ['Zaatar Manousheh', 'Halloumi Sandwich', 'Chicken Tawook Sandwich']],
  ['kababji', 'Kababji', 'كبابجي', 'arabic', []],
  ['abdelwahab', 'Abd El Wahab', 'عبد الوهاب', 'arabic', []],
  // Coffee & bakery
  ['starbucks', 'Starbucks', 'ستاربكس', 'coffee', ['Caffe Latte (grande)', 'Cappuccino (grande)', 'Caramel Macchiato (grande)', 'Spanish Latte (grande)', 'Iced Americano (grande)', 'Caramel Frappuccino (grande)', 'Chocolate Croissant']],
  ['timhortons', 'Tim Hortons', 'تيم هورتنز', 'coffee', ['Iced Capp (medium)', 'Double-Double (medium)', 'Timbits (10 pieces)']],
  ['dunkin', "Dunkin'", 'دانكن', 'coffee', ['Glazed Donut', 'Boston Kreme Donut', 'Iced Latte (medium)', 'Spanish Latte (medium)']],
  ['costa', 'Costa Coffee', 'كوستا كوفي', 'coffee', ['Latte (medium)', 'Flat White']],
  ['caribou', 'Caribou Coffee', 'كاريبو كوفي', 'coffee', []],
  ['arabica', '% Arabica', 'أرابيكا', 'coffee', ['Spanish Latte', 'Caffe Latte']],
  ['krispykreme', 'Krispy Kreme', 'كرسبي كريم', 'coffee', ['Original Glazed Doughnut', 'Chocolate Iced Glazed Doughnut']],
  ['paul', 'PAUL', 'بول', 'coffee', ['Croissant', 'Pain au Chocolat']],
  // Desserts
  ['cinnabon', 'Cinnabon', 'سينابون', 'dessert', ['Classic Roll', 'MiniBon', 'Cinnabon Stix (5 pieces)']],
  ['baskin', 'Baskin Robbins', 'باسكن روبنز', 'dessert', ['Ice Cream (1 scoop)', 'Ice Cream (2 scoops)']],
  ['pinkberry', 'Pinkberry', 'بنكبيري', 'dessert', []],
  ['magnolia', 'Magnolia Bakery', 'ماغنوليا بيكري', 'dessert', ['Banana Pudding (regular)']],
  ['crumbl', 'Crumbl', 'كرمبل', 'dessert', ['Milk Chocolate Chip Cookie']],
  // Casual dining
  ['applebees', "Applebee's", 'ابلبيز', 'casual', []],
  ['chilis', "Chili's", 'تشيليز', 'casual', []],
  ['fridays', "TGI Fridays", 'تي جي آي فرايديز', 'casual', []],
  ['texasroadhouse', 'Texas Roadhouse', 'تكساس رود هاوس', 'casual', []],
  ['cheesecakefactory', 'The Cheesecake Factory', 'تشيز كيك فاكتوري', 'casual', ['Original Cheesecake (slice)']],
  ['nozomi', 'Nozomi', 'نوزومي', 'asian', []],
  ['pfchangs', "P.F. Chang's", 'بي إف تشانغز', 'asian', []],
  ['myazu', 'Myazu', 'ميازو', 'asian', []],
  // Healthy & juices
  ['joeandthejuice', 'Joe & The Juice', 'جو آند ذا جوس', 'healthy', []],
];

export const RESTAURANTS = R.map(([id, name, ar, cat, items]) => ({ id, name, ar, cat, items }));
export const restaurantById = id => RESTAURANTS.find(r => r.id === id) || null;
