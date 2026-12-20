/* =========================================================
   STALL PAGE
   Keeps the order section in step with the cart: the payment
   form only shows when there is something in the cart.
========================================================= */

(function () {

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

    // Every cart change goes through updateCartCount, so refresh here.
    window.updateCartCount = function () {

        baseUpdateCartCount();

        renderCartPage("cart-page");

        syncOrderSection();
    };

    document.addEventListener("DOMContentLoaded", syncOrderSection);

})();
