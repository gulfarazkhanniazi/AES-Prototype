const mongoose = require("mongoose");

const productSchema = new mongoose.Schema(
  {
    sku: { type: String, required: true, unique: true, trim: true, index: true },
    title: { type: String, default: "" },
    brand: { type: String, default: "" },
    condition: { type: String, default: "NEW" },
    price: { type: Number, default: 0 },
    floorPrice: { type: Number, default: null },
    ceilingPrice: { type: Number, default: null },
    /** Comma-separated or single identifier strings */
    mpn: { type: String, default: "" },
    oem: { type: String, default: "" },
    ipn: { type: String, default: "" },
    interchange: { type: String, default: "" },
    hollander: { type: String, default: "" },
    upc: { type: String, default: "" },
    ean: { type: String, default: "" },
    epid: { type: String, default: "" },
    /** Primary product image (POC display; photo check uses suspect images) */
    imageUrl: { type: String, default: null },
    imageUrls: { type: [String], default: [] },
    suspectsCounts: { type: Number, default: 0 },
    competitorsCounts: { type: Number, default: 0 },
    nonCompetitorsCounts: { type: Number, default: 0 },
    metadata: { type: mongoose.Schema.Types.Mixed, default: {} },
  },
  { timestamps: true },
);

module.exports = mongoose.model("Product", productSchema);
