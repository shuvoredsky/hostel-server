import { Router } from 'express';
import { Role } from '../../../generated';
import { checkAuth } from '../../middleware/checkAuth';
import { AiController } from './ai.controller';
import {
  listingCopyIpRateLimiter,
  listingCopyUserRateLimiter,
  smartSearchRateLimiter,
} from './ai.rateLimit';

const router = Router();

router.post('/parse-search', smartSearchRateLimiter, AiController.parseSearch);

router.post(
  '/listing-copy',
  listingCopyIpRateLimiter,
  checkAuth(Role.OWNER),
  listingCopyUserRateLimiter,
  AiController.generateListingCopy,
);

export const AiRoutes = router;
