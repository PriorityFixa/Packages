/* =========================================================
   STARTER PAGE
   Keeps the order section in step with the cart, and opens
   event tickets in a dialog so everything stays on one page.
========================================================= */

(function () {

    /* =========================
       ORDER SECTION
    ========================= */

    const baseUpdateCartCount = window.updateCartCount;

    function syncOrderSection() {

        const empty = getCart().length === 0;

        const form = document.getElementById("checkout-form");
        const heading = document.getElementById("checkout-heading");

        if (heading) {
            heading.hidden = empty;
        }

        if (!form) {
            return;
        }

        form.hidden = empty;

        if (empty) {
            return;
        }

        // A new order after a confirmed payment: reset the finished state.
        const button = form.querySelector('button[type="submit"]');

        if (button && button.disabled && /Confirmed/.test(button.textContent)) {

            button.disabled = false;
            button.textContent = "Continue to payment";

            const status = document.getElementById("payment-status");

            if (status) {
                status.remove();
            }
        }
    }

    // Every cart change (add, remove, quantity, cleared after payment)
    // goes through updateCartCount, so refresh the order section there.
    window.updateCartCount = function () {

        baseUpdateCartCount();

        renderCartPage("cart-page");

        syncOrderSection();
    };

    function prefillCustomer(attendee) {

        [
            ["customer-name", "name"],
            ["customer-phone", "phone"],
            ["customer-email", "email"]
        ].forEach(function (pair) {

            const field = document.getElementById(pair[0]);

            if (field && attendee[pair[1]]) {
                field.value = attendee[pair[1]];
            }
        });
    }

    // Called by events.js when a paid ticket has been added to the cart.
    window.onEventTicketAdded = function (event, ticket, quantity, attendee) {

        prefillCustomer(attendee);

        closeEventDialog();

        const order = document.getElementById("checkout");

        if (order) {
            order.scrollIntoView({ behavior: "smooth" });
        }
    };


    /* =========================
       EVENT DIALOG
    ========================= */

    function getDialog() {
        return document.getElementById("event-dialog");
    }

    function closeEventDialog() {

        const dialog = getDialog();

        if (dialog && dialog.open) {
            dialog.close();
        }
    }

    function openEventDialog(eventId) {

        const event = EVENTS.find(item => item.id === eventId);

        const dialog = getDialog();

        if (!event || !dialog) {
            return;
        }

        const holder = document.createElement("div");
        holder.className = "event-detail";

        document.getElementById("event-dialog-body").replaceChildren(holder);

        renderEventInto(holder, event, false);

        dialog.showModal();

        dialog.scrollTop = 0;
    }

    document.addEventListener("click", function (click) {

        const opener = click.target.closest("[data-event-open]");

        if (opener) {
            openEventDialog(opener.dataset.eventOpen);
            return;
        }

        if (click.target.closest("[data-close-dialog]") || click.target === getDialog()) {
            closeEventDialog();
        }
    });

    document.addEventListener("DOMContentLoaded", syncOrderSection);

})();