"use client";

import { inferAdditionalFields, organizationClient } from "better-auth/client/plugins";
import { createAuthClient } from "better-auth/react";
import { ac, roles } from "@/server/permissions";

export const authClient = createAuthClient({
  plugins: [
    organizationClient({ ac, roles }),
    inferAdditionalFields({
      user: {
        locale: { type: "string", required: false },
        consentVersion: { type: "string", required: false },
      },
    }),
  ],
});
