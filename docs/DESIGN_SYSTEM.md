# NXRENT design system

This document describes the **implemented** owner/renter/admin workspace UI system in this repository. It is the permanent standard for product UI. Do not invent a conflicting theme.

Related agent rule: [`.cursor/rules/nxrent-design-system.mdc`](../.cursor/rules/nxrent-design-system.mdc).

---

## Stack

| Layer | Implementation |
|-------|----------------|
| Framework | Next.js (App Router) + React |
| Styling | Tailwind CSS 4 + large portal CSS (`app/saas-portal.css`, `app/nx-workspace-surface.css`, `app/globals.css`) |
| Icons | Lucide React |
| Shared class tokens | [`lib/workspace-ui.ts`](../lib/workspace-ui.ts) |
| Hub primitives | [`workspace-hub-header.tsx`](../app/_components/workspace-hub-header.tsx), [`workspace-hub-primitives.tsx`](../app/_components/workspace-hub-primitives.tsx) (`WorkspaceHubChromeShell`, `WorkspaceHubKpiBand`), [`workspace-hub-kpi-card.tsx`](../app/_components/workspace-hub-kpi-card.tsx), [`workspace-panel.tsx`](../app/_components/workspace-panel.tsx), [`workspace-empty-state.tsx`](../app/_components/workspace-empty-state.tsx), [`workspace-attention-bar.tsx`](../app/_components/workspace-attention-bar.tsx) |

shadcn/ui is **not** the primary workspace chrome. Prefer `WORKSPACE_*` classes and existing hub components over introducing a second component library for owner shells.

---

## Design tokens (`:root` in `app/globals.css`)

### Brand / surfaces

| Token | Value | Role |
|-------|-------|------|
| `--nx-ink` | `#0f172a` | Primary text |
| `--nx-muted` | `#64748b` | Secondary text |
| `--nx-muted-light` | `#94a3b8` | Tertiary / kickers |
| `--nx-canvas` | `#f8fafc` | Page / stage background |
| `--nx-surface` | `#ffffff` | Cards, sidebar |
| `--nx-surface-soft` | `#f1f5f9` | Soft fills |
| `--nx-border` | `#e2e8f0` | Default borders |
| `--nx-line` | `rgba(15,23,42,0.08)` | Hairlines |
| `--nx-line-strong` | `rgba(15,23,42,0.14)` | Stronger dividers |
| `--nx-accent` | `#2563eb` | Primary actions / active nav |
| `--nx-accent-hover` | `#1d4ed8` | Hover |
| `--nx-accent-soft` | `rgba(37,99,235,0.1)` | Soft accent fill |
| `--nx-success` | `#16a34a` | Success |
| `--nx-warning` | `#d97706` | Warning |
| `--nx-danger` | `#dc2626` | Danger |

### Radius / shadow / rhythm

| Token | Typical value |
|-------|----------------|
| `--nx-radius-btn` | `10px` |
| `--nx-radius-card` | `12px` |
| `--nx-card-shadow` (`nx-workspace-surface.css`) | `0 1px 2px rgba(15,23,42,0.04)` |
| `--nx-stack-gap` (standalone shell) | `18px` |
| `--nx-ws-radius-sm/md/lg` (`saas-portal.css`) | `10px` / `14px` / `18px` |

Portal aliases (`--saas-*`) in `saas-portal.css` map to these `--nx-*` tokens. Prefer `--nx-*` or `WORKSPACE_*` classes in new code.

**Accent system:** black / blue / gray — primary CTA is blue (`#2563eb`), not black-as-primary (except rare legacy exceptions being migrated).

---

## Canonical page stack (owner hubs)

```
AppShell / ambient-stage (.saas-portal.standalone-shell)
  └─ WORKSPACE_HUB_PAGE_CLASS
       └─ WorkspaceHubChromeShell (WORKSPACE_HUB_CHROME_CLASS)
            ├─ WorkspaceHubHeader (title, subtitle, actions)
            ├─ WorkspaceHubKpiBand (optional)
            └─ section nav (nx-workspace-hub-sections) when needed
       └─ content panels (WORKSPACE_PANEL_* / WorkspacePanel)
```

Examples already following this pattern: Renters, Alerts, Renewals, Collections, Workspace setup, Documents, Waitlist.

### Page root

```ts
import { WORKSPACE_HUB_PAGE_CLASS } from "@/lib/workspace-ui";
// className={WORKSPACE_HUB_PAGE_CLASS}
```

Max width ~1600px, horizontal padding `px-3 sm:px-5 lg:px-8`.

### Header + actions

```tsx
import { WorkspaceHubHeader } from "@/app/_components/workspace-hub-header";
import { WorkspaceHubChromeShell, WorkspaceHubSecondaryLink, WorkspaceHubPrimaryButton } from "@/app/_components/workspace-hub-primitives";
```

Use `WORKSPACE_HUB_BTN_PRIMARY_CLASS` / `SECONDARY` for page CTAs; `*_COMPACT_CLASS` inside tables and toolbars.

### Panels

| Export | Use |
|--------|-----|
| `WORKSPACE_PANEL_CLASS` | Default white card |
| `WORKSPACE_PANEL_PAD_CLASS` | Padded form/settings card |
| `WORKSPACE_PANEL_OVERFLOW_CLASS` | Tables / clipped lists |
| `WORKSPACE_PANEL_EMPTY_CLASS` | Large empty onboarding blocks |
| `WORKSPACE_PANEL_DASHED_CLASS` | Placeholders / upgrade hints |
| `WorkspacePanel` | Optional motion wrapper around panel class |

