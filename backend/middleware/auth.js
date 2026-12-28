const ErrorHandler = require("../utils/ErrorHandler.js");
const catchAsyncErrors = require("./catchAsyncErrors.js");
const jwt = require("jsonwebtoken");
const User = require("../model/user.js");
const Shop = require("../model/shop.js");

exports.isAuthenticated = catchAsyncErrors(async (req, res, next) => {
  const { token } = req.cookies;

  if (!token) {
    return next(new ErrorHandler("please login to continue", 401));
  }

  const decoded = jwt.verify(token, process.env.JWT_SECRET_KEY);
  req.user = await User.findById(decoded.id);

  if (!req.user) {
    return next(new ErrorHandler("please login to continue", 401));
  }

  next();
});

// For chat, which customers and sellers both use. One browser can be logged in
// as both, so this collects every id the person has proved is theirs.
exports.isUserOrSeller = catchAsyncErrors(async (req, res, next) => {
  const ids = [req.cookies.token, req.cookies.seller_token].flatMap((token) => {
    try {
      return token ? [String(jwt.verify(token, process.env.JWT_SECRET_KEY).id)] : [];
    } catch {
      return []; // an old login must not block the other one
    }
  });

  if (ids.length === 0) {
    return next(new ErrorHandler("please login to continue", 401));
  }

  req.accountIds = ids;
  next();
});


exports.isSeller = catchAsyncErrors(async (req, res, next) => {
  const token =
    req.cookies.seller_token ||
    req.headers.authorization?.split(" ")[1];

  if (!token) {
    return next(new ErrorHandler("please login to continue", 401));
  }

  const decoded = jwt.verify(token, process.env.JWT_SECRET_KEY);

  const seller = await Shop.findById(decoded.id);

  if (!seller) {
    return next(new ErrorHandler("Seller not found", 404));
  }

  req.seller = seller;
  next();
});



exports.isAdmin = (...roles) => {
  return (req, res, next) => {
    if (!roles.includes(req.user.role)) {
      return next(
        new ErrorHandler(`${req.user.role} can not access this resources!`)
      );
    }
    next();
  };
};