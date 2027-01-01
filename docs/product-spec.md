# Ultimate Shopping List App — Product Spec v1

Date: 01.01.2027
Status: Grill complete; ready to build v1

## 1. Product thesis

A household shopping-list app whose differentiator is first-class MCP access for agents.

Existing shopping-list apps may handle lists, but they do not let an agent reliably read household purchase history, understand what is probably running low, and place explainable restock suggestions into an approval inbox.

The product is household-first and public-later. Version 1 is for Tine and his wife as equal users. The architecture must not prevent other households from joining later, but public signup, billing, support, and growth features are not part of v1.

## 2. Locked decisions

1. **Audience:** Household first, public later.
2. **Users:** Tine and his wife are equal users. Either can add items and shop.
3. **Core problem:** Existing apps lack MCP.
4. **Agent's main job:** Generate restock suggestions from purchase history.
5. **Suggestion autonomy:** Suggestions go to an approval inbox first. They are not silently added to the active list.
6. **Store model:** Each item has a preferred store plus acceptable fallback stores.
7. **Item entry:** Free text first, normalize later.
8. **Normalization:** Silent matching when confident; ambiguous matches go to a cleanup inbox.
9. **Shopping outcomes:** Bought, unavailable, and skipped are separate outcomes.
10. **Restore:** “Restore list” means quickly re-creating an editable list from a previous shopping day.
11. **Repeat-trip selection:** Recurring items are preselected; one-off items are visible but unchecked.
12. **Purchase history:** Record date, store, quantity, and buyer for every purchase.
13. **Receipt prices:** Later, an agent may enrich history from a receipt photo. Confident matches may be written automatically; uncertain matches go to review.
14. **MCP clients:** Any standards-compliant MCP client may connect.
15. **Agent permission:** Manage except delete. Agents may read, add, edit, suggest, mark outcomes, repeat a day, and enrich history, but may not permanently delete data or administer the household.
16. **Platform:** Installable PWA first.
17. **Sign-in:** Email magic link, with household invitation.
18. **Notifications:** Urgent items only.
19. **Ordering:** Categories, with ordering learned separately for each store.
20. **Language:** Slovenian first, English-ready localization.
21. **Initial stores:** Start empty. The household adds its own stores.
22. **Store names:** Free text.
23. **Store duplicates:** Autocomplete plus silent matching for obvious variants.
24. **Quantity and unit:** Parse from free text while preserving the original text.
25. **Suggestion signals:** Purchase history plus a running-low signal.
26. **Suggestion generator:** The external agent generates suggestions through MCP.
27. **Suggestion timing:** Daily agent check plus on-demand generation.
28. **Cold start:** Seed recurring staples; receipts are optional.
29. **First release:** Core list plus MCP suggestions.
30. **Hosting:** Vercel plus Supabase, with an offline queue in the PWA.
31. **Trip grouping:** Purchases are grouped by calendar day.
32. **Repeat day:** Re-create the whole day across all stores.

## 3. Core loop

1. Either person quickly adds a free-text item, optionally with quantity, unit, store, note, or urgency.
2. The app parses quantity and unit, silently matches the item and store when confident, and places the item on the relevant store view.
3. The shopper opens a store view and marks each item bought, unavailable, or skipped.
4. Bought items create purchase-history events. Unavailable and skipped items remain active for a later store or day.
5. Either person can mark a known item as running low or out now.
6. Once a day, and whenever asked, a connected agent reads current lists, purchase history, running-low signals, and prior suggestion decisions through MCP.
7. The agent creates restock suggestions with a reason, suggested quantity, preferred store, and confidence.
8. Either person accepts, edits, snoozes, or rejects each suggestion.
9. Accepted suggestions become active list items.
10. A previous shopping day can be repeated as an editable draft, with recurring items preselected across all stores used that day.

## 4. Version 1 scope

### Included

- Email magic-link sign-in.
- One household with invited members.
- Equal member permissions for normal list work.
- Installable, offline-capable PWA.
- Slovenian interface with localization structure ready for English.
- Empty initial store list.
- Free-text store creation with autocomplete and silent matching.
- Free-text item entry.
- Quantity and unit parsing with original text preserved.
- Preferred store plus fallback stores per item.
- Store-specific shopping views.
- Category grouping and per-store learned ordering.
- Bought, unavailable, and skipped outcomes.
- Purchase history per item: date, store, quantity, and buyer.
- Calendar-day purchase grouping.
- Repeat previous day across all stores as an editable draft.
- Recurring items preselected during repeat; one-offs unchecked.
- Running-low and out-now signals.
- Seeded recurring staples for cold start.
- Suggestion approval inbox.
- Remote MCP server for standards-compliant clients.
- Agent permission: manage except delete.
- Audit trail and undo for agent and human changes.
- Urgent-item notifications.
- Offline queue and synchronization after reconnecting.

