const express = require("express");
const mongoose = require("mongoose");
const ErrorHandler = require("../utils/ErrorHandler");
const catchAsyncError = require("../middleware/catchAsyncErrors");
const router = express.Router();
const Order = require("../model/order");
const Product = require("../model/product");
const Shop = require("../model/shop");
const Event = require("../model/event");
const UsedPayment = require("../model/usedPayment");
const stripe = require("stripe")(process.env.STRIPE_SECRET_KEY);
const { isAuthenticated, isAdmin, isSeller } = require("../middleware/auth");
const {
  priceCart,
  checkShownPrice,
  splitCents,
  cartFingerprint,
} = require("../utils/orderPricing");

async function updateInventoryOnPurchase(id, qty) {
  const product = await Product.findById(id);
  if (product) {
    if (product.stock < qty) {
      throw new Error(`Insufficient stock for ${product.name}`);
    }
    product.stock -= qty;
    product.soldOut = (product.soldOut || 0) + qty;
    await product.save({ validateBeforeSave: false });
    return;
  }

  const event = await Event.findById(id);
  if (event) {
    if (event.stock < qty) {
      throw new Error(`Insufficient stock for ${event.name}`);
    }
    event.stock -= qty;
    event.sold_out = (event.sold_out || 0) + qty;
    await event.save({ validateBeforeSave: false });
    return;
  }

  throw new Error("Product or event not found");
}

async function restoreInventoryOnRefund(id, qty) {
  const product = await Product.findById(id);
  if (product) {
    product.stock += qty;
    product.soldOut = Math.max(0, (product.soldOut || 0) - qty);
    await product.save({ validateBeforeSave: false });
    return;
  }

  const event = await Event.findById(id);
  if (event) {
    event.stock += qty;
    event.sold_out = Math.max(0, (event.sold_out || 0) - qty);
    await event.save({ validateBeforeSave: false });
  }
}

// Asks Stripe if a card payment is real, complete and made for this cart
async function getCardPayment(paymentId, cart) {
  let payment;
  try {
    payment = await stripe.paymentIntents.retrieve(String(paymentId || ""));
  } catch (error) {
    // Only "no such payment" is the shopper's problem; anything else can be retried
    if (error.type !== "StripeInvalidRequestError") throw error;
    throw new ErrorHandler("We could not find this payment", 400);
  }
  if (payment.status !== "succeeded") {
    throw new ErrorHandler("This payment is not complete", 402);
  }
  if (payment.metadata.cart !== cartFingerprint(cart)) {
    throw new ErrorHandler("This payment was made for a different cart", 400);
  }
  return payment;
}

//create Order (User)
router.post(
  "/create-order",
  catchAsyncError(async (req, res, next) => {
    let claimedPayment = null;
    const orders = [];
    try {
      const { cart, couponCode, shippingAddress, user, totalPrice } = req.body;
      const isCash = req.body.paymentInfo?.type === "Cash On Delivery";

      const priced = await priceCart(cart, couponCode, !isCash);
      let totalCents = priced.totalCents;
      let paymentInfo = { type: "Cash On Delivery" };

      if (isCash) {
        checkShownPrice(priced, cart, totalPrice);
      } else {
        const payment = await getCardPayment(req.body.paymentInfo?.id, cart);
        totalCents = payment.amount_received;
        paymentInfo = { id: payment.id, status: payment.status, type: "Credit Card" };

        // Fails if this payment has already become an order
        try {
          await UsedPayment.create({ _id: payment.id });
        } catch (error) {
          if (error.code !== 11000) throw error;
          throw new ErrorHandler("This payment has already been used", 409);
        }
        claimedPayment = payment.id;
      }

      for (const item of priced.items) {
        await updateInventoryOnPurchase(item._id, item.qty);
      }

      // create an order for each shop, with that shop's part of the total
      const amounts = splitCents(totalCents, priced.shops.map((shop) => shop.share));

      for (const [i, shop] of priced.shops.entries()) {
        const order = await Order.create({
          cart: shop.items,
          shippingAddress,
          user,
          totalPrice: amounts[i] / 100,
          paymentInfo,
        });
        orders.push(order);
      }
      res.status(201).json({
        success: true,
        orders,
      });
    } catch (error) {
      // No order was made, so let the shopper try again with the same payment
      if (claimedPayment && orders.length === 0) {
        await UsedPayment.deleteOne({ _id: claimedPayment });
      }
      return next(new ErrorHandler(error.message, error.statuscode || 500));
    }
  })
);

//Get All Orders (User)
router.get(
  "/get-all-orders/:userId",
  isAuthenticated,
  catchAsyncError(async (req, res, next) => {
    try {
      if (req.params.userId !== String(req.user._id)) {
        return next(new ErrorHandler("You can only see your own orders", 403));
      }

      const orders = await Order.find({ "user._id": req.params.userId }).sort({
        createdAt: -1,
      });
      if (!orders) {
        return next(new ErrorHandler("No Order Found", 404));
      }
      res.status(200).json({
        success: true,
        orders,
      });
    } catch (error) {
      return next(new ErrorHandler(error.message, 500));
    }
  })
);

