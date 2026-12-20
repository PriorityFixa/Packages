/* M-Pesa Daraja: access token, STK Push (M-Pesa Express) and STK status query.
   Uses the same secret names as the PriorityFixa Commerce API Worker. */

export function timestamp(d = new Date()) {
    // Daraja wants Kenya time (UTC+3) as YYYYMMDDHHmmss
    return new Date(d.getTime() + 3 * 3600 * 1000).toISOString().replace(/[-:T]/g, "").slice(0, 14);
}

// 0712345678 / +254 712 345 678 / 712345678 -> 254712345678. null if not a Kenyan mobile.
export function normalizePhone(input) {
    let n = String(input || "").replace(/\D/g, "");
    if (/^0[17]\d{8}$/.test(n)) n = "254" + n.slice(1);
    else if (/^[17]\d{8}$/.test(n)) n = "254" + n;
    return /^254[17]\d{8}$/.test(n) ? n : null;
}

export function createMpesa(env, callbackUrl) {
    const base = (env.MPESA_BASE_URL || "https://sandbox.safaricom.co.ke").replace(/\/+$/, "");
    const mock = env.MPESA_MOCK === "true";
    let cached = { token: null, until: 0 };

    async function token() {
        if (cached.token && Date.now() < cached.until) return cached.token;
        const res = await fetch(base + "/oauth/v1/generate?grant_type=client_credentials", {
            headers: { Authorization: "Basic " + btoa(env.MPESA_CONSUMER_KEY + ":" + env.MPESA_CONSUMER_SECRET) }
        });
        if (!res.ok) throw new Error(`M-Pesa sign-in failed (${res.status})`);
        const j = await res.json();
        cached = { token: j.access_token, until: Date.now() + (Number(j.expires_in || 3599) - 60) * 1000 };
        return cached.token;
    }

    async function post(path, body) {
        const res = await fetch(base + path, {
            method: "POST",
            headers: { Authorization: "Bearer " + await token(), "Content-Type": "application/json" },
            body: JSON.stringify(body)
        });
        const j = await res.json().catch(() => ({}));
        return { ok: res.ok, j };
    }

    const password = (ts) => btoa(env.MPESA_SHORTCODE + env.MPESA_PASSKEY + ts);

    return {
        mock,

        // Sends the PIN prompt. Returns { checkoutRequestId } or throws.
        async stkPush({ phone, amount, reference, description }) {
            if (mock) return { checkoutRequestId: "ws_CO_MOCK_" + reference };
            const ts = timestamp();
            const { ok, j } = await post("/mpesa/stkpush/v1/processrequest", {
                BusinessShortCode: env.MPESA_SHORTCODE,
                Password: password(ts),
                Timestamp: ts,
                TransactionType: env.MPESA_TRANSACTION_TYPE || "CustomerPayBillOnline",
                Amount: Math.round(amount),
                PartyA: phone,
                PartyB: env.MPESA_PARTY_B || env.MPESA_SHORTCODE,
                PhoneNumber: phone,
                CallBackURL: callbackUrl,
                AccountReference: String(reference).slice(0, 12),
                TransactionDesc: String(description).slice(0, 13)
            });
            if (!ok || j.ResponseCode !== "0") {
                throw new Error("STK push refused: " + (j.errorMessage || j.ResponseDescription || JSON.stringify(j)));
            }
            return { checkoutRequestId: j.CheckoutRequestID };
        },

        // Asks Safaricom how a prompt ended. { done: false } while the customer hasn't answered.
        async stkQuery(checkoutRequestId) {
            if (mock) return { done: true, resultCode: 0, resultDesc: "Mock payment" };
            const ts = timestamp();
            try {
                const { ok, j } = await post("/mpesa/stkpushquery/v1/query", {
                    BusinessShortCode: env.MPESA_SHORTCODE, Password: password(ts), Timestamp: ts,
                    CheckoutRequestID: checkoutRequestId
                });
                // 4999 = "The transaction is still under processing": not finished yet.
                if (ok && j.ResultCode !== undefined && Number(j.ResultCode) !== 4999) {
                    return { done: true, resultCode: Number(j.ResultCode), resultDesc: j.ResultDesc };
                }
                return { done: false, error: j.errorMessage || "not ready" };
            } catch (e) {
                return { done: false, error: e.message };
            }
        }
    };
}

// Reads Safaricom's STK callback into a flat object.
export function parseCallback(body) {
    const cb = body && body.Body && body.Body.stkCallback;
    if (!cb) return null;
    const meta = {};
    for (const it of (cb.CallbackMetadata && cb.CallbackMetadata.Item) || []) meta[it.Name] = it.Value;
    return {
        checkoutRequestId: String(cb.CheckoutRequestID || ""),
        resultCode: Number(cb.ResultCode),
        resultDesc: String(cb.ResultDesc || ""),
        amount: meta.Amount,
        receipt: meta.MpesaReceiptNumber,
        phone: meta.PhoneNumber ? String(meta.PhoneNumber) : undefined
    };
}