### Deliberately excluded from v1

- Public self-service signup.
- Billing or subscriptions.
- Native Android or iOS apps.
- Full pantry inventory.
- Recipes and meal planning.
- Loyalty cards and coupons.
- Automatic ordering from stores.
- Manual price entry as a required shopping step.
- Receipt-scanning user interface.
- Price-comparison features.
- Barcode scanning.
- Store-layout maps.
- Extended-family roles beyond normal household membership.

Receipt-price enrichment is a later layer. The data model should allow price, discount, source, and confidence to be attached to a purchase event without redesigning history.

## 5. User experience

### Home

The home screen should answer three questions immediately:

- What do we need?
- Where should we buy it?
- Are there suggestions waiting for approval?

Primary actions:

- Quick add.
- Open a store list.
- Review suggestions.
- Repeat a previous day.
- Mark an item running low.

### Quick add

Quick add is a single free-text field. Examples:

- `mleko`
- `2x mleko 1 l`
- `500 g skute`
- `3 paketi plenic`
- `plenice za Tosamo`
- `nujno: robčki`

The app may infer quantity, unit, and store, but inference must never block saving. Parsed values are shown as editable chips. The original text remains available.

If no store is known, the item goes to an unassigned inbox rather than forcing a choice during capture.

### Store view

A store view contains:

- Items whose preferred store is this store.
- Items for which this store is an acceptable fallback, visually distinguished if useful.
- Urgent items first or clearly marked.
- Items grouped by category.
- Category and item order learned from previous check-off sequence at that store.

Shopping actions:

- Tap: bought.
- Swipe or long-press: unavailable or skipped.
- Optional quantity adjustment before or after marking bought.
- Undo immediately after every outcome.

Unavailable items remain active and should be easy to buy at a fallback store. Skipped items remain active without being treated as a store stock problem.

### Item detail

Each canonical item shows:

- Display name and aliases.
- Preferred and fallback stores.
- Default quantity and unit.
- Category.
- Running-low state.
- Last bought date, store, quantity, and buyer.
- Usual purchase interval and quantity, once enough history exists.
- Full purchase history.
- Suggestion history and decisions.

### Suggestion inbox

Every suggestion must explain itself. Example:

> Plenice — last bought 9 days ago; usually bought every 8–10 days. Suggested: 2 paketa, Tosama.

Actions:

- Accept.
- Edit quantity or store, then accept.
- Snooze.
- Reject.
- Mark “already have enough” where appropriate.

Rejections and snoozes are stored so the agent can learn not to repeat the same bad suggestion immediately.

### Repeat day

The user selects a previous calendar day. The app creates an editable draft containing purchases from all stores that day:

- Recurring items preselected.
- One-off items visible but unchecked.
- Previous quantities and stores preserved.
- Duplicates merged with items already active.
- Nothing becomes active until the user confirms the draft.

### Cleanup inbox

Ambiguous item or store matches wait here. Cleanup must never block shopping.

Examples:

- Is `plenice 3` the same item as `to.to plenice`?
- Is `Mercator ŠL` the same store as `Mercator Škofja Loka`?
- Should `mleko 1l` and `mleko` share history?

The user can merge, keep separate, rename, or dismiss.

## 6. Data model

### Household

- `id`
- `name`
- `created_at`
- `timezone`
- `locale`

### User and membership

- `user_id`
- `household_id`
- `display_name`
- `role`: owner or member for v1 administration; normal list permissions are equal
- `joined_at`

### Store

- `id`
- `household_id`
- `display_name`
- `normalized_name`
- `aliases`
- `created_by`
- `created_at`
- `archived_at`

Store names are household-defined free text. The system must not require a chain, branch, address, or preset catalogue entry.

### Canonical item

- `id`
- `household_id`
- `display_name`
- `normalized_name`
- `aliases`
- `category_id`
- `default_quantity`
- `default_unit`
- `preferred_store_id`
- `fallback_store_ids`
- `is_recurring`
- `running_low_state`: none, running_low, out_now
- `running_low_since`
- `created_by`
- `created_at`
- `archived_at`

