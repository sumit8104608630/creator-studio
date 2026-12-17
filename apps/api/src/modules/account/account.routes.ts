import { Router } from 'express';
import { deleteAccountSchema, type ApiResponse } from '@creatiq/shared';
import { clearAuthCookies } from '../../lib/tokens.js';
import { requireAuth } from '../../middleware/auth.js';
import { requireCsrf, requireOrigin } from '../../middleware/csrf.js';
import { validateBody } from '../../middleware/validate.js';
import { deleteUserAccountSafely } from './account.service.js';

export const accountRouter = Router();

accountRouter.use(requireAuth);

accountRouter.delete(
  '/',
  requireOrigin({ requireHeader: true }),
  requireCsrf,
  validateBody(deleteAccountSchema),
  async (req, res, next) => {
    try {
      const { password } = req.body as { password: string };
      const result = await deleteUserAccountSafely(req.authUser!.id, password);
      clearAuthCookies(res);

      const response: ApiResponse<{ deleted: boolean; cleanupOutboxIds: string[] }> = {
        success: true,
        data: result,
        error: null,
      };
      res.status(200).json(response);
    } catch (err) {
      next(err);
    }
  },
);
