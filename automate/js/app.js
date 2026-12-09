/* Schools & churches sample. Everything here is simulated in the browser:
   no real M-Pesa requests are made and nothing is saved. */
(function () {
    'use strict';

    var TERM = 'Term 1, 2027';
    var STUDENTS = {
        'ADM-1001': { name: 'Wanjiku Kamau', grade: 'Grade 5', fee: 28000 },
        'ADM-1002': { name: 'Brian Otieno', grade: 'Grade 3', fee: 24000 },
        'ADM-1003': { name: 'Faith Mwende', grade: 'Grade 7', fee: 32000 }
    };
    var FUNDS = ['Tithe', 'Offering', 'Building fund', 'Missions'];

    function daysAgo(n) {
        var d = new Date();
        d.setDate(d.getDate() - n);
        return d.toISOString().slice(0, 10);
    }

    var payments = [
        { date: daysAgo(20), by: 'Grace Wanjiru Kamau', category: 'School fees', detail: 'ADM-1001 Wanjiku Kamau', adm: 'ADM-1001', receipt: 'DEMO-A1B2C3', amount: 10000 },
        { date: daysAgo(12), by: 'Grace Wanjiru Kamau', category: 'School fees', detail: 'ADM-1001 Wanjiku Kamau', adm: 'ADM-1001', receipt: 'DEMO-D4E5F6', amount: 5000 },
        { date: daysAgo(9),  by: 'Peter Otieno', category: 'School fees', detail: 'ADM-1002 Brian Otieno', adm: 'ADM-1002', receipt: 'DEMO-G7H8J9', amount: 24000 },
        { date: daysAgo(6),  by: 'Mary Mwende', category: 'School fees', detail: 'ADM-1003 Faith Mwende', adm: 'ADM-1003', receipt: 'DEMO-K1L2M3', amount: 10000 },
        { date: daysAgo(5),  by: 'Grace Njeri', category: 'Giving', detail: 'Tithe', receipt: 'DEMO-N4P5Q6', amount: 5000 },
        { date: daysAgo(4),  by: 'John Mutua', category: 'Giving', detail: 'Offering', receipt: 'DEMO-R7S8T9', amount: 1500 },
        { date: daysAgo(3),  by: 'Ruth Achieng', category: 'Giving', detail: 'Building fund', receipt: 'DEMO-U1V2W3', amount: 20000 },
        { date: daysAgo(2),  by: 'Samuel Kiptoo', category: 'Giving', detail: 'Tithe', receipt: 'DEMO-X4Y5Z6', amount: 8000 }
    ];

    var current = null; // admission number of the student on screen

    function $(id) { return document.getElementById(id); }
    function kes(n) { return 'KES ' + Number(n).toLocaleString('en-KE'); }

    function paidFor(adm) {
        return payments.reduce(function (s, p) { return p.adm === adm ? s + p.amount : s; }, 0);
    }
    function balanceFor(adm) { return STUDENTS[adm].fee - paidFor(adm); }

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
    function clear(el) { while (el.firstChild) el.removeChild(el.firstChild); }

    /* ---------- Reports ---------- */
    function totals() {
        var fees = 0, give = {}, giving = 0;
        payments.forEach(function (p) {
            if (p.category === 'School fees') fees += p.amount;
            else { giving += p.amount; give[p.detail] = (give[p.detail] || 0) + p.amount; }
        });
        var owed = Object.keys(STUDENTS).reduce(function (s, a) { return s + balanceFor(a); }, 0);
        return { fees: fees, give: give, giving: giving, owed: owed };
    }

    function renderReports() {
        var t = totals();
        var sb = $('summary-body'); clear(sb);
        sb.appendChild(row([cell('School fees collected'), cell(kes(t.fees), 'num')]));
        FUNDS.forEach(function (f) {
            sb.appendChild(row([cell(f), cell(kes(t.give[f] || 0), 'num')]));
        });
        sb.appendChild(row([cell('Total collected'), cell(kes(t.fees + t.giving), 'num')], 'total'));
        sb.appendChild(row([cell('Fees still owed'), cell(kes(t.owed), 'num')]));

        var pb = $('payments-body'); clear(pb);
        payments.slice().sort(function (a, b) {
            return a.date < b.date ? 1 : a.date > b.date ? -1 : 0;
        }).forEach(function (p) {
            pb.appendChild(row([cell(p.date), cell(p.by), cell(p.category), cell(p.detail),
                cell(p.receipt), cell(kes(p.amount), 'num')]));
        });

        var ob = $('outstanding-body'); clear(ob);
        var any = false;
        Object.keys(STUDENTS).forEach(function (a) {
            var s = STUDENTS[a], bal = balanceFor(a);
            if (bal > 0) {
                any = true;
                ob.appendChild(row([cell(a), cell(s.name), cell(s.grade), cell(kes(s.fee), 'num'),
                    cell(kes(paidFor(a)), 'num'), cell(kes(bal), 'num')]));
            }
        });
        if (!any) {
            var tr = row([cell('Nobody owes fees.')]);
            tr.firstChild.colSpan = 6;
            ob.appendChild(tr);
        }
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
        var rows = [['Date', 'Paid by', 'Category', 'Details', 'Receipt', 'Amount (KES)']];
        payments.forEach(function (p) { rows.push([p.date, p.by, p.category, p.detail, p.receipt, p.amount]); });
        download('payments.csv', rows);
    }
    function exportOutstanding() {
        var rows = [['Admission no.', 'Student', 'Class', 'Fee (KES)', 'Paid (KES)', 'Balance (KES)']];
        Object.keys(STUDENTS).forEach(function (a) {
            var b = balanceFor(a);
            if (b > 0) rows.push([a, STUDENTS[a].name, STUDENTS[a].grade, STUDENTS[a].fee, paidFor(a), b]);
        });
        download('fees-owed.csv', rows);
    }

    /* ---------- Shared payment simulation ---------- */
    var PHONE = /^(?:0|\+?254)(7|1)\d{8}$/;

    function setStatus(el, kind, text) {
        el.hidden = false;
        el.className = 'pay-status full ' + kind;
        el.textContent = text;
    }

    function simulate(opts) {
        // opts: statusEl, button, outcomeEl, amount, onPaid(receipt)
        opts.button.disabled = true;
        setStatus(opts.statusEl, 'pending', 'Sending the M-Pesa prompt to the phone. Enter the PIN to pay ' + kes(opts.amount) + '.');
        setTimeout(function () {
            var outcome = opts.outcomeEl.value;
            if (outcome === 'cancelled') {
                setStatus(opts.statusEl, 'error', 'The payment was cancelled on the phone. Nothing was charged. You can try again.');
            } else if (outcome === 'timeout') {
                setStatus(opts.statusEl, 'error', 'No reply from the phone, so nothing was recorded. You can try again.');
            } else {
                var receipt = 'DEMO-' + Math.random().toString(36).slice(2, 8).toUpperCase();
                opts.onPaid(receipt);
                setStatus(opts.statusEl, 'success', 'Payment received. Sample receipt ' + receipt + ' for ' + kes(opts.amount) + '.');
            }
            opts.button.disabled = false;
        }, 1800);
    }

    /* ---------- Fees ---------- */
    function showStudent() {
        var s = STUDENTS[current];
        var bal = balanceFor(current);
        $('st-name').textContent = s.name;
        $('st-grade').textContent = s.grade;
        $('st-term').textContent = TERM;
        $('st-fee').textContent = kes(s.fee);
        $('st-paid').textContent = kes(paidFor(current));
        $('st-balance').textContent = kes(bal);
        $('student-card').hidden = false;
        $('fees-form').hidden = bal <= 0;
        $('fees-done').hidden = bal > 0;
        $('fees-amount').max = bal;
    }

    function onLookup(e) {
        e.preventDefault();
        var msg = $('lookup-message');
        var key = $('adm-input').value.trim().toUpperCase();
        if (!STUDENTS[key]) {
            current = null;
            $('student-card').hidden = true;
            $('fees-form').hidden = true;
            $('fees-done').hidden = true;
            msg.textContent = 'No student with that admission number. Try ADM-1001, ADM-1002 or ADM-1003.';
            return;
        }
        current = key;
        msg.textContent = 'Student found.';
        $('fees-status').hidden = true;
        showStudent();
    }

    function onFees(e) {
        e.preventDefault();
        if (!current) return;
        var phone = $('fees-phone').value.trim();
        var amount = Number($('fees-amount').value);
        var bal = balanceFor(current);
        var status = $('fees-status');
        if (!PHONE.test(phone)) return setStatus(status, 'error', 'Enter a valid Safaricom number, such as 0712345678.');
        if (!(amount >= 1) || Math.floor(amount) !== amount) return setStatus(status, 'error', 'Enter a whole amount of at least KES 1.');
        if (amount > bal) return setStatus(status, 'error', 'The amount is more than the balance of ' + kes(bal) + '.');
        var adm = current, s = STUDENTS[adm], payer = $('fees-payer').value.trim();
        simulate({
            statusEl: status, button: $('fees-submit'), outcomeEl: $('fees-outcome'), amount: amount,
            onPaid: function (receipt) {
                payments.push({ date: daysAgo(0), by: payer, category: 'School fees',
                    detail: adm + ' ' + s.name, adm: adm, receipt: receipt, amount: amount });
                if (current === adm) showStudent();
                if (balanceFor(adm) <= 0) {
                    $('fees-done').textContent = 'These fees are now paid in full. Sample receipt ' + receipt + '.';
                }
                $('fees-amount').value = '';
                renderReports();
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
        var fund = $('give-fund').value, name = $('give-name').value.trim();
        simulate({
            statusEl: status, button: $('give-submit'), outcomeEl: $('give-outcome'), amount: amount,
            onPaid: function (receipt) {
                payments.push({ date: daysAgo(0), by: name, category: 'Giving', detail: fund,
                    receipt: receipt, amount: amount });
                $('give-amount').value = '';
                renderReports();
            }
        });
    }

    /* ---------- Init ---------- */
    var sel = $('give-fund');
    FUNDS.forEach(function (f) {
        var o = document.createElement('option');
        o.value = f; o.textContent = f;
        sel.appendChild(o);
    });

    $('lookup-form').addEventListener('submit', onLookup);
    $('fees-form').addEventListener('submit', onFees);
    $('give-form').addEventListener('submit', onGive);
    $('fees-full').addEventListener('click', function () {
        if (current) $('fees-amount').value = balanceFor(current);
    });
    $('export-payments').addEventListener('click', exportPayments);
    $('export-outstanding').addEventListener('click', exportOutstanding);

    renderReports();
})();