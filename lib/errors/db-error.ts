import { ZodError } from "zod";

export type AppErrorCode =
  | "UNAUTHENTICATED"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "VALIDATION_ERROR"
  | "CONFLICT"
  | "RATE_LIMITED"
  | "CONFIG_MISSING"
  | "AUTH_PROVIDER_ERROR"
  | "INTERNAL_ERROR";

export class AppError extends Error {
  public readonly code: AppErrorCode;
  public readonly status: number;

  constructor(code: AppErrorCode, message: string, status: number = 400) {
    super(message);
    this.name = "AppError";
    this.code = code;
    this.status = status;
  }
}

interface PostgresLikeError {
  code?: string;
  message?: string;
  status?: number;
}

/**
 * Maps raw PostgreSQL / Supabase errors into safe, user-facing AppError instances
 * without exposing internal table names, constraint names, or stack details.
 */
export function mapDatabaseError(
  error: unknown,
  fallbackMessage = "Operation could not be completed."
): AppError {
  if (error instanceof AppError) {
    return error;
  }

  if (error instanceof ZodError) {
    return new AppError(
      "VALIDATION_ERROR",
      error.issues[0]?.message ?? "Submitted data failed validation.",
      400
    );
  }

  const err = (typeof error === "object" && error !== null ? error : {}) as PostgresLikeError;
  const pgCode = err.code ?? "";
  const rawMessage = (err.message ?? "").toLowerCase();

  if (
    pgCode === "42501" ||
    rawMessage.includes("row-level security") ||
    rawMessage.includes("permission denied")
  ) {
    return new AppError("FORBIDDEN", "You do not have permission to perform this action.", 403);
  }

  if (pgCode === "23505" || rawMessage.includes("duplicate key")) {
    return new AppError(
      "CONFLICT",
      "This record already exists or conflicts with an active entry.",
      409
    );
  }

  if (pgCode === "23503") {
    return new AppError("NOT_FOUND", "Referenced trip or member record was not found.", 404);
  }

  if (pgCode === "23514" || pgCode === "22P02") {
    return new AppError("VALIDATION_ERROR", "Submitted data failed integrity validation.", 400);
  }

  if (pgCode === "P0001") {
    // Explicit domain exceptions raised from our controlled SECURITY DEFINER RPCs
    if (rawMessage.includes("unauthenticated")) {
      return new AppError("UNAUTHENTICATED", "Please sign in to continue.", 401);
    }
    if (rawMessage.includes("duplicate membership")) {
      return new AppError("CONFLICT", "You are already an active member of this trip.", 409);
    }
    if (rawMessage.includes("currency locked")) {
      return new AppError(
        "CONFLICT",
        "Base currency cannot be changed after expenses or settlements have been recorded.",
        409
      );
    }
    if (rawMessage.includes("trip owner")) {
      return new AppError(
        "FORBIDDEN",
        rawMessage.includes("transfer ownership") && rawMessage.includes("only the current")
          ? "Only the current trip owner can transfer ownership."
          : "The trip owner cannot be removed or demoted without ownership transfer.",
        403
      );
    }
    if (rawMessage.includes("new owner")) {
      return new AppError(
        "VALIDATION_ERROR",
        "Select another active member of this trip to receive ownership.",
        400
      );
    }
    if (rawMessage.includes("invalid lifecycle")) {
      return new AppError("VALIDATION_ERROR", "This trip status transition is not permitted.", 400);
    }
    if (rawMessage.includes("eligibility")) {
      return new AppError(
        "VALIDATION_ERROR",
        "One or more selected participants were not active members at the expense date/time.",
        400
      );
    }
    if (rawMessage.includes("intended receiver")) {
      return new AppError(
        "FORBIDDEN",
        "Only the intended receiver can confirm or dispute this settlement.",
        403
      );
    }
    if (rawMessage.includes("payer or creator")) {
      return new AppError(
        "FORBIDDEN",
        "Only the settlement payer or creator can cancel an unconfirmed settlement.",
        403
      );
    }
    if (rawMessage.includes("dispute reason")) {
      return new AppError(
        "VALIDATION_ERROR",
        "Dispute reason must be between 3 and 500 characters.",
        400
      );
    }
    if (rawMessage.includes("settlement")) {
      return new AppError(
        "VALIDATION_ERROR",
        "This settlement request is invalid or cannot transition from its current state.",
        400
      );
    }
    if (rawMessage.includes("conflict")) {
      return new AppError(
        "CONFLICT",
        "Record was modified by another member. Refreshing latest data.",
        409
      );
    }
    if (rawMessage.includes("archived")) {
      return new AppError("FORBIDDEN", "Archived trips are read-only and cannot be modified.", 403);
    }
    if (rawMessage.includes("forbidden") || rawMessage.includes("admin")) {
      return new AppError(
        "FORBIDDEN",
        "Only authorized trip administrators can perform this action.",
        403
      );
    }
    if (rawMessage.includes("expired")) {
      return new AppError("VALIDATION_ERROR", "This invitation has expired.", 410);
    }
    if (
      rawMessage.includes("invalid") ||
      rawMessage.includes("revoked") ||
      rawMessage.includes("used")
    ) {
      return new AppError(
        "VALIDATION_ERROR",
        "This invitation is invalid or has already been used.",
        400
      );
    }
    if (rawMessage.includes("email mismatch")) {
      return new AppError(
        "FORBIDDEN",
        "This invitation was issued for a different email address.",
        403
      );
    }
  }

  if (rawMessage.includes("rate limit") || err.status === 429) {
    return new AppError(
      "RATE_LIMITED",
      "Too many attempts. Please wait briefly before trying again.",
      429
    );
  }

  if (
    pgCode === "phone_provider_disabled" ||
    pgCode === "email_provider_disabled" ||
    pgCode === "provider_disabled" ||
    pgCode === "signup_disabled" ||
    pgCode === "otp_disabled" ||
    rawMessage.includes("unsupported phone provider") ||
    rawMessage.includes("unsupported provider") ||
    rawMessage.includes("provider is not enabled") ||
    rawMessage.includes("phone logins are disabled") ||
    rawMessage.includes("email logins are disabled") ||
    rawMessage.includes("signups not allowed")
  ) {
    return new AppError(
      "CONFIG_MISSING",
      "This sign-in provider is not enabled on the Supabase project. Enable it in Supabase Authentication Providers.",
      400
    );
  }

  if (pgCode === "invalid_credentials" || rawMessage.includes("invalid login credentials")) {
    return new AppError("UNAUTHENTICATED", "Incorrect email or password.", 401);
  }

  if (pgCode === "email_not_confirmed" || rawMessage.includes("email not confirmed")) {
    return new AppError(
      "UNAUTHENTICATED",
      "Please verify your email address before signing in.",
      401
    );
  }

  if (
    pgCode === "email_address_invalid" ||
    (rawMessage.includes("email address") && rawMessage.includes("invalid"))
  ) {
    return new AppError(
      "VALIDATION_ERROR",
      "Please enter a valid, deliverable email address.",
      400
    );
  }

  if (pgCode === "user_already_exists" || rawMessage.includes("already registered")) {
    return new AppError(
      "CONFLICT",
      "An account with this email already exists. Try signing in instead.",
      409
    );
  }

  if (pgCode === "weak_password" || rawMessage.includes("password should be at least")) {
    return new AppError(
      "VALIDATION_ERROR",
      "Password does not meet security requirements (minimum 8 characters).",
      400
    );
  }

  if (
    pgCode === "otp_expired" ||
    rawMessage.includes("otp") ||
    rawMessage.includes("token has expired") ||
    rawMessage.includes("expired or is invalid")
  ) {
    return new AppError("VALIDATION_ERROR", "Verification code is invalid or has expired.", 400);
  }

  if (
    rawMessage.includes("fetch failed") ||
    rawMessage.includes("failed to fetch") ||
    rawMessage.includes("network") ||
    rawMessage.includes("econnrefused") ||
    rawMessage.includes("enotfound") ||
    rawMessage.includes("etimedout") ||
    rawMessage.includes("unable to connect")
  ) {
    return new AppError(
      "AUTH_PROVIDER_ERROR",
      "Network error while contacting the authentication service. Please try again.",
      503
    );
  }

  return new AppError("INTERNAL_ERROR", fallbackMessage, 500);
}
