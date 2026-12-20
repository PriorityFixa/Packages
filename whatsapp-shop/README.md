# WhatsApp Shop

Customers chat with your WhatsApp number to buy items or register for events, and pay with M-Pesa (the PIN prompt on their phone). Runs as a Cloudflare Worker, next to your PriorityFixa Commerce API, using the same Daraja keys.

## What customers see

1. They send **hi**. WhatsApp Shop answers with buttons: **Shop items**, **Events**, **My orders**.
2. **Shop items:** a list with prices. They pick an item and a quantity, and it goes into a cart. Then they can add more or check out.
3. **Events:** upcoming events with dates and prices, or SOLD OUT. They pick an event to see the venue and each ticket type with seats left. Then they choose a ticket, the number of tickets, and type the attendee's name. Free tickets register at once, with no payment.
4. **Checkout:** the total, then "Pay with M-Pesa number 07…?" They can also type another Safaricom number.
5. **Pay now** sends the M-Pesa prompt. Once they enter their PIN, WhatsApp Shop replies with the M-Pesa receipt number. Event registrations also get a ticket code to show at the entrance.
6. If they cancel, enter the wrong PIN or don't have enough money, the bot says why and offers **Try again**.

Typing `menu` starts over, and `cancel` stops a checkout.

## Safety built in

- WhatsApp messages are only accepted with Meta's signature (`WHATSAPP_APP_SECRET`).
- Safaricom's payment message is only accepted with `?key=CALLBACK_SECRET`. A "paid" message is also only believed after the Worker asks Safaricom to confirm it, the same rule as the Commerce API.
- If Safaricom's message never arrives, a check every minute asks Safaricom directly. Payments nobody answers are closed after 10 minutes.
- An order is marked paid once only, and repeated messages are ignored. Event seats are held for 5 minutes while someone pays, so a ticket type never oversells.

## Change what you sell

Edit `src/catalog.js`. It holds your items and events, with their ticket types, prices, seats and seats already sold elsewhere. Then deploy again.

## Try it on your computer first

```bash
cd whatsapp-shop
npm install
npm run simulate   # chat in the terminal; payments are faked
npm test           # automated tests of the full flow
```

## Set it up on Cloudflare (one time)

Run these in the `whatsapp-shop` folder.

1. **Database.** Run `npx wrangler login`, then `npx wrangler d1 create whatsapp-shop`. Paste the `database_id` it prints into `wrangler.toml`, then run `npm run db:init`.
2. **Deploy.** Run `npm run deploy`. Note the address it prints, for example `https://whatsapp-shop.<you>.workers.dev`.

   To deploy automatically when you push to GitHub instead, go to the Cloudflare dashboard: Workers & Pages > whatsapp-shop > Settings > Build. Connect the `PriorityFixa/Packages` repository and set **Root directory** to `whatsapp-shop`.
3. **Secrets.** Set each one with `npx wrangler secret put NAME`, or in the dashboard under Settings > Variables and Secrets:

   | Secret | Where it comes from |
   |---|---|
   | `MPESA_CONSUMER_KEY`, `MPESA_CONSUMER_SECRET`, `MPESA_SHORTCODE`, `MPESA_PASSKEY` | The same values as your Commerce API Worker |
   | `CALLBACK_SECRET` | Any long random text |
   | `ADMIN_TOKEN` | Any long random text, for reading orders |
   | `WHATSAPP_TOKEN` | Meta: a permanent System User token with `whatsapp_business_messaging` |
   | `WHATSAPP_PHONE_NUMBER_ID` | Meta: WhatsApp > API Setup |
   | `WHATSAPP_VERIFY_TOKEN` | Any random text; you type the same text in Meta's webhook settings |
   | `WHATSAPP_APP_SECRET` | Meta: App settings > Basic > App secret |

   `MPESA_BASE_URL` in `wrangler.toml` is sandbox for now. Change it to `https://api.safaricom.co.ke` for real money, the same as the Commerce API.
4. **Connect WhatsApp.** At [developers.facebook.com](https://developers.facebook.com/apps), open your app and add the WhatsApp product. Under **WhatsApp > Configuration**:
   - set the callback URL to `https://whatsapp-shop.<you>.workers.dev/webhook`;
   - set the verify token to your `WHATSAPP_VERIFY_TOKEN`;
   - subscribe to **messages**.

   While testing, add your phone as an allowed recipient of the test number. To go live, add your business number (the one on your website is 254739685458). Note that a number used on the WhatsApp Business **app** must be moved to the API (or use Meta's coexistence option) before the bot can answer on it.
5. **Try it.** Send "hi" to the number. If you set `MPESA_MOCK = "true"` in `wrangler.toml`, the whole chat works with payments faked.

## See orders

```
GET https://whatsapp-shop.<you>.workers.dev/admin/orders              (JSON)
GET https://whatsapp-shop.<you>.workers.dev/admin/orders?status=PAID
GET https://whatsapp-shop.<you>.workers.dev/admin/orders?format=csv   (opens in Excel)
Header:  Authorization: Bearer <ADMIN_TOKEN>
```

## Files

| File | What it does |
|---|---|
| `src/index.js` | The Worker: WhatsApp webhook, M-Pesa callback, orders list, the check every minute |
| `src/bot.js` | The conversation: menus, cart, registration, checkout, receipts |
| `src/catalog.js` | **Your items and events (edit this)** |
| `src/mpesa.js` | Daraja STK Push and status check |
| `src/whatsapp.js` | Sends WhatsApp messages and checks Meta's signature |
| `src/db.js`, `schema.sql` | Orders and chats in Cloudflare D1 |
| `wrangler.toml` | Cloudflare settings |
| `scripts/simulate.js`, `test/` | Terminal chat and automated tests |
