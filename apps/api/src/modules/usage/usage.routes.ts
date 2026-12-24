import { Router } from 'express';
import type { ApiResponse } from '@creatiq/shared';
import { requireAuth } from '../../middleware/auth.js';
import { getDailyBudgetSummary, type BudgetSummaryDto } from './budget.service.js';

export const usageRouter = Router();

usageRouter.use(requireAuth);

usageRouter.get('/summary', async (req, res, next) => {
  try {
    const data = await getDailyBudgetSummary(req.authUser!.id);
    const response: ApiResponse<BudgetSummaryDto> = {
      success: true,
      data,
      error: null,
    };
    res.status(200).json(response);
  } catch (err) {
    next(err);
  }
});
