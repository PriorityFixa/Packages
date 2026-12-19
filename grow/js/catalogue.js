/* =========================================================
   PRICES AND SEATS FROM THE WORKER
   The Worker's CATALOGUE is the real price list. This file asks for it
   when a page opens and updates prices, seats and the cart to match.
   The prices written in products.js and events.js are only a fallback
   for when the Worker cannot be reached.
   Events the owner adds in the dashboard also come from here: they are
   added to EVENTS so every page shows them like the ones in events.js.
========================================================= */

(function () {

    var API_URL = "https://priorityfixa-income-api.priorityfixa.workers.dev";
    var TIMEOUT_MS = 5000;

    function apply(items, events) {

        var byId = {};
        var changed = false;

        /* Events added in the owner dashboard */
        if (typeof EVENTS !== "undefined" && Array.isArray(events)) {
            events.forEach(function (event) {
                if (!event || !event.id) { return; }
                var at = EVENTS.findIndex(function (e) { return e.id === event.id; });
                if (at === -1) { EVENTS.push(event); } else { EVENTS[at] = event; }
                changed = true;
            });
        }

        items.forEach(function (item) { byId[item.id] = item; });

        /* Products: update the price, remove anything switched off */
        if (typeof PRODUCTS !== "undefined") {
            for (var i = PRODUCTS.length - 1; i >= 0; i--) {
                var product = PRODUCTS[i];
                var entry = byId[product.id];
                if (!entry) { continue; }
                if (entry.active === false) {
                    PRODUCTS.splice(i, 1);
                    changed = true;
                } else if (product.price !== entry.price) {
                    product.price = entry.price;
                    changed = true;
                }
            }
        }

        /* Event tickets: price and seats */
        if (typeof EVENTS !== "undefined") {
            EVENTS.forEach(function (event) {
                (event.tickets || []).forEach(function (ticket) {
                    var entry = byId[event.id + ":" + ticket.id];
                    if (!entry) { return; }
                    var capacity = ticket.capacity;
                    var sold = ticket.sold;
                    if (entry.capacity !== undefined) {
                        capacity = entry.capacity;
                        sold = entry.sold;
                    }
                    if (entry.active === false) {
                        capacity = sold = (sold || 0); // nothing left to sell
                    }
                    if (ticket.price !== entry.price || ticket.capacity !== capacity || ticket.sold !== sold) {
                        ticket.price = entry.price;
                        ticket.capacity = capacity;
                        ticket.sold = sold;
                        changed = true;
                    }
                });
            });
        }

        /* Anything already in the cart: use the current price */
        if (typeof getCart === "function" && typeof saveCart === "function") {
            var cart = getCart();
            var cartChanged = false;
            cart.forEach(function (line) {
                var entry = byId[line.id];
                if (entry && Number(line.price) !== entry.price) {
                    line.price = entry.price;
                    cartChanged = true;
                }
            });
            if (cartChanged) {
                saveCart(cart);
                changed = true;
            }
        }

        return changed;
    }

    function redraw() {
        if (typeof renderStorefront === "function") { renderStorefront(); }
        if (typeof renderEventsOnPage === "function") { renderEventsOnPage(); }
        if (typeof renderCartPage === "function" && document.getElementById("cart-page")) { renderCartPage(); }
        if (typeof renderCheckoutSummary === "function" && document.getElementById("checkout-summary")) { renderCheckoutSummary(); }
        if (typeof updateCartCount === "function") { updateCartCount(); }
    }

    function load() {

        var controller = typeof AbortController === "function" ? new AbortController() : null;
        var timer = controller ? setTimeout(function () { controller.abort(); }, TIMEOUT_MS) : null;

        fetch(API_URL + "/catalogue", { cache: "no-store", signal: controller ? controller.signal : undefined })
            .then(function (res) { return res.json(); })
            .then(function (data) {
                if (!data || !data.success || !Array.isArray(data.items)) {
                    throw new Error("Unexpected answer");
                }
                window.CATALOGUE_LOADED = true;
                if (apply(data.items, data.events)) { redraw(); }
            })
            .catch(function (error) {
                console.warn("Could not load current prices, using the saved ones:", error);
            })
            .then(function () {
                if (timer) { clearTimeout(timer); }
                if (!window.CATALOGUE_LOADED) {
                    /* Could not reach the Worker: stop waiting and show what we have */
                    window.CATALOGUE_LOADED = true;
                    redraw();
                }
            });
    }

    load();

})();
