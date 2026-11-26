# Earthy Drinks: handover

## Status

The site is built and works locally. It is **not live** and is **not ready to take money** until the client supplies the items below and the live accounts are tested.

## Questions for the client

### Needed before selling

1. Bottle sizes and prices for each drink, and current stock if you limit it.
2. Fruit mix bottle sizes and prices, any extra charge per fruit, and which fruits are available. The site currently allows 2 to 3 fruits.
3. Ordering schedule. Please confirm:
   - Orders open **Sunday 6pm** and close **Friday 12 noon**. (The 6pm is our assumption; the voice note says Sunday evening.)
   - Drinks are prepared Friday and Saturday and collected **Sunday at church**.
   - Should the site really refuse orders from Friday noon to Sunday evening?
   - How should people who do not attend the church, or want a weekday order, be served?
   - How many bottles can you make per collection day?
4. The exact collection point and time. Any delivery areas and fees.
5. Ingredients, allergens, storage and shelf life for every drink. The watermelon page says "Keep frozen. Shake before you drink." Please confirm.
6. Refund and cancellation, collection or delivery, privacy and terms wording.
7. A Paystack account in the business's name.
8. The email address that should receive order alerts, and a domain for sending email.
9. The website domain.

### Brand and photos

- The logo file reads **"Earthy drink"** and carries a Meta AI watermark, which was cropped off. Please send the original logo and confirm the spelling.
- The cucumber label makes **health claims** (blood sugar and weight management). We recommend not publishing them without proper substantiation and advice. Cucumber is switched off and its photo is not used.
- Bottle labels show Instagram `earthydrinks` and TikTok `earthydrinks4`, but the brief says social pages are not active. Links are hidden until you confirm them.
- The "Our story" photo shows an identifiable person. Confirm she agrees to appear on the website.
- Labels shown in the photos say "100% Natural" and mention no artificial preservatives. Confirm these are accurate.
- Orange, tigernut and zobo have no product photos yet and show illustrations.
- Mango, cucumber and apple are switched off.

### Please approve

These were our choices or suggestions and are not yet client-approved: the fonts and exact colours, page layout and wording, FAQs, Paystack, guest checkout, and that customers must give an email address (Paystack needs one).

The voice note was transcribed by machine. Listen to it again before fixing the schedule.

## Where to change things (`/admin`)

| Screen | Use it to |
|---|---|
| Today | See orders to make, low stock and the launch checklist |
| Orders | Search, update progress, recheck payment, record refunds, download a spreadsheet |
| Drinks | Prices, sizes, stock, photos, ingredients, show or hide |
| Fruit mix | Available fruits, bottle sizes and prices |
| Schedule | Pause ordering, collection days, cut-off, capacity, blocked dates, delivery areas |
| Messages | Customer feedback and fruit suggestions |
| Business | Phone numbers, collection point, socials, policies, FAQs |
| Account | Password, staff accounts, activity log |

Staff accounts see Today, Orders, Messages and Account only.

- After checking collection days, times and capacity on **Schedule**, tick the box there that says you have checked them.
- An order flagged for review (for example, paid after its hold expired) needs the owner to accept it or refund it.
- "Record refund" does not send money. Refund in Paystack first, then record it.
- WhatsApp buttons open a chat. They are not automatic notifications and a message is not a confirmed order.

## Launch checklist

- [ ] Prices, sizes, stock, fruits and schedule entered and checked by the owner
- [ ] Collection point, ingredients, allergens, storage, photos and policies added
- [ ] Hosting, database and backups set up (see README)
- [ ] Email domain verified; a test order alert and customer email received
- [ ] Paystack test payments: success, failure, abandoned, webhook delivered
- [ ] One small live payment made and refunded, with the owner's approval
- [ ] Checked on a real iPhone and Android phone, in Safari and Chrome
- [ ] Error monitoring and uptime alerts set up
- [ ] Privacy wording and analytics approach approved

## What was tested

| Check | Result |
|---|---|
| 52 automated tests (payments, stock, schedule, dashboard security, email queue) | Pass on the in-memory database and on PostgreSQL 16 |
| 30 shoppers at once buying the last 5 bottles | 5 accepted, 25 refused, each paid order counted once, stock ended at 0 |
| Customer journey in Chromium, phone and desktop width, including a failed then successful pretend payment | Pass |
| Dashboard journey in Chromium, desktop width | Pass |
| Automated accessibility scan (axe), storefront and dashboard, phone and desktop width | No violations found |
| Sideways overflow, 320 to 1440 widths including phone landscape | None |
| Lab load speed, simulated slow phone, local server, sample data | Main content in about 1.2 to 1.7 seconds; almost no layout shift |

Payments and email were tested against stand-ins, not the real services.

## Not tested or not built

- Live or test-mode Paystack, a real Vercel deployment (including webhook delivery there), Supabase, and real email sending.
- Safari, Firefox, real devices and screen readers.
- Responsiveness to taps (INP) and real-visitor speed.
- No error monitoring or alerting service is connected.
- No automatic WhatsApp messages, customer accounts, loyalty or signature blends.
- No automatic deletion of old customer data. Agree how long to keep it.
- Without `DATABASE_CA_CERT`, the database server's certificate is not verified.
