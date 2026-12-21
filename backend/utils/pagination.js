export function getPagination(req, { defaultLimit = 100, maxLimit = 500 } = {}) {
  const rawPage = Number(req.query.page ?? 1);
  const rawLimit = Number(req.query.limit ?? defaultLimit);
  const page = Number.isSafeInteger(rawPage) && rawPage > 0 ? rawPage : 1;
  const limit = Number.isSafeInteger(rawLimit) && rawLimit > 0 ? Math.min(rawLimit, maxLimit) : defaultLimit;
  return { page, limit, skip: (page - 1) * limit };
}

export async function findPage(Model, filter, pagination, sort, projection) {
  const find = Model.find(filter, projection).sort(sort).skip(pagination.skip).limit(pagination.limit).lean();
  const [data, total] = await Promise.all([find, Model.countDocuments(filter)]);
  return { data, total };
}

export function setPaginationHeaders(res, { page, limit }, total) {
  res.set("X-Total-Count", String(total));
  res.set("X-Page", String(page));
  res.set("X-Page-Size", String(limit));
}