### List entry

- `id`
- `household_id`
- `item_id`, nullable until normalized
- `original_text`
- `quantity`
- `unit`
- `preferred_store_id`, nullable
- `fallback_store_ids`
- `note`
- `urgency`: normal or urgent
- `status`: active, bought, unavailable, skipped, removed
- `added_by`
- `added_via`: app, MCP agent, suggestion, repeat_day, seed
- `created_at`
- `updated_at`

Unavailable and skipped entries remain active for future shopping, with their last outcome and outcome date retained.

### Purchase event

- `id`
- `household_id`
- `item_id`
- `list_entry_id`, nullable
- `store_id`
- `quantity`
- `unit`
- `buyer_user_id`
- `purchased_at`
- `calendar_day` in the household timezone
- `source`: app, MCP agent, receipt, seed
- Later optional fields: `unit_price`, `total_price`, `discount`, `currency`, `receipt_id`, `match_confidence`

Only a bought outcome creates a purchase event.

### Suggestion

- `id`
- `household_id`
- `item_id`
- `suggested_quantity`
- `suggested_unit`
- `suggested_store_id`
- `reason`
- `confidence`
- `source_agent_id`
- `status`: pending, accepted, edited_accepted, snoozed, rejected, expired
- `snoozed_until`
- `decision_by`
- `decision_at`
- `created_at`

### Agent connection

- `id`
- `household_id`
- `name`
- `client_description`
- `permission`: manage_except_delete
- `created_by`
- `created_at`
- `last_used_at`
- `revoked_at`

### Audit event

- `id`
- `household_id`
- `actor_type`: user or agent
- `actor_id`
- `action`
- `entity_type`
- `entity_id`
- `before`
- `after`
- `created_at`
- `undo_of`, nullable

## 7. MCP server

The MCP server is a remote, standards-compliant endpoint. It must be useful to any compliant client, not only Muse.

### Required tools

- `get_household_context`
  - Household, members, timezone, locale, stores, and current summary.
- `list_stores`
- `create_store`
  - Free-text name; returns an existing silently matched store when appropriate.
- `get_shopping_list`
  - Filter by store, status, urgency, or unassigned.
- `search_items`
  - Search canonical items and aliases.
- `add_item`
  - Free text plus optional quantity, unit, store, fallback stores, note, and urgency.
- `update_list_entry`
  - Quantity, unit, store, note, or urgency.
- `mark_item_outcome`
  - Bought, unavailable, or skipped; bought creates purchase history.
- `mark_running_low`
  - Running low, out now, or clear the signal.
- `get_purchase_history`
  - By item, store, buyer, or date range.
- `get_restock_context`
  - Current active items, seeded staples, running-low items, recent purchases, usual intervals and quantities, pending suggestions, and recent suggestion decisions.
- `create_suggestion`
  - Item, quantity, unit, store, reason, and confidence. Creates a pending suggestion only.
- `list_suggestions`
- `repeat_day`
  - Creates an editable repeat draft for a calendar day; does not silently activate it.
- `get_cleanup_queue`
- `propose_cleanup`
  - Agent may propose merges or aliases; permanent destructive cleanup remains human-approved.

### Later MCP tools

- `attach_receipt_prices`
  - Agent submits receipt lines matched to purchase events.
  - Confident matches are written automatically.
  - Uncertain matches enter review.
  - Each price retains source and confidence.
- `propose_purchase_history`
  - For receipt items that were bought but never appeared on a list.

### Permission rules

Agents with manage-except-delete permission may:

- Read household lists, stores, items, history, and suggestions.
- Add and edit list entries.
- Mark bought, unavailable, or skipped.
- Mark running-low state.
- Create suggestions.
- Create repeat-day drafts.
- Enrich purchase history where that tool is enabled.

Agents may not:

- Permanently delete items, stores, history, suggestions, or household data.
- Invite or remove household members.
- Change household ownership or agent permissions.
- Revoke other agents.
- Bypass the suggestion approval inbox by presenting a suggestion as an approved item.

Every agent action is attributed to the named agent connection and appears in the audit trail.

## 8. Suggestion behaviour

The external agent generates suggestions. The app supplies structured context and stores the result; it does not need its own autonomous suggestion engine in v1.

