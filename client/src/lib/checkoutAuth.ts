export function checkoutRequiresMobile(loginMethod: string | null | undefined, localPreview = false) {
  return loginMethod !== 'phone-otp' && loginMethod !== 'review-demo' &&
    !(localPreview && loginMethod === 'standalone-dev-test');
}
