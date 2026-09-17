export const STEP_ORDER = [
  'phone_pending',
  'phone_verified',
  'identity',
  'vehicle',
  'guarantor',
  'payout',
  'documents',
  'pin_created',
  'submitted',
];

export const ROUTE_FOR_STEP = {
  phone_pending: '/(onboarding)/phone',
  phone_verified: '/(onboarding)/identity',
  identity: '/(onboarding)/vehicle',
  vehicle: '/(onboarding)/guarantor',
  guarantor: '/(onboarding)/payout',
  payout: '/(onboarding)/documents',
  documents: '/(onboarding)/pin',
  pin_created: '/(onboarding)/complete',
  submitted: '/(onboarding)/complete',
};

export function routeForStep(step) {
  return ROUTE_FOR_STEP[step] || ROUTE_FOR_STEP.phone_pending;
}

export function stepIndex(step) {
  const i = STEP_ORDER.indexOf(step);
  return i === -1 ? 0 : i;
}

export function nextStep(currentStep) {
  const idx = stepIndex(currentStep);
  return STEP_ORDER[idx + 1] || currentStep;
}
