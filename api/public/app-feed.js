import { storage } from 'hatchable';
import { db } from 'lib/radar-db.js';
import { publicFeedImages } from 'lib/feed-images.js';
import { createPublicFeedHandler } from 'lib/public-offers-feed.js';
import { createKeyedRateLimiter, enforcePublicRateLimit } from 'lib/security.js';

const limiter = createKeyedRateLimiter({ windowMs: 60_000, max: 120 });
const handler = createPublicFeedHandler({ db, storage, publicFeedImages });

export const access = 'public';
export const methods = ['GET'];

// Public read-only feed for the public site and Android app. Same eligibility
// as the storefront (approved/published + official price <=24h); no secret in
// clients. Collection/publication stay off until Emerson re-enables them in a
// separate step, so an empty catalog is the honest expected response for now.
export default async function appFeed(req, res) {
  if (!enforcePublicRateLimit(limiter, req, res)) return;
  return handler(req, res);
}
