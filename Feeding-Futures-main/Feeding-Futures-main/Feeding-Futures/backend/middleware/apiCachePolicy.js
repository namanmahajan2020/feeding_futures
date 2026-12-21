/**
 * API responses contain authenticated, administrative, or changing data.
 * Keep browser and intermediary caches out of the API layer; Redis caches
 * selected Admin reads separately on the server.
 */
export function noStoreApiResponse(_req, res, next) {
  res.setHeader("Cache-Control", "no-store");
  next();
}
