/**
 * Passcode behind the master lists edited from Item and Customer registration.
 *
 * Category, unit, origin, brand, area and referral source are referenced by
 * every item or customer, so each add, rename and delete is confirmed with a
 * supervisor passcode. Nothing is remembered between actions: one change, one check.
 */
const PASSCODE = "1223";

export function verifySetupPasscode(code: string): boolean {
  return code.trim() === PASSCODE;
}
