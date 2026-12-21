/** Maps Better Auth error codes to translation keys under auth.errors. */
export function authErrorKey(error: { code?: string; status?: number; message?: string } | null | undefined) {
  if (!error) return "generic" as const;
  if (error.status === 429) return "tooMany" as const;
  switch (error.code ?? error.message) {
    case "INVALID_EMAIL_OR_PASSWORD":
      return "invalidCredentials" as const;
    case "EMAIL_NOT_VERIFIED":
      return "emailNotVerified" as const;
    case "USER_ALREADY_EXISTS":
    case "USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL":
      return "userExists" as const;
    case "CONSENT_REQUIRED":
      return "consentRequired" as const;
    case "PASSWORD_TOO_SHORT":
      return "weakPassword" as const;
    case "INVALID_TOKEN":
      return "invalidToken" as const;
    default:
      return "generic" as const;
  }
}
