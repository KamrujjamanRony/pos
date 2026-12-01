/**
 * Production build (`ng build`). The browser calls this site's own `/api`;
 * IIS (`public/web.config`) forwards it to the live POS API, so the API's
 * address never reaches the browser.
 */
export const environment = {
  production: true,
  name: "production",
  apiBaseUrl: "/api",
  /** Where `/api` ends up — shown on the settings screen, never called directly. */
  apiTarget: "https://apibiopro.amanstall.com/p",
  /**
   * Release switches. Uploads stay off until the API serves uploaded files
   * and their security is verified (KNOWN_ISSUES B9).
   */
  features: { uploads: false },
};
