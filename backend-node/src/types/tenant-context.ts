/**
 * Future tenant scope contract. Phase 1 does not populate this context.
 * Institution identity must later come from a verified principal, never a request header.
 */
export type InstitutionId = string & { readonly __institutionIdBrand: unique symbol };

export interface TenantContext {
  readonly institutionId: InstitutionId;
}

export interface RequestContext {
  readonly requestId: string;
  readonly tenant?: TenantContext;
}