In-panel hierarchy (dashboard / alerts style):

- Kicker: `text-[10px] font-bold uppercase tracking-[0.1em] text-slate-400`
- Title: `text-sm font-semibold tracking-tight text-slate-900` (or `nx-dashboard-panel__title`)
- Body copy: `text-[13px] text-slate-500`

Avoid **card-in-card**: when a route already wraps content in `CollectionsUnifiedPanel` / one `WORKSPACE_PANEL_*`, flatten inner sections (borders/dividers), do not nest another full white card.

### KPI strip

- `WorkspaceHubKpiBand` + `WorkspaceHubKpiCard`
- Grids: `WORKSPACE_KPI_GRID_2_CLASS` … `_5_CLASS`
- Focus chips: `WorkspaceAttentionBar` (only counts `> 0`)

### Badges / inputs / links

| Token | Role |
|-------|------|
| `WORKSPACE_BADGE_NEUTRAL_CLASS` | Default pill |
| `WORKSPACE_BADGE_SUCCESS_CLASS` | Success |
| `WORKSPACE_BADGE_WARNING_CLASS` | Warning |
| `WORKSPACE_BADGE_DANGER_CLASS` | Danger |
| `WORKSPACE_BADGE_INFO_CLASS` | Info / blue |
| `WORKSPACE_INPUT_CLASS` | Text inputs / selects |
| `WORKSPACE_LINK_CLASS` | Inline text links |
| `WORKSPACE_SKELETON_CLASS` | Loading placeholders |
| `WORKSPACE_EMPTY_STATE_CLASS` / `WorkspaceEmptyState` | Empty panels |

---

## Navigation

- Owner sidebar: `app/owner-workspace-sidebar.css` + `lib/owner-nav.ts`
- Active item: blue accent bar / soft fill (`--saas-accent` / `#2563eb`)
- Hub section tabs: `nx-workspace-hub-sections` / `nx-workspace-hub-section` (underline active)
- Secondary subnav (e.g. Collections): flat text links with blue underline — not a gray pill tray

---

## Surfaces by workspace

| Workspace | Notes |
|-----------|--------|
| Owner (`.saas-portal`) | Soft canvas stage, white sidebar, hub stack above |
| Renter portal | `app/renter-portal.css` — same radius/token family; simpler flows |
| Admin | `app/admin/admin-workspace.css` — aliases `--admin-*` → `--nx-*` |

Same visual language; different nav and permissions.

---

## Accessibility & UX requirements

- Focus: `focus-visible:ring-2 focus-visible:ring-blue-500/40` (built into hub buttons/inputs)
- Meaningful empty states with a next action when possible
- Loading: skeletons or inline loaders — not blank panels
- Destructive actions: confirm; use danger button/badge tokens
- Responsive: hubs already stack; keep touch targets ~36–44px for primary actions
- Respect `prefers-reduced-motion` when using Framer Motion (`WorkspacePanel`, hub header)

---

## Plans & integrations (non-visual)

UI polish must **not** change:

- Auth / role gates
- Stripe / Square billing behavior
- Starter / Growth / Scale entitlements (`lib/plans`, section gates)
- SMS / Telnyx or support piping

---

## Anti-patterns

- One-off `rounded-2xl` + heavy custom shadows next to hub cards
- Slate-950 / black primary buttons when blue hub primary exists
- Duplicate local `inputCls` instead of `WORKSPACE_INPUT_CLASS`
- Ad-hoc status pills instead of `WORKSPACE_BADGE_*`
- Purple / indigo marketing gradients inside the product shell
- Crowded multi-row filter chrome without using shared segmented / chip patterns

---

## Adding a new owner page (checklist)

1. Wire route + `OWNER_WORKSPACE_NAV` / plan gates as needed.
2. Wrap with `AppShell` + `ambient-stage` / existing shell pattern for that area.
3. Use `WORKSPACE_HUB_PAGE_CLASS` + `WorkspaceHubChromeShell` + `WorkspaceHubHeader`.
4. Add KPI band only if the page has real summary metrics.
5. Put content in `WORKSPACE_PANEL_*` (one outer card when possible).
6. Use hub buttons, inputs, badges, Lucide icons.
7. Cover loading, empty, and error.
8. Spot-check desktop + narrow widths against Renters / Collections / Alerts.

---

## Key files

| Path | Purpose |
|------|---------|
| `app/globals.css` | `--nx-*` tokens |
| `app/nx-workspace-surface.css` | Portal surface, hub KPI, collections, dashboard panels |
| `app/saas-portal.css` | Portal shell, page overrides |
| `lib/workspace-ui.ts` | Shared Tailwind class exports |
| `app/_components/workspace-hub-header.tsx` | Hub page header |
| `app/_components/workspace-hub-primitives.tsx` | Chrome shell, KPI band, hub buttons/links |
| `app/_components/workspace-hub-kpi-card.tsx` | KPI card |
| `app/_components/workspace-attention-bar.tsx` | Focus / attention chips |
| `app/_components/workspace-panel.tsx` | Panel wrapper |
| `app/_components/workspace-empty-state.tsx` | Empty state |
| `app/owner-workspace-sidebar.css` | Sidebar |
| `app/renter-portal.css` | Renter portal |
| `app/admin/admin-workspace.css` | Admin aliases |
