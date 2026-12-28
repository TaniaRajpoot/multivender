const crypto = require("crypto");
const mongoose = require("mongoose");
const Product = require("../model/product");
const Event = require("../model/event");
const CouponCode = require("../model/couponsCode");
const ErrorHandler = require("./ErrorHandler");
const { publicItem } = require("./publicFields");

// Keep in step with the shipping rate shown in Checkout.jsx
const SHIPPING_RATE = 0.1;

const plain = (doc) => JSON.parse(JSON.stringify(doc));

// The cart sent by the browser is only trusted for "which item" and "how many".
function readCart(cart) {
  if (!Array.isArray(cart) || cart.length === 0) {
    throw new ErrorHandler("Your cart is empty. Please refresh the page and try again.", 400);
  }
  return cart.map((item) => {
    const id = String(item?._id || "");
    if (!mongoose.isValidObjectId(id)) {
      throw new ErrorHandler("Your cart has an item that is not valid", 400);
    }
    if (!Number.isInteger(item.qty) || item.qty < 1) {
      throw new ErrorHandler("Each item needs a quantity of 1 or more", 400);
    }
    return { id, qty: item.qty };
  });
}

// Loads every cart item from the database, with its current price and stock.
async function loadItems(cart) {
  const lines = readCart(cart);
  const ids = lines.map((line) => line.id);
  const [products, events] = await Promise.all([
    Product.find({ _id: { $in: ids } }).select("-reviews"),
    Event.find({ _id: { $in: ids } }),
  ]);
  const found = new Map([...events, ...products].map((doc) => [String(doc._id), doc]));

  const wanted = new Map();
  return lines.map(({ id, qty }) => {
    const doc = found.get(id);
    if (!doc) {
      throw new ErrorHandler("An item in your cart is no longer for sale", 400);
    }
    wanted.set(id, (wanted.get(id) || 0) + qty);
    if (doc.stock < wanted.get(id)) {
      throw new ErrorHandler(`Insufficient stock for ${doc.name}`, 400);
    }
    return { ...plain(publicItem(doc)), qty };
  });
}

const sum = (items) => items.reduce((acc, item) => acc + item.qty * item.discountPrice, 0);

// The same rules as the discount box in Checkout.jsx
async function findDiscount(items, couponCode) {
  if (!couponCode) return { shopId: null, amount: 0 };

  const coupon = await CouponCode.findOne({ name: String(couponCode) });
  if (!coupon) throw new ErrorHandler("This discount code no longer exists", 400);

  const shopId = String(coupon.shopId || coupon.shop?._id || coupon.shop);
  const eligible = items.filter(
    (item) =>
      String(item.shopId) === shopId &&
      (!coupon.selectedProduct || item.name === coupon.selectedProduct)
  );
  const price = sum(eligible);
  if (
    eligible.length === 0 ||
    (coupon.minAmmount != null && price < coupon.minAmmount) ||
    (coupon.maxAmmount != null && price > coupon.maxAmmount)
  ) {
    throw new ErrorHandler("This discount code is not valid for your cart", 400);
  }

  const percent = Math.min(100, Math.max(0, coupon.value));
  return { shopId, amount: (price * percent) / 100 };
}

// Works out what a cart costs from the database, never from the browser.
// Once a card is charged, a discount code that has since gone must not block the order.
async function priceCart(cart, couponCode, alreadyPaid = false) {
  const items = await loadItems(cart);
  const discount = await findDiscount(items, couponCode).catch((error) => {
    if (!alreadyPaid) throw error;
    return { shopId: null, amount: 0 };
  });

  const subTotal = sum(items);
  const total = (subTotal + subTotal * SHIPPING_RATE - discount.amount).toFixed(2);

  const shops = new Map();
  for (const item of items) {
    const shopId = String(item.shopId);
    if (!shops.has(shopId)) shops.set(shopId, []);
    shops.get(shopId).push(item);
  }

  return {
    items,
    totalCents: Math.round(Number(total) * 100),
    shops: [...shops].map(([shopId, shopItems]) => ({
      items: shopItems,
      share:
        sum(shopItems) * (1 + SHIPPING_RATE) -
        (shopId === discount.shopId ? discount.amount : 0),
    })),
  };
}

// Stops the order when the shopper was shown a different price.
function checkShownPrice(priced, cart, shownTotal) {
  priced.items.forEach((item, i) => {
    if (Number(cart[i].discountPrice) !== item.discountPrice) {
      throw new ErrorHandler(
        `The price of ${item.name} is now $${item.discountPrice}. Please remove it from your cart and add it again.`,
        409
      );
    }
  });
  if (Math.round(Number(shownTotal) * 100) !== priced.totalCents) {
    throw new ErrorHandler(
      `Your total is now $${(priced.totalCents / 100).toFixed(2)}. Please go back to checkout and try again.`,
      409
    );
  }
}

// Splits the total between the shops so the parts always add up to it exactly.
function splitCents(totalCents, shares) {
  const whole = shares.reduce((acc, share) => acc + share, 0);
  if (whole <= 0) return shares.map(() => 0);

  const exact = shares.map((share) => (totalCents * share) / whole);
  const parts = exact.map(Math.floor);
  let left = totalCents - parts.reduce((acc, part) => acc + part, 0);
  const byRemainder = exact
    .map((value, i) => ({ i, rest: value - parts[i] }))
    .sort((a, b) => b.rest - a.rest);
  for (const { i } of byRemainder) {
    if (left <= 0) break;
    parts[i] += 1;
    left -= 1;
  }
  return parts;
}

// Ties a Stripe payment to the exact items it was made for.
function cartFingerprint(cart) {
  const lines = readCart(cart).map(({ id, qty }) => `${id}:${qty}`).sort();
  return crypto.createHash("sha256").update(lines.join(",")).digest("hex");
}

module.exports = { priceCart, checkShownPrice, splitCents, cartFingerprint };
