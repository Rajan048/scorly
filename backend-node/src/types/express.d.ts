import type { AuthPrincipal } from '../auth/types.js';
import type { RequestContext, TenantContext } from './tenant-context.js';

declare global {
  namespace Express {
    interface Locals {
      requestContext?: RequestContext;
      requestId?: string;
      tenantContext?: TenantContext;
      authPrincipal?: AuthPrincipal;
      validated?: {
        body?: unknown;
        params?: unknown;
        query?: unknown;
      };
    }
  }
}

export {};