//get all orders (Seller)
router.get(
  `/get-seller-all-orders/:shopId`,
  isSeller,
  catchAsyncError(async (req, res, next) => {
    try {
      const shopId = req.params.shopId;
      if (shopId !== String(req.seller._id)) {
        return next(new ErrorHandler("You can only see your own shop's orders", 403));
      }

      const shopFilters = [{ "cart.shopId": shopId }];
      if (mongoose.Types.ObjectId.isValid(shopId)) {
        shopFilters.push({ "cart.shopId": new mongoose.Types.ObjectId(shopId) });
      }

      const orders = await Order.find({ $or: shopFilters }).sort({
        createdAt: -1,
      });
      if (!orders || orders.length === 0) {
        return res.status(200).json({
          success: true,
          orders: [],
        });
      }
      res.status(200).json({
        success: true,
        orders,
      });
    } catch (error) {
      return next(new ErrorHandler(error.message, 500));
    }
  })
);

//Update Order Status (seller)
router.put(
  "/update-order-status/:id",
  isSeller,
  catchAsyncError(async (req, res, next) => {
    try {
      const order = await Order.findById(req.params.id);

      if (!order) {
        return next(new ErrorHandler("Order Not Found", 400));
      }

      // Helper function to update seller balance
      async function updateSellerInfo(amount) {
        const seller = await Shop.findById(req.seller._id);
        if (seller) {
          seller.availableBalance = (seller.availableBalance || 0) + amount;
          await seller.save();
        }
      }

      // Update seller balance when delivered
      if (req.body.status === "Delivered") {
        order.deliveredAt = Date.now();
        order.paymentInfo.status = "succeeded";
        const serviceCharge = order.totalPrice * 0.1;
        const sellerAmount = order.totalPrice - serviceCharge;
        await updateSellerInfo(sellerAmount);
      }

      order.status = req.body.status;
      await order.save({ validateBeforeSave: false });

      res.status(200).json({
        success: true,
        order,
      });
    } catch (error) {
      return next(new ErrorHandler(error.message, 500));
    }
  })
);

// ask for a refund (user)
router.put(
  "/order-refund/:id",
  isAuthenticated,
  catchAsyncError(async (req, res, next) => {
    try {
      const order = await Order.findById(req.params.id);

      if (!order) {
        return next(new ErrorHandler("Order not found", 400));
      }

      if (String(order.user._id) !== String(req.user._id)) {
        return next(new ErrorHandler("You can only ask for a refund on your own orders", 403));
      }

      if (order.status !== "Delivered") {
        return next(new ErrorHandler("Only delivered orders can be refunded", 400));
      }

      order.status = "Processing refund";
      await order.save({ validateBeforeSave: false });

      res.status(200).json({
        success: true,
        order,
        message: "Order Refund Request Successfully!",
      });
    } catch (error) {
      return next(new ErrorHandler(error.message, 500));
    }
  })
);

//accept the refund (Seller)
router.put(
  "/order-refund-success/:id",
  isSeller,
  catchAsyncError(async (req, res, next) => {
    try {
      const order = await Order.findById(req.params.id);

      if (!order) {
        return next(new ErrorHandler("Order not found", 400));
      }

      // Helper function to update seller balance (deduct refunded amount)
      async function updateSellerBalance(amount) {
        const seller = await Shop.findById(req.seller._id);
        if (seller) {
          seller.availableBalance = (seller.availableBalance || 0) - amount;
          await seller.save();
        }
      }

      // Update product stock if refund is successful
      if (req.body.status === "Refund Success") {
        for (const item of order.cart) {
          await restoreInventoryOnRefund(item._id, item.qty);
        }

        // Deduct the refunded amount from seller's balance
        const serviceCharge = order.totalPrice * 0.1;
        const sellerAmount = order.totalPrice - serviceCharge;
        await updateSellerBalance(sellerAmount);
      }

      order.status = req.body.status;
      await order.save();

      res.status(200).json({
        success: true,
        message: "Order Refund Successful!",
      });
    } catch (error) {
      return next(new ErrorHandler(error.message, 500));
    }
  })
);

// All Orders for the Admin
router.get(
  "/admin-all-orders",
  isAuthenticated,
  isAdmin("Admin"),
  catchAsyncError(async (req, res, next) => {
    try {
      const orders = await Order.find().sort({
        deliveredAt: -1,
        createdAt: -1,
      });
      res.status(200).json({
        success: true,
        orders,
      });
    } catch (error) {
      return next(new ErrorHandler(error.message, 500));
    }
  })
);

module.exports = router;