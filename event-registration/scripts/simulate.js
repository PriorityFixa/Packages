// Chat with event registration in your terminal. No WhatsApp, M-Pesa or Cloudflare account needed.
//   npm run simulate
// Type as an attendee would. When buttons or a list appear, type the option's number.
import readline from "node:readline";
import catalog from "../src/events.js";
const yours = { events: catalog.events, reminders: catalog.reminders };
const { fakeD1 } = await import("../test/helpers.js");
Object.assign(catalog, yours);   // the test helpers swap in test events; put yours back
const { createBot } = await import("../src/bot.js");
const { createDb } = await import("../src/db.js");

const USER = "254712345678";
let options = [];
const show = (text, opts = []) => {
    options = opts;
    console.log("\n🟢 " + text.replace(/\n/g, "\n   "));
    opts.forEach((o, i) => console.log(`   [${i + 1}] ${o.title}${o.description ? "  (" + o.description + ")" : ""}`));
};
const wa = {
    text: async (_to, text) => show(text),
    image: async (_to, url, text) => show(`[picture: ${url}]\n${text}`),
    buttons: async (_to, text, buttons) => show(text, buttons),
    list: async (_to, text, _button, rows) => show(text, rows)
};
const mpesa = { mock: true, stkPush: async ({ reference }) => ({ checkoutRequestId: "sim_" + reference }), stkQuery: async () => ({ done: true, resultCode: 0 }) };

const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
const bot = createBot({ db: createDb(fakeD1()), wa, mpesa, businessName: "PriorityFixa", publicUrl: "https://example", defer: (p) => p.then(() => rl.prompt()) });
rl.setPrompt("\n👤 you> ");
console.log('Type "hi" to start, Ctrl+C to quit. Payments are faked: they succeed 3 seconds after you tap Pay now.');
rl.prompt();
let queue = Promise.resolve();
rl.on("line", (line) => {
    queue = queue.then(async () => {
        const pick = options[Number(line.trim()) - 1];
        await bot.handleMessage({ from: USER, name: "Demo", text: line, replyId: pick && pick.id });
        rl.prompt();
    });
});
