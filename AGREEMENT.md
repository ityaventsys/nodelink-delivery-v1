# NodeLink working agreement

Two developers, one repo. Client and rider are separate Expo apps.

## Ownership (default, not exclusive)

- `apps/client` — send / track customer flow
- `apps/rider` — presence / jobs
- `packages/shared` — tokens, phone helpers, order statuses only. No screens.
- `supabase/migrations` — append-only. Never rewrite a committed migration.
- EAS credentials — both on the same Expo org. Do not regenerate keystores.

## Rules

1. Separate bundle ids: `ng.nodelink.client` and `ng.nodelink.rider`.
2. Separate EAS `projectId`s. Run `eas init` inside each app. Never copy the id.
3. Neither app ships the Supabase service-role key.
4. Order writes go through RPCs. No raw inserts from mobile.
5. Status strings live in `packages/shared` and Postgres. Do not hard-code copies in screens.
6. Schema changes: migration + shared type/constant in the same PR.
7. Same Expo SDK version in both apps.
8. Auth storage keys must differ (`nodelink-client-auth` vs `nodelink-rider-auth`).

## Git

- `main` stays installable.
- Branch names: `client/…`, `rider/…`, `db/…`, `shared/…`.
- PRs required for `supabase/` and `packages/shared`.
