# WhatsApp event registration

People register for your events in WhatsApp, pay with the same M-Pesa prompt as WhatsApp Shop, and get a QR ticket in the chat. They are reminded several times before the event, and your door staff check them in by scanning the QR code. It is a separate Cloudflare Worker, so it does not change WhatsApp Shop.

## How it works

1. Someone sends **hi**, or scans the poster QR code for an event.
2. They pick the event, ticket type and number of tickets, and type a name.
3. For a paid event they get the M-Pesa prompt. If they write from an Airtel or Telkom line, they are asked for the M-Pesa number to charge. Free events skip this.
4. Once Safaricom confirms the payment, the QR ticket arrives in the chat.
5. Reminders go out **7 days, 1 day and 3 hours** before the event. Anyone who registers late gets only the ones still to come.
6. At the door, staff scan the QR code with their phone camera and tap **Check in**. A used ticket shows as already used.

Typing `ticket` shows a person's tickets again.

## Change your events and reminders

Edit `src/events.js`, then push to GitHub. Add as many reminder times as you like, for example `reminders: ["14d", "7d", "1d", "3h", "30m"]`. Reminders due between 9 PM and 7 AM are moved: evening ones to 8 PM, early morning ones to 7 AM. If 7 AM would be less than an hour before the event, the time is kept.

Reminders go out at up to 20 a minute, so 200 people take about 10 minutes.

## Before you move 0739685458

- If the number is in the WhatsApp or WhatsApp Business app now, connecting it directly means **deleting that WhatsApp account**. Its chats are lost, and the app can't use the number any more. Back up the chats first. ([Meta's page](https://developers.facebook.com/documentation/business-messaging/whatsapp/solution-providers/migrate-existing-whatsapp-number-to-a-business-account))
- Meta also lets a WhatsApp **Business** app number keep its app and chats, but only when it is connected through one of Meta's partner companies. ([Meta's page](https://developers.facebook.com/documentation/business-messaging/whatsapp/embedded-signup/onboarding-business-app-users))
- One number can run only one of the two systems. WhatsApp Shop will need its own number.
- The line must be able to receive an SMS or call for Meta's code. Airtel is fine for this.
- Meta charges for reminder templates, and since 1 October 2026 for ordinary replies after the first 1,000 a month. Add a payment method in WhatsApp Manager. ([Meta's prices](https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing))

You can do every step below with Meta's test number first, and move the real number last.

## Set it up (one time)

1. **Database.** In the Cloudflare dashboard create a D1 database called `event-registration`. Paste its ID into `wrangler.toml`. Run each statement in `schema.sql` in the database's Console, one at a time (or run `npm run db:init`).
2. **Deploy.** Workers & Pages > Create > import the `PriorityFixa/Packages` repository, with **Root directory** `event-registration`. If the address is not `https://event-registration.priorityfixa.workers.dev`, correct `PUBLIC_URL` in `wrangler.toml`.
3. **Secrets.** Settings > Variables and Secrets. Always choose the type **Secret**, because plain ones are wiped at each deploy.

   | Secret | Value |
   |---|---|
   | `MPESA_CONSUMER_KEY`, `MPESA_CONSUMER_SECRET`, `MPESA_SHORTCODE`, `MPESA_PASSKEY` | Same as WhatsApp Shop |
   | `WHATSAPP_TOKEN`, `WHATSAPP_APP_SECRET` | Same as WhatsApp Shop, if you use the same Meta app |
   | `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_WABA_ID` | WhatsApp Manager, for the number this Worker uses |
   | `WHATSAPP_VERIFY_TOKEN`, `CALLBACK_SECRET` | Any long random text, different for each |
   | `ADMIN_PASSWORD` | A long password for you: attendees, money, setup |
   | `DOOR_PASSWORD` | A different long password for door staff: check-in only |

4. **Connect.** Open `/staff` on the Worker's address, sign in with `ADMIN_PASSWORD`, and tap **Connect the WhatsApp number**. Only this number's messages come here. Connecting the test number takes it away from WhatsApp Shop until you connect it back.
5. **Reminder message.** On the same page tap **Send reminder message to Meta for approval**. WhatsApp only allows an approved message to someone who hasn't written in the last 24 hours. The page shows when it is approved.
6. **Real payments.** `MPESA_BASE_URL` is the sandbox for now. Change it to `https://api.safaricom.co.ke` together with your live keys.

## Try it on your computer

```bash
npm install
npm run simulate   # chat in the terminal, payments are faked
npm test
```
