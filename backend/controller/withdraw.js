const Shop = require("../model/shop");
const ErrorHandler = require("../utils/ErrorHandler");
const catchAsyncErrors = require("../middleware/catchAsyncErrors");
const express = require("express");
const { isSeller, isAuthenticated, isAdmin } = require("../middleware/auth");
const Withdraw = require("../model/withdraw");
const sendMail = require("../utils/sendMail");
const { changeBalance, takeFromBalance, cents } = require("../utils/balance");

// Keep in step with WithdrawMoney.jsx
const MIN_WITHDRAW = 50;

const router = express.Router();

//create a withdraw request only for sellers
router.post(
  "/create-withdraw-request",
  isSeller,
  catchAsyncErrors(async (req, res, next) => {
    try {
      const amount = cents(req.body.amount);

      if (typeof req.body.amount !== "number" || !(amount >= MIN_WITHDRAW)) {
        return next(new ErrorHandler(`Withdrawal amount must be at least $${MIN_WITHDRAW}`, 400));
      }

      // Take the money first. This fails if the balance is too low.
      const shop = await takeFromBalance(req.seller._id, amount);
      if (!shop) {
        return next(new ErrorHandler("The amount is greater than your available balance", 400));
      }

      let withdraw;
      try {
        withdraw = await Withdraw.create({ seller: shop, amount });
      } catch (error) {
        await changeBalance(req.seller._id, amount); // give it back
        throw error;
      }

      // Send email (don't block the response if email fails)
      try {
        await sendMail({
          email: req.seller.email,
          subject: "Withdraw Request",
          message: `Hello ${req.seller.name}, Your withdraw request of $${amount} is processing. It will take 3 days to 7 days to process!`,
        });
      } catch (error) {
        console.error("Email sending failed:", error.message);
      }

      res.status(201).json({
        success: true,
        withdraw,
      });
    } catch (error) {
      return next(new ErrorHandler(error.message, 500));
    }
  })
);

//get all withdraws ----->Admin
router.get(
  `/get-all-withdraw-request`,
  isAuthenticated,
  isAdmin("Admin"),
  catchAsyncErrors(async (req, res, next) => {
    try {
      const withdraws = await Withdraw.find().sort({ createdAt: -1 });
      res.status(201).json({
        success: true,
        withdraws,
      });
    } catch (error) {
      return next(new ErrorHandler(error.message, 500));
    }
  })
);

// update withdraw request: ---- admin
router.put(
  "/update-withdraw-request/:id",
  isAuthenticated,
  isAdmin("Admin"),
  catchAsyncErrors(async (req, res, next) => {
    try {
      const { sellerId } = req.body;

      const withdraw = await Withdraw.findByIdAndUpdate(
        req.params.id,
        {
          status: "succeed",
          updatedAt: Date.now(),
        },
        { new: true }
      );

      const seller = await Shop.findById(sellerId);

      const transaction = {
        _id: withdraw._id,
        amount: withdraw.amount,
        updatedAt: withdraw.updatedAt,
        status: withdraw.status,
      };

      // Fixed: Changed from 'transections' to 'transactions'
      if (!seller.transactions || !Array.isArray(seller.transactions)) {
        seller.transactions = [];
      }

      seller.transactions = [...seller.transactions, transaction];
      await seller.save();

      // Send email
      try {
        await sendMail({
          email: seller.email,
          subject: "Payment confirmation",
          message: `Hello ${seller.name}, Your withdraw request of $${withdraw.amount} is on the way. Delivery time depends on your bank's rules, it usually takes 3 days to 7 days.`,
        });
      } catch (error) {
        console.error("Email sending failed:", error.message);
      }

      res.status(201).json({
        success: true,
        withdraw,
      });
    } catch (error) {
      return next(new ErrorHandler(error.message, 500));
    }
  })
);

module.exports = router;