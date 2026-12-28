const mongoose = require("mongoose");

// One record for each Stripe payment that has become an order.
// The id is the Stripe payment id, so the same payment can't be used twice.
const usedPaymentSchema = new mongoose.Schema({
  _id: { type: String },
  createdAt: { type: Date, default: Date.now },
});

module.exports = mongoose.model("UsedPayment", usedPaymentSchema);
