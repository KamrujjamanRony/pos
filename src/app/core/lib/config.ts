import { environment } from "../../../environments/environment";

/**
 * Runtime configuration. The browser only ever calls this site's own `/api`
 * path; IIS (`public/web.config`) in production and `ng serve`
 * (`proxy.conf.json` → http://localhost:1005) in development forward it to the
 * POS API. The values come from `src/environments/`.
 */
export const config = {
  appName: "BioPro POS",
  tagline: "Hospital equipment & reagents",
  environment: environment.name,
  production: environment.production,
  apiBaseUrl: environment.apiBaseUrl,
  apiTarget: environment.apiTarget,
  /** File uploads (gallery, employee photo and documents); off in production until B9 is fixed. */
  uploads: environment.features.uploads,
};