The agent should consider:

- Days since last purchase.
- Usual interval between purchases.
- Last and usual quantity.
- Running-low or out-now signals.
- Items already active on a list.
- Pending, snoozed, and recently rejected suggestions.
- Preferred and fallback stores.
- Seeded recurring staples before enough history exists.
- Context supplied by the user in conversation, such as guests, travel, illness, or a sale.

Every suggestion requires:

- A human-readable reason.
- Suggested quantity and unit.
- Suggested store.
- Confidence.
- No duplicate of an already active item or pending suggestion.

Daily generation is the responsibility of the connected agent or its scheduler. The app must make the daily run idempotent so repeated agent runs do not create duplicate suggestions.

## 9. Offline and synchronization

The PWA must remain useful in a store with poor connectivity.

Requirements:

- Cache the current household lists, stores, items, and pending suggestions.
- Queue additions, edits, outcomes, and running-low changes while offline.
- Show pending synchronization state without blocking shopping.
- Synchronize automatically after reconnecting.
- Preserve actor, timestamp, and original operation for audit.
- Merge duplicate active entries for the same canonical item where safe.
- Never lose a bought outcome because another device edited quantity or store at the same time.

Exact conflict-resolution rules are an implementation detail to test, but data loss is not acceptable.

## 10. Security and privacy

- Supabase row-level security must isolate households.
- Magic-link sessions should be long-lived enough for daily family use.
- Household invitations must be revocable and time-limited.
- Each MCP agent connection has separate credentials and can be revoked independently.
- Agent credentials are scoped to one household.
- Audit events identify whether a human or a named agent made each change.
- Purchase history is household data and must not be exposed to another household or an unconnected agent.
- Data export and full deletion flows are required before public launch, even if they are minimal in the household version.

## 11. Technical shape

- **Frontend:** Installable PWA.
- **Hosting/API/MCP:** Vercel.
- **Database/auth/realtime/storage:** Supabase.
- **Database:** Postgres.
- **Localization:** Slovenian first; all interface strings externalized for English.
- **Dates:** Household timezone; Slovenian date presentation `dd.mm.yyyy` where dates are shown.
- **Offline:** Local cache plus operation queue.
- **Public-later readiness:** Multi-household data model from the start, without public signup in v1.

## 12. Acceptance criteria for v1

Version 1 is successful when:

1. Both users can sign in by magic link and join the same household.
2. Either user can add an item in a few seconds without choosing a category or completing a form.
3. Free-text quantity and unit are parsed correctly for common Slovenian examples.
4. Stores can be created by typing a name, without duplicates for obvious variants.
5. An item appears in its preferred store view and in acceptable fallback store views.
6. Bought, unavailable, and skipped outcomes behave differently and correctly.
7. Every bought item appears in that item's purchase history with date, store, quantity, and buyer.
8. A previous calendar day can be repeated across all stores as an editable draft.
9. Recurring items are preselected in the repeat draft; one-offs are not.
10. Either user can mark an item running low or out now.
11. A standards-compliant MCP client can read restock context and create a pending suggestion.
12. Suggestions cannot become active list items without human approval.
13. An agent cannot permanently delete data or administer the household.
14. The PWA works offline in a store and synchronizes afterwards without losing outcomes.
15. Urgent items notify; normal additions do not.
16. The interface is Slovenian and usable one-handed on a phone.

## 13. Open questions

These do not block starting v1:

- Product name and domain.
- Exact MCP authentication flow for public clients: OAuth, personal access tokens, or both.
- Suggestion snooze durations and rejection learning rules.
- Category seed list and how categories are inferred.
- Precise offline conflict-resolution rules.
- Data export format.
- When receipt-price enrichment enters the product.
- Whether barcode or photo capture is ever needed.
- Public signup, pricing, and support model.
- Whether native apps are justified after PWA use.

## 14. Recommended build order

1. Household, magic-link auth, invitations, and row-level security.
2. Stores, canonical items, list entries, and quick add.
3. Store views and bought/unavailable/skipped outcomes.
4. Purchase history and calendar-day grouping.
5. Repeat-day draft.
6. Running-low signals and seeded staples.
7. Suggestion inbox.
8. MCP server with manage-except-delete permissions and audit.
9. Offline queue and synchronization hardening.
10. Urgent notifications, cleanup inbox, and learned store ordering.
11. Household trial with real shopping before adding receipt prices or public features.
