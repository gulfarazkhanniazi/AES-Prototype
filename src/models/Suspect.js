const mongoose = require("mongoose");

const suspectSchema = new mongoose.Schema(
  {
    productId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Product",
      required: true,
      index: true,
    },
    legacyItemId: { type: String, required: true, unique: true, trim: true },
    title: { type: String, required: true },
    brand: { type: String, default: "" },
    condition: { type: String, default: "NEW" },
    price: { type: Number, required: true },
    shippingCost: { type: Number, default: 0 },
    totalPrice: { type: Number, default: 0 },
    mpn: { type: String, default: null },
    oem: { type: String, default: null },
    ipn: { type: String, default: null },
    interchange: { type: String, default: null },
    hollander: { type: String, default: null },
    upc: { type: String, default: null },
    ean: { type: String, default: null },
    epid: { type: String, default: null },
    gtin: { type: String, default: null },
    shortDescription: { type: String, default: null },
    /** Primary listing image (Phase 7 photo check uses this one only) */
    imageUrl: { type: String, default: null },
    imageUrls: { type: [String], default: [] },
    /** Proposal §5.2 card fields */
    itemLocation: { type: String, default: "US" },
    buyingFormat: { type: String, default: "FIXED_PRICE" },
    quantity: { type: Number, default: 1 },
    seller: {
      type: {
        username: String,
        feedbackScore: Number,
        feedbackPercentage: String,
      },
      default: () => ({ username: "poc_seller", feedbackScore: 100, feedbackPercentage: "99.0" }),
    },
    /** true = Compete, false = Don't Compete, null = unlabeled / Review */
    isCompetitor: { type: Boolean, default: null },
    metadata: { type: mongoose.Schema.Types.Mixed, default: {} },
  },
  { timestamps: true },
);

suspectSchema.index({ productId: 1, isCompetitor: 1 });

module.exports = mongoose.model("Suspect", suspectSchema);
