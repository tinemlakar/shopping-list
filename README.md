# Supershop — ultimate shopping list v1

Slovenian-first household shopping-list PWA with store lists, purchase history, repeat-day drafts, a suggestion approval inbox, offline local trial mode, Supabase schema/auth integration, and a remote MCP endpoint for agents.

The product spec is in [`docs/product-spec.md`](docs/product-spec.md).

## What works now

Without Supabase credentials, the deployed app runs in **local trial mode**:

- Quick free-text add with Slovenian quantity/unit parsing (`2x mleko 1 l`, `500 g skute`, `3 paketi plenic`, `nujno: robčki`).
- Original text is preserved.
- Free-text stores with autocomplete and silent matching for obvious variants.
- Preferred store plus fallback stores.
- Store views, category grouping, and per-store learned category ordering from purchase sequence.
- Bought / unavailable / skipped outcomes with undo. Only bought creates purchase history.
- Purchase history with date, store, quantity, and buyer, grouped by calendar day.
- Repeat a previous day across all stores as an editable draft; recurring items preselected, one-offs unchecked.
- Running-low / out-now signals.
- Seeded recurring staples for cold start.
- Suggestion approval inbox: accept, edit then accept, snooze, reject. Suggestions never auto-add.
- Cleanup inbox for ambiguous item/store matches.
- Installable PWA with manifest, service worker, local persistence, and a local operation queue.
- Browser notifications for urgent items in the current device, after permission.
- MCP `initialize`, `tools/list`, and `ping` at `/api/mcp`.

Local trial data is stored in the browser on that device. It is not shared between Tine and his wife until Supabase is connected and the client data adapter is switched from local state to Supabase tables.

## Run locally

```bash
npm install
npm run dev
```

Open http://localhost:3000.

Checks:

```bash
npm test
npm run typecheck
npm run lint
npm run build
```

## Supabase setup

1. Create a Supabase project.
2. In Supabase Auth, enable Email sign-in and magic links.
3. Add redirect URLs:
   - `http://localhost:3000/auth/callback`
   - `https://shop.mlakar.xyz/auth/callback`
   - the Vercel preview URL + `/auth/callback` while testing previews
4. Run [`supabase/migrations/20270101000000_ultimate_shopping_v1.sql`](supabase/migrations/20270101000000_ultimate_shopping_v1.sql) in the Supabase SQL editor, or apply it with the Supabase CLI.
5. Copy `.env.example` to `.env.local` for local development and set the same variables in Vercel:

```bash
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_ANON_KEY=
NEXT_PUBLIC_SITE_URL=https://shop.mlakar.xyz
SUPABASE_SERVICE_ROLE_KEY=
MCP_AGENT_TOKEN=
MCP_HOUSEHOLD_ID=
MCP_AGENT_NAME=Muse
```

`SUPABASE_SERVICE_ROLE_KEY` and `MCP_AGENT_TOKEN` are server-only secrets. Never expose them with a `NEXT_PUBLIC_` prefix.

6. Sign in once through the app so `profiles` rows are created for both household members.
7. Create the household and memberships in SQL, replacing the email addresses:

```sql
insert into public.households (name, timezone, locale)
values ('Naše gospodinjstvo', 'Europe/Ljubljana', 'sl')
returning id;
```

```sql
insert into public.household_members (household_id, user_id, role)
select '<household-id>', id, 'owner'
from auth.users
where email = 'tine@example.com';

insert into public.household_members (household_id, user_id, role)
select '<household-id>', id, 'member'
from auth.users
where email = 'wife@example.com';
```

Both members have equal normal list permissions. `owner` only gates household administration and agent credentials.

8. Set `MCP_HOUSEHOLD_ID` to the household UUID and `MCP_AGENT_TOKEN` to a long random secret in Vercel.

The migration includes households, profiles, memberships, invitations, stores, canonical items, fallback-store joins, list entries, purchase events with future receipt-price fields, suggestions, cleanup proposals, agent connections, audit events, indexes, and row-level security policies.

### Agent tokens in the database

Instead of one environment token, an owner can create a revocable agent connection. Store only the SHA-256 hash of the token:

```sql
insert into public.agent_connections (household_id, name, client_description, token_hash, permission)
values (
  '<household-id>',
  'Muse',
  'Daily restock suggestions',
  encode(digest('<long-random-agent-token>', 'sha256'), 'hex'),
  'manage_except_delete'
);
```

The MCP server accepts either the environment token scoped by `MCP_HOUSEHOLD_ID` or a database token whose hash matches an unrevoked `agent_connections` row.

## MCP endpoint

Endpoint:

```text
https://shop.mlakar.xyz/api/mcp
```

Transport: Streamable HTTP style JSON-RPC over `POST`.

Example initialize:

```bash
curl -s https://shop.mlakar.xyz/api/mcp \
  -H 'content-type: application/json' \
  -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-03-26","capabilities":{},"clientInfo":{"name":"example","version":"1.0.0"}}}'
```

Example tools list:

```bash
curl -s https://shop.mlakar.xyz/api/mcp \
  -H 'content-type: application/json' \
  -d '{"jsonrpc":"2.0","id":2,"method":"tools/list","params":{}}'
```

Example restock context call:

```bash
curl -s https://shop.mlakar.xyz/api/mcp \
  -H 'content-type: application/json' \
  -H 'authorization: Bearer <MCP_AGENT_TOKEN>' \
  -d '{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"get_restock_context","arguments":{}}}'
```

Tools:

- `get_household_context`
- `list_stores`
- `create_store`
- `get_shopping_list`
- `search_items`
- `add_item`
- `update_list_entry`
- `mark_item_outcome`
- `mark_running_low`
- `get_purchase_history`
- `get_restock_context`
- `create_suggestion`
- `list_suggestions`
- `repeat_day`
- `get_cleanup_queue`
- `propose_cleanup`

Permission model: **manage except delete**. There are intentionally no delete, invite, revoke, ownership, or household-admin tools. `create_suggestion` creates a pending suggestion only; a human must accept it in the app. Agent actions are written to `audit_events` with the agent name.

If Supabase server credentials are not configured, `initialize` and `tools/list` still work, but data tool calls return a clear setup-required JSON-RPC error instead of fake success.

## Architecture

```text
app/
  page.tsx                 PWA entry
  auth/callback/page.tsx   Supabase magic-link callback
  api/mcp/route.ts         MCP JSON-RPC endpoint
components/
  ShoppingApp.tsx          Household shopping loop UI
  AuthPanel.tsx            Magic-link sign-in UI
  PwaRegister.tsx          Service-worker registration
lib/
  domain/                  Parser, normalization, repeat-day, local state
  i18n/                    Slovenian messages, English-ready structure
  mcp/                     Tool definitions and Supabase-backed tool calls
  supabase/                Browser client boundary
supabase/migrations/       Postgres schema + RLS
tests/                     Parser, normalization, repeat-day, MCP surface tests
public/                    Manifest, icon, service worker
```

## Known next steps

- Connect a real Supabase project and switch the client from local trial state to Supabase-backed shared state with realtime/offline sync.
- Add household invitation acceptance UI on top of `household_invitations`.
- Add true Web Push with VAPID keys and a server sender for urgent items across devices.
- Add receipt-price enrichment tools after the household loop is proven.
- Add data export/deletion flows before public signup.
