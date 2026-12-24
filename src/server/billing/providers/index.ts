import "server-only";
import { bog } from "./bog";
import { mock } from "./mock";
import { paddle } from "./paddle";
import { providerIds, type PaymentProvider, type ProviderId } from "./types";

const all: Record<ProviderId, PaymentProvider> = { paddle, bog, mock };

export const isProviderId = (v: string): v is ProviderId => (providerIds as readonly string[]).includes(v);
export const getProvider = (id: ProviderId) => all[id];
export { providerIds };
