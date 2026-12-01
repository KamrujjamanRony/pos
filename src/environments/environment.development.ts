/**
 * Development (`ng serve`, `ng build -c development`). Calls still go to `/api`;
 * `proxy.conf.json` forwards them to the local API, which avoids CORS.
 * Change the target there (not here) if your API runs on another port.
 */
export const environment = {
  production: false,
  name: "development",
  apiBaseUrl: "/api",
  apiTarget: "http://localhost:1005/p",
  features: { uploads: true },
};
