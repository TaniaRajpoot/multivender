const express = require("express");
const router = express.Router();
const Messages = require("../model/messages");
const ErrorHandler = require("../utils/ErrorHandler");
const catchAsyncError = require("../middleware/catchAsyncErrors");
const cloudinary = require("../config/cloudinary");
const { isUserOrSeller } = require("../middleware/auth");
const { findOwnChat } = require("../utils/chat");

// Create new message
router.post(
  "/create-new-message",
  isUserOrSeller,
  catchAsyncError(async (req, res, next) => {
    try {
   
   
      const { sender, text, conversationId, images } = req.body;
      await findOwnChat(req, conversationId, sender ?? "");

      let imageData;

      if (images) {
        const uploadedImage = await cloudinary.uploader.upload(images, {
          folder: "messages",
          resource_type: "auto",
        });
        
        imageData = {
          public_id: uploadedImage.public_id,
          url: uploadedImage.secure_url,
        };
      }

      const message = new Messages({
        conversationId,
        text: text || undefined,
        sender,
        images: imageData || undefined,
      });

      await message.save();

      res.status(201).json({
        success: true,
        message,
      });
    } catch (error) {
      return next(new ErrorHandler(error.message, error.statuscode || 500));
    }
  })
);

// Get all messages with conversation ID
router.get(
  "/get-all-messages/:id",
  isUserOrSeller,
  catchAsyncError(async (req, res, next) => {
    try {
      await findOwnChat(req, req.params.id);

      const messages = await Messages.find({
        conversationId: req.params.id,
      });

      res.status(201).json({
        success: true,
        messages,
      });
    } catch (error) {
      return next(new ErrorHandler(error.message, error.statuscode || 500));
    }
  })
);

module.exports = router;