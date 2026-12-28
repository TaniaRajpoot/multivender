const mongoose = require("mongoose");
const Conversation = require("../model/conversation");
const ErrorHandler = require("./ErrorHandler");

// Loads a chat only if the logged-in person is in it. When they are writing,
// pass who the message is from, so nobody can write as the other person.
// Needs the isUserOrSeller middleware, which sets req.accountIds.
exports.findOwnChat = async (req, chatId, sender) => {
  const chat = mongoose.isValidObjectId(chatId) && (await Conversation.findById(chatId));
  if (!chat) {
    throw new ErrorHandler("Conversation not found", 404);
  }

  const mine = chat.members.map(String).filter((id) => req.accountIds.includes(id));
  if (mine.length === 0 || (sender !== undefined && !mine.includes(String(sender)))) {
    throw new ErrorHandler("You are not part of this conversation", 403);
  }
  return chat;
};
