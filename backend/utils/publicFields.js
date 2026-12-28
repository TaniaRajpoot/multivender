// Shops and users are copied into products, events, orders and reviews.
// Only these fields may be shown to other people. A shop record also holds
// bank details and a balance; a user record holds an email and addresses.
const SHOP_FIELDS = ["_id", "name", "description", "address", "avatar", "createdAt"];
const USER_FIELDS = ["_id", "name", "avatar"];

const plain = (doc) => (doc && typeof doc.toObject === "function" ? doc.toObject() : doc);

const pick = (doc, fields) => {
  const source = plain(doc);
  if (!source || typeof source !== "object") return source;
  return Object.fromEntries(
    fields.filter((field) => source[field] !== undefined).map((field) => [field, source[field]])
  );
};

const publicShop = (shop) => pick(shop, SHOP_FIELDS);
const publicUser = (user) => pick(user, USER_FIELDS);

// For products, events and the items inside an order
const publicItem = (item) => {
  const source = plain(item);
  const clean = { ...source, shop: publicShop(source.shop) };
  if (Array.isArray(source.reviews)) {
    clean.reviews = source.reviews.map((review) => ({ ...review, user: publicUser(review.user) }));
  }
  return clean;
};

const publicOrder = (order) => {
  const source = plain(order);
  return { ...source, cart: (source.cart || []).map(publicItem) };
};

module.exports = { publicShop, publicUser, publicItem, publicOrder };
