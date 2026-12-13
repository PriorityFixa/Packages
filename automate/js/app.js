/* Schools & churches sample, connected to the PriorityFixa Worker (M-Pesa test mode). */
(function () {
    'use strict';

    var API_URL = 'https://priorityfixa-income-api.priorityfixa.workers.dev';
    var FUNDS = ['Tithe', 'Offering', 'Building fund', 'Missions'];
    var PHONE = /^(?:0|\+?254)(7|1)\d{8}$/;
    var POLL_MS = 3000, POLL_MAX = 40; // about two minutes

    var current = null;     // student on screen
    var currentName = '';   // first name typed with the admission number
    var reportToken = null; // kept in memory only
    var report = null;

    function $(id) { return document.getElementById(id); }
    function kes(n) { return 'KES ' + Number(n).toLocaleString('en-KE'); }
    function clear(el) { while (el.firstChild) el.removeChild(el.firstChild); }

    function api(path, options) {
        return fetch(API_URL + path, options).then(function (res) {
            return res.json().then(function (data) {
                if (!res.ok || data.success === false) throw new Error(data.error || 'Something went wrong.');
                return data;
            });
        });
    }
    function postJSON(path, body) {
        return api(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    }

    function cell(text, cls) {
        var td = document.createElement('td');
        td.textContent = text;
        if (cls) td.className = cls;
        return td;
    }
    function row(cells, cls) {
        var tr = document.createElement('tr');
        if (cls) tr.className = cls;
        cells.forEach(function (c) { tr.appendChild(c); });
        return tr;
    }

    function setStatus(el, kind, text) {
        el.hidden = false;
        el.className = 'pay-status full ' + kind;
        el.textContent = text;
    }

    /* ---------- Payment: order -> STK push -> wait for result ---------- */
    function pay(opts) {
        // opts: statusEl, button, createPath, createBody, phone, amount, done(receipt)
        opts.button.disabled = true;
        setStatus(opts.statusEl, 'pending', 'Creating your order...');
        var orderId;
        return postJSON(opts.createPath, opts.createBody)
            .then(function (r) {
                orderId = r.orderId;
                setStatus(opts.statusEl, 'pending', 'Sending the M-Pesa prompt. Enter your PIN to pay ' + kes(opts.amount) + '.');
                return postJSON('/payments/mpesa', { orderId: orderId, amount: opts.amount, phone: opts.phone });
            })
            .then(function () { return waitForResult(orderId, 0); })
            .then(function (result) {
                if (result.status === 'payment_success') {
                    var receipt = (result.payment && result.payment.mpesaReceiptNumber) || '';
                    setStatus(opts.statusEl, 'success', 'Payment received for ' + kes(opts.amount) +
                        (receipt ? '. M-Pesa receipt ' + receipt + '.' : '.') +
                        (opts.email ? ' A receipt has been emailed to ' + opts.email + '.' : ''));
                    return opts.done(receipt);
                }
                if (result.status === 'payment_failed') {
                    setStatus(opts.statusEl, 'error', (result.payment && result.payment.resultDescription) ||
                        'The payment was not completed. Nothing was recorded. You can try again.');
                } else {
                    setStatus(opts.statusEl, 'error', 'We have not heard back yet, so nothing is recorded. If money left your phone, tell us on WhatsApp.');
                }
            })
            .catch(function (err) { setStatus(opts.statusEl, 'error', err.message); })
            .then(function () { opts.button.disabled = false; });
    }

    function waitForResult(orderId, attempt) {
        return api('/orders/status?orderId=' + encodeURIComponent(orderId)).then(function (r) {
            if (r.status === 'payment_success' || r.status === 'payment_failed' || attempt >= POLL_MAX) return r;
            return new Promise(function (resolve) { setTimeout(resolve, POLL_MS); })
                .then(function () { return waitForResult(orderId, attempt + 1); });
        });
    }

    /* ---------- Fees ---------- */
    function showStudent(s) {
        current = s;
        $('st-name').textContent = s.name;
        $('st-grade').textContent = s.grade;
        $('st-term').textContent = s.term;
        $('st-fee').textContent = kes(s.fee);
        $('st-paid').textContent = kes(s.paid);
        $('st-balance').textContent = kes(s.balance);
        $('student-card').hidden = false;
        $('fees-form').hidden = s.balance <= 0;
        $('fees-done').hidden = s.balance > 0;
        $('fees-amount').max = s.balance;
    }

    function onLookup(e) {
        e.preventDefault();
        var msg = $('lookup-message');
        var adm = $('adm-input').value.trim().toUpperCase();
        var name = $('adm-name').value.trim();
        msg.textContent = 'Looking up...';
        api('/fees/student?adm=' + encodeURIComponent(adm) + '&name=' + encodeURIComponent(name)).then(function (r) {
            currentName = name;
            msg.textContent = 'Student found.';
            $('fees-status').hidden = true;
            $('fees-done').textContent = 'These fees are paid in full.';
            showStudent(r.student);
        }).catch(function (err) {
            current = null;
            $('student-card').hidden = true;
            $('fees-form').hidden = true;
            $('fees-done').hidden = true;
            msg.textContent = err.message + ' Sample students to try: ADM-1001 Wanjiku, ADM-1002 Brian or ADM-1003 Faith.';
        });
    }

    function onFees(e) {
        e.preventDefault();
        if (!current) return;
        var phone = $('fees-phone').value.trim();
        var amount = Number($('fees-amount').value);
        var status = $('fees-status');
        if (!PHONE.test(phone)) return setStatus(status, 'error', 'Enter a valid Safaricom number, such as 0712345678.');
        if (!(amount >= 1) || Math.floor(amount) !== amount) return setStatus(status, 'error', 'Enter a whole amount of at least KES 1.');
        if (amount > current.balance) return setStatus(status, 'error', 'The amount is more than the balance of ' + kes(current.balance) + '.');
        var adm = current.adm, studentName = currentName;
        pay({
            statusEl: status, button: $('fees-submit'), amount: amount, phone: phone,
            email: $('fees-email').value.trim(),
            createPath: '/fees/orders',
            createBody: { adm: adm, studentName: studentName, payerName: $('fees-payer').value.trim(), amount: amount, email: $('fees-email').value.trim() },
            done: function (receipt) {
                $('fees-amount').value = '';
                return api('/fees/student?adm=' + encodeURIComponent(adm) + '&name=' + encodeURIComponent(studentName)).then(function (r) {
                    showStudent(r.student);
                    if (r.student.balance <= 0) {
                        $('fees-done').textContent = 'These fees are now paid in full.' + (receipt ? ' M-Pesa receipt ' + receipt + '.' : '');
                    }
                    if (reportToken) loadReport();
                });
            }
        });
    }

    /* ---------- Giving ---------- */
    function onGive(e) {
        e.preventDefault();
        var phone = $('give-phone').value.trim();
        var amount = Number($('give-amount').value);
        var status = $('give-status');
        if (!PHONE.test(phone)) return setStatus(status, 'error', 'Enter a valid Safaricom number, such as 0712345678.');
        if (!(amount >= 1) || Math.floor(amount) !== amount) return setStatus(status, 'error', 'Enter a whole amount of at least KES 1.');
        pay({
            statusEl: status, button: $('give-submit'), amount: amount, phone: phone,
            email: $('give-email').value.trim(),
            createPath: '/giving/orders',
            createBody: { name: $('give-name').value.trim(), fund: $('give-fund').value, amount: amount, email: $('give-email').value.trim() },
            done: function () { $('give-amount').value = ''; if (reportToken) return loadReport(); }
        });
    }

    /* ---------- Report ---------- */
    function renderReport() {
        var sum = report.summary;
        var sb = $('summary-body'); clear(sb);
        sb.appendChild(row([cell('School fees collected'), cell(kes(sum.feesTotal), 'num')]));
        FUNDS.forEach(function (f) {
            sb.appendChild(row([cell(f), cell(kes(sum.byFund[f] || 0), 'num')]));
        });
        sb.appendChild(row([cell('Total collected'), cell(kes(sum.feesTotal + sum.givingTotal), 'num')], 'total'));
        sb.appendChild(row([cell('Fees still owed'), cell(kes(sum.owed), 'num')]));

        var pb = $('payments-body'); clear(pb);
        if (!report.payments.length) {
            var empty = row([cell('No confirmed payments yet.')]);
            empty.firstChild.colSpan = 6;
            pb.appendChild(empty);
        }
        report.payments.forEach(function (p) {
            pb.appendChild(row([cell(p.date), cell(p.by), cell(p.category), cell(p.detail),
                cell(p.receipt || ''), cell(kes(p.amount), 'num')]));
        });

        var ob = $('outstanding-body'); clear(ob);
        if (!report.outstanding.length) {
            var none = row([cell('Nobody owes fees.')]);
            none.firstChild.colSpan = 6;
            ob.appendChild(none);
        }
        report.outstanding.forEach(function (s) {
            ob.appendChild(row([cell(s.adm), cell(s.name), cell(s.grade), cell(kes(s.fee), 'num'),
                cell(kes(s.paid), 'num'), cell(kes(s.balance), 'num')]));
        });
    }

    function loadReport() {
        return api('/reports/school', { headers: { 'Authorization': 'Bearer ' + reportToken } })
            .then(function (r) {
                report = r;
                $('report-area').hidden = false;
                $('report-message').textContent = 'Report loaded.';
                renderReport();
            });
    }

    function onReport(e) {
        e.preventDefault();
        reportToken = $('report-token').value;
        $('report-message').textContent = 'Opening...';
        loadReport().catch(function (err) {
            reportToken = null;
            report = null;
            $('report-area').hidden = true;
            $('report-message').textContent = err.message === 'Not allowed.' ? 'That access code is not right.' : err.message;
        });
    }

    /* ---------- CSV ---------- */
    function csvCell(v) {
        var s = String(v);
        if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; // stop spreadsheet formula injection
        return '"' + s.replace(/"/g, '""') + '"';
    }
    function download(name, rows) {
        var csv = rows.map(function (r) { return r.map(csvCell).join(','); }).join('\r\n');
        var url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
        var a = document.createElement('a');
        a.href = url; a.download = name;
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    }
    function exportPayments() {
        if (!report) return;
        var rows = [['Date', 'Paid by', 'Category', 'Details', 'Receipt', 'Amount (KES)']];
        report.payments.forEach(function (p) { rows.push([p.date, p.by, p.category, p.detail, p.receipt, p.amount]); });
        download('payments.csv', rows);
    }
    function exportOutstanding() {
        if (!report) return;
        var rows = [['Admission no.', 'Student', 'Class', 'Fee (KES)', 'Paid (KES)', 'Balance (KES)']];
        report.outstanding.forEach(function (s) { rows.push([s.adm, s.name, s.grade, s.fee, s.paid, s.balance]); });
        download('fees-owed.csv', rows);
    }

    /* ---------- Init ---------- */
    FUNDS.forEach(function (f) {
        var o = document.createElement('option');
        o.value = f; o.textContent = f;
        $('give-fund').appendChild(o);
    });

    $('lookup-form').addEventListener('submit', onLookup);
    $('fees-form').addEventListener('submit', onFees);
    $('give-form').addEventListener('submit', onGive);
    $('report-form').addEventListener('submit', onReport);
    $('fees-full').addEventListener('click', function () {
        if (current) $('fees-amount').value = current.balance;
    });
    $('export-payments').addEventListener('click', exportPayments);
    $('export-outstanding').addEventListener('click', exportOutstanding);
})();
