const Shop = require("../model/shop");

const cents = (amount) => Math.round(amount * 100) / 100;

// Adds to (or takes from) a shop's balance in one step, so two requests at the
// same time can't both use the same money.
const changeBalance = (shopId, amount, onlyIf = {}) =>
  Shop.findOneAndUpdate(
    { _id: shopId, ...onlyIf },
    [
      {
        $set: {
          availableBalance: {
            $round: [{ $add: [{ $ifNull: ["$availableBalance", 0] }, cents(amount)] }, 2],
          },
        },
      },
    ],
    { new: true }
  );

// Returns null when the shop does not have that much.
// Older balances were not rounded, so allow for less than half a cent.
const takeFromBalance = (shopId, amount) =>
  changeBalance(shopId, -amount, { availableBalance: { $gt: cents(amount) - 0.005 } });

module.exports = { changeBalance, takeFromBalance, cents };
