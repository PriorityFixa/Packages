// Chat with WhatsApp Shop in your terminal. No WhatsApp, M-Pesa or Cloudflare account needed.
//   npm run simulate
// Type as a customer would. When buttons or a list appear, type the option's number.
import readline from "node:readline";
import { createBot } from "../src/bot.js";
import { createDb } from "../src/db.js";
import { fakeD1 } from "../test/helpers.js";

const USER = "254712345678";
let options = [];
const show = (text, opts = []) => {
    options = opts;
    console.log("\n🟢 " + text.replace(/\n/g, "\n   "));
    opts.forEach((o, i) => console.log(`   [${i + 1}] ${o.title}${o.description ? "  (" + o.description + ")" : ""}`));
};
const wa = {
    text: async (_to, text) => show(text),
    buttons: async (_to, text, buttons) => show(text, buttons),
    list: async (_to, text, _b, _s, rows) => show(text, rows)
};
const mpesa = { mock: true, stkPush: async ({ reference }) => ({ checkoutRequestId: "sim_" + reference }), stkQuery: async () => ({ done: true, resultCode: 0 }) };

const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
const bot = createBot({
    db: createDb(fakeD1()), wa, mpesa, businessName: "PriorityFixa",
    defer: (p) => p.then(() => rl.prompt())
});
rl.setPrompt("\n👤 you> ");
console.log(`WhatsApp Shop simulator (customer ${USER}). Type "hi" to start, Ctrl+C to quit.\nPayments are faked: they succeed 3 seconds after you tap Pay now.`);
rl.prompt();
let queue = Promise.resolve();   // one message at a time, like a real chat
rl.on("line", (line) => {
    queue = queue.then(async () => {
        const n = Number(line.trim());
        const pick = Number.isInteger(n) && n >= 1 && n <= options.length ? options[n - 1] : null;
        await bot.handleMessage(pick ? { from: USER, name: "Demo", replyId: pick.id } : { from: USER, name: "Demo", text: line });
        rl.prompt();
    });
});
