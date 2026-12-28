const express = require("express");
const router = express.Router();
const catchAsyncErrors = require("../middleware/catchAsyncErrors");
const Event = require("../model/event");
const ErrorHandler = require("../utils/ErrorHandler");
const cloudinary = require("../config/cloudinary");
const { isSeller, isAuthenticated, isAdmin } = require("../middleware/auth");
const { publicItem, publicShop } = require("../utils/publicFields");

// Create a new event
router.post(
  "/create-event",
  isSeller,
  catchAsyncErrors(async (req, res, next) => {
    const { images } = req.body;
    // Always the shop that is logged in, whatever shop id was sent
    const shop = req.seller;

    if (!images || images.length === 0) {
      return next(new ErrorHandler("Please upload at least one image", 400));
    }

    // Upload images to Cloudinary
    const uploadPromises = images.map((image) =>
      cloudinary.uploader.upload(image, {
        folder: "events",
        resource_type: "auto",
      })
    );

    const uploadedImages = await Promise.all(uploadPromises);

    const imageData = uploadedImages.map((result) => ({
      public_id: result.public_id,
      url: result.secure_url,
    }));

    const eventData = {
      ...req.body,
      images: imageData,
      shopId: String(shop._id),
      shop: publicShop(shop),
    };

    const event = await Event.create(eventData);

    res.status(201).json({
      success: true,
      message: "Event created successfully",
      event,
    });
  })
);

// Get all events of a shop
router.get(
  "/get-all-events/:id",
  catchAsyncErrors(async (req, res, next) => {
    console.log("Getting events for shop:", req.params.id);

    // Try finding by both shopId and shop._id to handle different schema structures
    const events = await Event.find({
      $or: [{ shopId: req.params.id }, { "shop._id": req.params.id }],
    });

    console.log("Found events:", events.length);

    res.status(200).json({
      success: true,
      events: events.map(publicItem),
    });
  })
);

// Delete event
router.delete(
  "/delete-shop-event/:id",
  isSeller,
  catchAsyncErrors(async (req, res, next) => {
    const eventId = req.params.id;
    const event = await Event.findById(eventId);

    if (!event) {
      return next(new ErrorHandler("Event not found", 404));
    }

    if (String(event.shopId) !== String(req.seller._id)) {
      return next(new ErrorHandler("You can only delete your own events", 403));
    }

    // Delete images from Cloudinary
    if (event.images && event.images.length > 0) {
        const deletePromises = event.images.map((image) => {
            // Check if it's the new format (object with public_id)
            if (image.public_id) {
                return cloudinary.uploader.destroy(image.public_id);
            }
            // Skip if it's old format (just a string filename)
            return Promise.resolve();
        });

        await Promise.all(deletePromises);
    }

    // Delete event from database
    await Event.findByIdAndDelete(eventId);

    res.status(200).json({
      success: true,
      message: "Event and associated images deleted successfully",
    });
  })
);

// Get all events (for all shops)
router.get(
  "/get-all-events",
  catchAsyncErrors(async (req, res, next) => {
    const events = await Event.find();
    res.status(200).json({
      success: true,
      events: events.map(publicItem),
    });
  })
);

//get all Events ---- (Admin)
router.get(
  "/admin-all-events",
  isAuthenticated,
  isAdmin("Admin"),
  catchAsyncErrors(async (req, res, next) => {
    try {
      const events = await Event.find().sort({
        createdAt: -1,
      });
      res.status(200).json({
        success: true,
        events,
      });
    } catch (error) {
      return next(new ErrorHandler(error.message, 500));
    }
  })
);


module.exports = router;