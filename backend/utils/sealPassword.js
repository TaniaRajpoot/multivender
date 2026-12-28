const crypto = require("crypto");
const ErrorHandler = require("./ErrorHandler");

// Activation links are signed but anyone can read what is inside them.
// The password is encrypted, so only this server can read it back.
const key = () =>
  crypto.createHash("sha256").update(`password:${process.env.ACTIVATION_SECRET}`).digest();

exports.sealPassword = (password) => {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key(), iv);
  const sealed = Buffer.concat([cipher.update(String(password), "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), sealed]).toString("base64url");
};

exports.openPassword = (sealed) => {
  // Links sent before this change have no sealed password
  if (!sealed) {
    throw new ErrorHandler("This activation link has expired. Please sign up again.", 400);
  }
  const data = Buffer.from(sealed, "base64url");
  const decipher = crypto.createDecipheriv("aes-256-gcm", key(), data.subarray(0, 12));
  decipher.setAuthTag(data.subarray(12, 28));
  return Buffer.concat([decipher.update(data.subarray(28)), decipher.final()]).toString("utf8");
};
