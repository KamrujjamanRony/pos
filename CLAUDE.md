You are an expert in TypeScript, Angular, and scalable web application development. You write functional, maintainable, performant, and accessible code following Angular and TypeScript best practices.

## TypeScript Best Practices

- Use strict type checking
- Prefer type inference when the type is obvious
- Avoid the `any` type; use `unknown` when type is uncertain

## Angular Best Practices

- Always use standalone components over NgModules
- Must NOT set `standalone: true` inside Angular decorators. It's the default in Angular v20+.
- Do NOT set `changeDetection: ChangeDetectionStrategy.OnPush` explicitly. `OnPush` is the default in Angular v22+.
- Use signals for state management
- Implement lazy loading for feature routes
- Do NOT use the `@HostBinding` and `@HostListener` decorators. Put host bindings inside the `host` object of the `@Component` or `@Directive` decorator instead
- Use `NgOptimizedImage` for all static images.
  - `NgOptimizedImage` does not work for inline base64 images.

## Accessibility Requirements

- It MUST pass all AXE checks.
- It MUST follow all WCAG AA minimums, including focus management, color contrast, and ARIA attributes.

### Components

- Keep components small and focused on a single responsibility
- Use `input()` and `output()` functions instead of decorators
- Use `model()` for two-way bound properties with `[(prop)]` syntax instead of pairing `input()` with `output()`
- Use `computed()` for derived state
- Use `linkedSignal()` for state derived from multiple reactive sources that must stay synchronized
- Prefer inline templates for small components
- Prefer Signal Forms (`@angular/forms/signals`) for new forms. They are stable in Angular v22+ and provide signal-based state, type-safe field access, and schema-based validation
- When not using Signal Forms, prefer Reactive forms instead of Template-driven ones
- Do NOT use `ngClass`, use `class` bindings instead
- Do NOT use `ngStyle`, use `style` bindings instead
- When using external templates/styles, use paths relative to the component TS file.

## State Management

- Use signals for local component state
- Use `computed()` for derived state
- Keep state transformations pure and predictable
- Do NOT use `mutate` on signals, use `update` or `set` instead

## Templates

- Keep templates simple and avoid complex logic
- Use native control flow (`@if`, `@for`, `@switch`) instead of `*ngIf`, `*ngFor`, `*ngSwitch`
- Use the async pipe to handle observables
- Do not assume globals like (`new Date()`) are available.

## Services

- Design services around a single responsibility
- Use the `providedIn: 'root'` option for singleton services
- Prefer the `@Service` decorator over `@Injectable({providedIn: 'root'})` for new singleton services (Angular v22+)
- Use the `inject()` function instead of constructor injection

## Project continuity (read first in every session)

Work resumes from tracked files at the repo root. At the start of a session read, in order:
`PROJECT_STATUS.md`, `TASK_BACKLOG.md`, `NEXT_SESSION.md`, `KNOWN_ISSUES.md`, `API_COVERAGE.md`,
`IMPLEMENTATION_LOG.md`; for release work also `RELEASE_READINESS.md`, `SECURITY_AUDIT.md`,
`ACCESSIBILITY_AUDIT.md`, `PERFORMANCE_AUDIT.md`, `FINAL_QA_REPORT.md`, `docs/BACKEND-HANDOVER.md`. Then check `git status`, the branch and the recent commits, and continue from the
first incomplete task in `TASK_BACKLOG.md`. Update these files (and `NEXT_SESSION.md` especially)
after every milestone and before ending a session.

- API contracts: `D:\IIS\pos\docs\30-11-2026\docs\README.md` and the Postman collection beside it
  are the source of truth. Never invent endpoints, fields or rules.
- API inventory: `node scripts/api-inventory.cjs` regenerates `API_COVERAGE.md` (195 operations) from the
  Postman collection; update its status tables when an operation's state changes.
- Dev API: `http://localhost:1005/p` (proxied as `/api` by `ng serve`). Test data lives only there.
- Never push, deploy, create accounts, or touch real/production data without the user's explicit OK.
  Local commits of tested milestones are fine; the user does not want pushes (session 5).
- Accessibility scan: `npx ng build`, `npm run a11y:stage`, `node scripts/serve-prod.mjs 4400`, then load
  `/__axe.min.js` in the page and run axe after entrance animations finish (~2.5 s).
