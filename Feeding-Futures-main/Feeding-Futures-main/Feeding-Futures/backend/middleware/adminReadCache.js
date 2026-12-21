import { requireAuth } from "./auth.js";

export function createAdminReadCacheMiddleware(cache) {
  const authorizeAdmin = requireAuth("admin");
  return (req, res, next) => {
    if (req.method !== "GET") return next();
    return authorizeAdmin(req, res, () => {
      const namespaceByPath = {
        "/api/admin/summary": "summary",
        "/api/admin/users": "users",
        "/api/admin/delivery-partners": "deliveryPartners",
        "/api/admin/feedback": "feedback",
        "/api/admin/donations": "donations",
      };
      const key = namespaceByPath[req.originalUrl.split("?", 1)[0]];
      return key ? cache[key](req, res, next) : next();
    });
  };
}
