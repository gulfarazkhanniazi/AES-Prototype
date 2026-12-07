/**
 * Testing seed images — SMALL auto-part closeups.
 * NEW set = clean / new-looking parts.
 * USED set = rusty / dirty / damaged / salvage parts (verified).
 */
const pexels = (id, slug) =>
  slug
    ? `https://images.pexels.com/photos/${id}/${slug}.jpeg?auto=compress&cs=tinysrgb&w=640&h=480`
    : `https://images.pexels.com/photos/${id}/pexels-photo-${id}.jpeg?auto=compress&cs=tinysrgb&w=640&h=480`;

const unsplash = (id) =>
  `https://images.unsplash.com/${id}?auto=format&fit=crop&w=640&h=480&q=70`;

/** Clean / new-looking part closeups */
const DEMO_IMAGES = Object.freeze({
  productNew: pexels("12623528"),
  productUsed: pexels("9581527"), // damaged taillight (USED product hero)
  productSkip: pexels("30991492"),

  compete: pexels("28986832"),
  interchange: pexels("16527890"),
  hollander: pexels("13350018"),
  upc: pexels("34277923"),
  ean: pexels("4022543"),
  epid: pexels("12749794"),

  photoOk: pexels("10187152"),
  photoUsed: pexels("8175407"), // rusty hub — must look USED
  photoReject: unsplash("photo-1506905925346-21bda4d32df4"),
  photoLow: pexels("577514"),

  condition: pexels("18904912"),
  side: pexels("12467732"),
  kit: pexels("10051259"),
  junk: pexels("17505525"),
  own: pexels("190574"),
  loc: pexels("159298", "gears-cogs-machine-machinery-159298"),
  auction: pexels("19828709"),
  low: pexels("28872457"),
  high: pexels("37407866"),
  nomatch: pexels("32727226"),
  review: pexels("39103215"),
  forparts: pexels("576332"),
});

/**
 * Worn / rusty / salvage parts for USED product + USED suspect rows.
 * Only visually verified used/damaged imagery.
 */
const DEMO_IMAGES_USED = Object.freeze({
  productUsed: pexels("9581527"), // peeled bumper + aged taillight
  productNew: pexels("9581527"),
  productSkip: pexels("8175407"),

  compete: pexels("8175407"), // rusty hub / brake drum
  interchange: pexels("18923016"), // rusty vintage headlight
  hollander: pexels("38412198"), // pile of rusty brake discs
  upc: pexels("37133225"), // rusty fender + headlight
  ean: pexels("16114359"), // rusty hood + headlight
  epid: pexels("9271245"), // junk / burnt engine bay
  photoOk: pexels("25284580"), // rusty greasy engine parts
  photoUsed: pexels("38412198"), // rusty brake discs
  photoReject: unsplash("photo-1506905925346-21bda4d32df4"),
  photoLow: pexels("576332"), // dirty worn wiper
  condition: pexels("21470313"), // junkyard parts pile
  side: pexels("6275403"), // rusty door handle
  kit: pexels("9737302"), // weathered car door
  junk: pexels("5140393"), // rusty vehicle door
  // Remaining rows: more verified worn parts (reuse OK — all look used)
  own: pexels("18923016"),
  loc: pexels("8175407"),
  auction: pexels("37133225"),
  low: pexels("16114359"),
  high: pexels("9271245"),
  nomatch: pexels("25284580"),
  review: pexels("21470313"),
  forparts: pexels("5140393"),
});

function demoImage(key, condition = "NEW") {
  const used = String(condition || "").toUpperCase() === "USED";
  if (used && DEMO_IMAGES_USED[key]) return DEMO_IMAGES_USED[key];
  return DEMO_IMAGES[key] || DEMO_IMAGES.compete;
}

function imageForKey(key = "", condition = "NEW") {
  const map = String(condition).toUpperCase() === "USED" ? DEMO_IMAGES_USED : DEMO_IMAGES;
  const list = Object.values(map);
  let hash = 0;
  const s = String(key);
  for (let i = 0; i < s.length; i += 1) hash = (hash * 31 + s.charCodeAt(i)) >>> 0;
  return list[hash % list.length];
}

module.exports = {
  DEMO_IMAGES,
  DEMO_IMAGES_USED,
  demoImage,
  imageForKey,
};
