const express = require("express");
const router = express.Router();
const catchAsyncErrors = require("../middleware/catchAsyncErrors");
const stripe = require("stripe")(process.env.STRIPE_SECRET_KEY);
const { isAuthenticated } = require("../middleware/auth");
const { priceCart, checkShownPrice, cartFingerprint } = require("../utils/orderPricing");

// Start a card payment. The amount comes from the database, not the browser.
router.post(
  "/process",
  isAuthenticated,
  catchAsyncErrors(async (req, res, next) => {
    const { cart, couponCode, totalPrice } = req.body;
    const priced = await priceCart(cart, couponCode);
    checkShownPrice(priced, cart, totalPrice);

    const myPayment = await stripe.paymentIntents.create({
      amount: priced.totalCents,
      currency: "usd",
      metadata: {
        company: "Ecommerce",
        cart: cartFingerprint(cart),
      },
    });
    res.status(200).json({
      success: true,
      client_secret: myPayment.client_secret,
    });
  })
);

router.get(
  "/stripeapikey",
  catchAsyncErrors(async (req, res, next) => {
    res.status(200).json({ stripeApikey: process.env.STRIPE_API_KEY });
  })
);

module.exports = router;