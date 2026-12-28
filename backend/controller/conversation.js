const express = require("express");
const router = express.Router();
const jwt = require("jsonwebtoken");
const Conversation = require("../model/conversation");
const ErrorHandler = require("../utils/ErrorHandler");
const catchAsyncError = require("../middleware/catchAsyncErrors");
const { isAuthenticated, isSeller, isUserOrSeller } = require("../middleware/auth");
const { findOwnChat } = require("../utils/chat");
// A one-minute pass for the live chat server. It is signed with its own secret,
// so it can't be used to log in to the store.
router.get(
  "/chat-token/:id",
  isUserOrSeller,
  catchAsyncError(async (req, res, next) => {
    if (!req.accountIds.includes(req.params.id)) {
      return next(new ErrorHandler("You can only open your own chat", 403));
    }
    if (!process.env.CHAT_SECRET) {
      return next(new ErrorHandler("Live chat is not set up", 503));
    }

    const token = jwt.sign({ accountId: req.params.id }, process.env.CHAT_SECRET, {
      audience: "chat",
      expiresIn: "1m",
    });
    res.status(200).json({ success: true, token });
  })
);
//create a new convrsation
router.post(
  "/create-new-converation",
  isAuthenticated,
  catchAsyncError(async (req, res, next) => {
    try {
      const { sellerId } = req.body;
      const userId = String(req.user._id);
      const groupTitle = String(sellerId) + userId;
      const isConversationExists = await Conversation.findOne({ groupTitle });
      if (isConversationExists) {
        const conversation = isConversationExists;
        res.status(201).json({
          success: true,
          conversation,
        });
      } else {
        const conversation = await Conversation.create({
          members: [userId, String(sellerId)],
          groupTitle: groupTitle,
        });
        res.status(201).json({
          success: true,
          conversation,
        });
      }
    } catch (error) {
      return next(new ErrorHandler(error.message, 500));
    }
  })
);
//get all converstions selller
router.get(
  `/get-all-conversation-seller/:id`,
  isSeller,
  catchAsyncError(async (req, res, next) => {
    try {
      if (req.params.id !== String(req.seller._id)) {
        return next(new ErrorHandler("You can only see your own chats", 403));
      }

      const conversations = await Conversation.find({
        members: { $in: [req.params.id] },
      }).sort({ updatedAt: -1, createdAt: -1 });

      res.status(201).json({
        success: true,
        conversations,
      });
    } catch (error) {
      return next(new ErrorHandler(error.message, 500));
    }
  })
);
//get user conversations
router.get(
  `/get-all-conversation-user/:id`,
  isAuthenticated,
  catchAsyncError(async (req, res, next) => {
    try {
      if (req.params.id !== String(req.user._id)) {
        return next(new ErrorHandler("You can only see your own chats", 403));
      }

      const conversations = await Conversation.find({
        members: { $in: [req.params.id] },
      }).sort({ updatedAt: -1, createdAt: -1 });

      res.status(201).json({
        success: true,
        conversations,
      });
    } catch (error) {
      return next(new ErrorHandler(error.message, 500));
    }
  })
);
// Update The Last Conversation
router.put(
  "/update-last-message/:id",
  isUserOrSeller,
  catchAsyncError(async (req, res, next) => {
    try {
      const { lastMessage, lastMessageId } = req.body;
      await findOwnChat(req, req.params.id, lastMessageId ?? "");

      const conversation = await Conversation.findByIdAndUpdate(
        req.params.id,
        {
          lastMessage,
          lastMessageId,
        },
        {
          new: true,          // 👈 IMPORTANT
          runValidators: true
        }
      );

      if (!conversation) {
        return next(new ErrorHandler("Conversation not found", 404));
      }

      res.status(200).json({
        success: true,
        conversation,
      });
    } catch (error) {
      return next(new ErrorHandler(error.message, error.statuscode || 500));
    }
  })
);


module.exports = router;