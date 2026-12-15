// Enable writes only on an API base URL whose Mobile R4 Lần 2 deployment has
// been verified. A successful legacy request or an R4 list read is insufficient.
export function hasMobileR4Contract(baseURL?: string) {
  const verified = process.env.EXPO_PUBLIC_R4_VERIFIED_API_BASE_URL?.trim().replace(/\/+$/, '');
  return !!verified && baseURL?.replace(/\/+$/, '') === verified;
}

export function requireMobileR4Contract(baseURL?: string) {
  if (!hasMobileR4Contract(baseURL)) throw Error('mobile_r4_contract_unverified');
}

export function isMobileR4ContractBlock(error: unknown) {
  const message = (error as { message?: string } | null)?.message;
  return message === 'mobile_r4_contract_unverified' || message === 'crew_r4_preparation_required';
}

export const r4WriteConfig = { roadguardR4Write: true } as const;
