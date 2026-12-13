import { Request, Response } from 'express';
import status from 'http-status';
import { catchAsync } from '../../shared/catchAsync';
import { sendResponse } from '../../shared/sendResponse';
import AppError from '../../errorHelpers/AppError';
import { AiService } from './ai.service';
import { listingCopyRequestSchema, parseSearchRequestSchema } from './ai.validation';

const parseSearch = catchAsync(async (req: Request, res: Response) => {
  const parsed = parseSearchRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    throw new AppError(
      status.BAD_REQUEST,
      parsed.error.issues[0]?.message || 'Invalid search query',
    );
  }

  const result = await AiService.parseSearch(parsed.data.query);

  sendResponse(res, {
    httpStatusCode: status.OK,
    success: true,
    message: result.usedAI
      ? 'Smart search parsed successfully'
      : 'Fallback search applied',
    data: result,
  });
});

const generateListingCopy = catchAsync(async (req: Request, res: Response) => {
  const parsed = listingCopyRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    throw new AppError(
      status.BAD_REQUEST,
      parsed.error.issues[0]?.message || 'Invalid listing details',
    );
  }

  const result = await AiService.generateListingCopy(parsed.data);

  sendResponse(res, {
    httpStatusCode: status.OK,
    success: true,
    message: 'Listing copy generated successfully',
    data: result,
  });
});

export const AiController = {
  parseSearch,
  generateListingCopy,
};
