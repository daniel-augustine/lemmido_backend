import { COUNTRY_CURRENCY } from "@lemmido/shared";
import { z } from "zod";

export const approveSchema = z.object({
  quote_amount: z.number().int().positive(),
  currency: z.enum(Object.values(COUNTRY_CURRENCY)),
  helper_id: z.string().min(1),
  // Only for a service with no hourly rate; otherwise the service's rate is used
  overrun_rate: z.number().int().positive().optional(),
});

export const denySchema = z.object({
  denial_reason: z.string().trim().min(1),
});

export const changeHelperSchema = z.object({
  helper_id: z.string().min(1),
});

export const cancelSchema = z.object({
  cancellation_reason: z.string().trim().min(1),
});
