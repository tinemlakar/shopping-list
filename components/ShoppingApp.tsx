"use client";

import { useEffect, useMemo, useState } from "react";
import { AuthPanel } from "./AuthPanel";
import { CATEGORY_ORDER, findAmbiguousMatch, findObviousMatch, normalizeName } from "@/lib/domain/normalize";
import { parseItemText } from "@/lib/domain/parser";
import { buildRepeatDraft, calendarDayInTimezone, usualIntervalDays, type RepeatDraftLine } from "@/lib/domain/repeat";
import { STAPLE_NAMES, emptyState, makeItem, makeStore, nowIso, sampleState, uid } from "@/lib/domain/state";
import type { CanonicalItem, HouseholdState, ListEntry, Outcome, RunningLowState, Store, Suggestion } from "@/lib/domain/types";
import { messages } from "@/lib/i18n/messages";

const STORAGE_KEY = "supershop-v1-state";
type Tab = "list" | "suggestions" | "history" | "more";

function cloneState(state: HouseholdState): HouseholdState {
  return JSON.parse(JSON.stringify(state)) as HouseholdState;
}
function formatDay(day: string): string {
  const [year, month, date] = day.split("-");
  return `${date}.${month}.${year}`;
}
function formatDateTime(iso: string): string {
  return new Intl.DateTimeFormat("sl-SI", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }).format(new Date(iso));
}
function storeName(state: HouseholdState, storeId: string | null): string {
  return state.stores.find((store) => store.id === storeId)?.displayName ?? "Brez trgovine";
}
function memberName(state: HouseholdState, memberId: string): string {
  return state.members.find((member) => member.id === memberId)?.displayName ?? "Neznano";
}

function ensureStore(state: HouseholdState, rawName: string): Store | null {
  const name = rawName.trim();
  if (!name) return null;
  const existing = findObviousMatch(name, state.stores);
  if (existing) {
    if (!existing.aliases.includes(name) && normalizeName(existing.displayName) !== normalizeName(name)) existing.aliases.push(name);
    return existing;
  }
  const store = makeStore(name);
  const ambiguous = findAmbiguousMatch(name, state.stores, store.id);
  state.stores.push(store);
  if (ambiguous) {
    state.cleanup.unshift({
      id: uid("cleanup"), kind: "store", sourceId: store.id, targetId: ambiguous.candidate.id,
      sourceName: store.displayName, targetName: ambiguous.candidate.displayName,
      reason: `Podobni imeni trgovin (${Math.round(ambiguous.score * 100)} % podobnost).`,
      status: "pending", createdAt: nowIso(),
    });
  }
  return store;
}

function ensureItem(state: HouseholdState, displayName: string, preferredStoreId: string | null, recurring = false): CanonicalItem {
  const existing = findObviousMatch(displayName, state.items);
  if (existing) {
    if (!existing.aliases.includes(displayName) && normalizeName(existing.displayName) !== normalizeName(displayName)) existing.aliases.push(displayName);
    if (!existing.preferredStoreId && preferredStoreId) existing.preferredStoreId = preferredStoreId;
    if (recurring) existing.isRecurring = true;
    return existing;
  }
  const item = makeItem(displayName, preferredStoreId, recurring);
  const ambiguous = findAmbiguousMatch(displayName, state.items, item.id);
  state.items.push(item);
  if (ambiguous) {
    state.cleanup.unshift({
      id: uid("cleanup"), kind: "item", sourceId: item.id, targetId: ambiguous.candidate.id,
      sourceName: item.displayName, targetName: ambiguous.candidate.displayName,
      reason: `Morda gre za isti izdelek (${Math.round(ambiguous.score * 100)} % podobnost). Zgodovina se ne združi brez potrditve.`,
      status: "pending", createdAt: nowIso(),
    });
  }
  return item;
}

function addOperation(state: HouseholdState, type: string, payload: Record<string, unknown>) {
  state.operations.unshift({ id: uid("op"), type, payload, actorId: state.currentMemberId, createdAt: nowIso(), synced: false });
  state.operations = state.operations.slice(0, 500);
}
function addAudit(state: HouseholdState, action: string, entityType: string, entityId: string, actorName?: string) {
  state.audit.unshift({
    id: uid("audit"), actorType: "user", actorId: state.currentMemberId,
    actorName: actorName ?? memberName(state, state.currentMemberId),
    action, entityType, entityId, createdAt: nowIso(),
  });
  state.audit = state.audit.slice(0, 500);
}

export function ShoppingApp() {
  const t = messages.sl;
  const [state, setState] = useState<HouseholdState>(() => emptyState());
  const [loaded, setLoaded] = useState(false);
  const [tab, setTab] = useState<Tab>("list");
  const [quickText, setQuickText] = useState("");
  const [quickStore, setQuickStore] = useState("");
  const [selectedStoreId, setSelectedStoreId] = useState<string>("all");
  const [expandedEntryId, setExpandedEntryId] = useState<string | null>(null);
  const [toast, setToast] = useState<{ message: string; previous: HouseholdState } | null>(null);
  const [repeatDay, setRepeatDay] = useState<string | null>(null);
  const [repeatLines, setRepeatLines] = useState<RepeatDraftLine[]>([]);
  const [selectedStaples, setSelectedStaples] = useState<string[]>(STAPLE_NAMES.slice(0, 10));
  const [online, setOnline] = useState(true);
  const [notificationState, setNotificationState] = useState<string>("unknown");

  useEffect(() => {
    queueMicrotask(() => {
      try {
        const saved = window.localStorage.getItem(STORAGE_KEY);
        if (saved) setState(JSON.parse(saved) as HouseholdState);
      } catch { /* keep empty state */ }
      setLoaded(true);
      setOnline(navigator.onLine);
      setNotificationState("Notification" in window ? Notification.permission : "unsupported");
    });
    const onOnline = () => setOnline(true);
    const onOffline = () => setOnline(false);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => { window.removeEventListener("online", onOnline); window.removeEventListener("offline", onOffline); };
  }, []);

  useEffect(() => {
    if (loaded) window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  }, [loaded, state]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 8000);
    return () => window.clearTimeout(timer);
  }, [toast]);

  function update(mutator: (draft: HouseholdState) => void, operationType?: string, payload: Record<string, unknown> = {}) {
    setState((current) => {
      const draft = cloneState(current);
      mutator(draft);
      if (operationType) addOperation(draft, operationType, payload);
      return draft;
    });
  }

  const activeEntries = useMemo(() => state.entries.filter((entry) => entry.status === "active"), [state.entries]);
  const pendingSuggestions = useMemo(() => state.suggestions.filter((suggestion) =>
    suggestion.status === "pending" || (suggestion.status === "snoozed" && (!suggestion.snoozedUntil || suggestion.snoozedUntil <= nowIso())),
  ), [state.suggestions]);
  const pendingCleanup = useMemo(() => state.cleanup.filter((proposal) => proposal.status === "pending"), [state.cleanup]);
  const visibleEntries = useMemo(() => {
    const filtered = activeEntries.filter((entry) => {
      if (selectedStoreId === "all") return true;
      if (selectedStoreId === "none") return !entry.preferredStoreId;
      return entry.preferredStoreId === selectedStoreId || entry.fallbackStoreIds.includes(selectedStoreId);
    });
    const learned = learnedCategoryOrder(state, selectedStoreId === "all" || selectedStoreId === "none" ? null : selectedStoreId);
    return [...filtered].sort((a, b) => {
      if (a.urgent !== b.urgent) return a.urgent ? -1 : 1;
      const itemA = state.items.find((item) => item.id === a.itemId);
      const itemB = state.items.find((item) => item.id === b.itemId);
      const categoryDiff = learned.indexOf(itemA?.category ?? "Ostalo") - learned.indexOf(itemB?.category ?? "Ostalo");
      if (categoryDiff) return categoryDiff;
      return a.displayName.localeCompare(b.displayName, "sl");
    });
  }, [activeEntries, selectedStoreId, state]);

  const groupedEntries = useMemo(() => {
    const groups = new Map<string, ListEntry[]>();
    for (const entry of visibleEntries) {
      const category = state.items.find((item) => item.id === entry.itemId)?.category ?? "Ostalo";
      groups.set(category, [...(groups.get(category) ?? []), entry]);
    }
    return [...groups.entries()];
  }, [state.items, visibleEntries]);

  const historyDays = useMemo(() => {
    const groups = new Map<string, typeof state.purchases>();
    for (const purchase of [...state.purchases].sort((a, b) => b.purchasedAt.localeCompare(a.purchasedAt))) {
      groups.set(purchase.calendarDay, [...(groups.get(purchase.calendarDay) ?? []), purchase]);
    }
    return [...groups.entries()];
  }, [state]);

  function notifyUrgent(title: string) {
    if ("Notification" in window && Notification.permission === "granted") {
      new Notification("Nujen nakup", { body: title, icon: "/icon.svg", tag: `urgent-${title}` });
    }
  }

  function addQuickItem(event: React.FormEvent) {
    event.preventDefault();
    const text = quickText.trim();
    if (!text) return;
    const parsed = parseItemText(text);
    update((draft) => {
      const chosenStore = ensureStore(draft, quickStore) ?? (parsed.storeHint ? ensureStore(draft, parsed.storeHint) : null);
      const item = ensureItem(draft, parsed.displayName, chosenStore?.id ?? null);
      const existing = draft.entries.find((entry) => entry.status === "active" && entry.itemId === item.id && entry.preferredStoreId === (chosenStore?.id ?? item.preferredStoreId));
      if (existing) {
        existing.quantity += parsed.quantity;
        existing.urgent = existing.urgent || parsed.urgent;
        existing.updatedAt = nowIso();
        addAudit(draft, "quantity_increased", "list_entry", existing.id);
      } else {
        const entry: ListEntry = {
          id: uid("entry"), itemId: item.id, originalText: parsed.originalText, displayName: item.displayName,
          quantity: parsed.quantity, unit: parsed.unit,
          preferredStoreId: chosenStore?.id ?? item.preferredStoreId,
          fallbackStoreIds: item.fallbackStoreIds, note: "", urgent: parsed.urgent,
          status: "active", lastOutcome: null, lastOutcomeAt: null,
          addedBy: draft.currentMemberId, addedVia: "app", createdAt: nowIso(), updatedAt: nowIso(),
        };
        draft.entries.unshift(entry);
        addAudit(draft, "item_added", "list_entry", entry.id);
      }
      item.runningLowState = "none";
      item.runningLowSince = null;
    }, "add_item", { text, store: quickStore });
    if (parsed.urgent) notifyUrgent(parsed.displayName);
    setQuickText("");
  }

  function markOutcome(entry: ListEntry, outcome: Outcome) {
    const previous = cloneState(state);
    update((draft) => {
      const target = draft.entries.find((candidate) => candidate.id === entry.id);
      if (!target) return;
      target.lastOutcome = outcome;
      target.lastOutcomeAt = nowIso();
      target.updatedAt = nowIso();
      if (outcome === "bought") {
        target.status = "bought";
        const storeId = selectedStoreId !== "all" && selectedStoreId !== "none" && (target.preferredStoreId === selectedStoreId || target.fallbackStoreIds.includes(selectedStoreId))
          ? selectedStoreId : target.preferredStoreId;
        const purchasedAt = new Date();
        draft.purchases.unshift({
          id: uid("purchase"), itemId: target.itemId, listEntryId: target.id, displayName: target.displayName,
          storeId, storeName: storeName(draft, storeId), quantity: target.quantity, unit: target.unit,
          buyerId: draft.currentMemberId, buyerName: memberName(draft, draft.currentMemberId),
          purchasedAt: purchasedAt.toISOString(), calendarDay: calendarDayInTimezone(purchasedAt, draft.timezone), source: "app",
        });
        const item = draft.items.find((candidate) => candidate.id === target.itemId);
        if (item) { item.runningLowState = "none"; item.runningLowSince = null; }
      }
      addAudit(draft, `outcome_${outcome}`, "list_entry", target.id);
    }, "mark_outcome", { entryId: entry.id, outcome });
    setToast({ message: outcome === "bought" ? `${entry.displayName}: kupljeno in zapisano v zgodovino.` : outcome === "unavailable" ? `${entry.displayName}: ni bilo; ostane na seznamu.` : `${entry.displayName}: preskočeno; ostane na seznamu.`, previous });
  }

  function decideSuggestion(suggestion: Suggestion, decision: "accept" | "snooze" | "reject", edited?: { quantity: number; unit: string; storeId: string | null }) {
    const previous = cloneState(state);
    update((draft) => {
      const target = draft.suggestions.find((candidate) => candidate.id === suggestion.id);
      if (!target) return;
      target.decisionBy = draft.currentMemberId;
      target.decisionAt = nowIso();
      if (decision === "accept") {
        target.status = edited ? "edited_accepted" : "accepted";
        const quantity = edited?.quantity ?? target.quantity;
        const unit = edited?.unit ?? target.unit;
        const storeId = edited?.storeId ?? target.storeId;
        const existing = draft.entries.find((entry) => entry.status === "active" && entry.itemId === target.itemId);
        if (existing) { existing.quantity += quantity; existing.updatedAt = nowIso(); }
        else {
          draft.entries.unshift({
            id: uid("entry"), itemId: target.itemId, originalText: target.displayName, displayName: target.displayName,
            quantity, unit, preferredStoreId: storeId,
            fallbackStoreIds: draft.items.find((item) => item.id === target.itemId)?.fallbackStoreIds ?? [],
            note: `Predlog: ${target.reason}`, urgent: false, status: "active",
            lastOutcome: null, lastOutcomeAt: null, addedBy: draft.currentMemberId, addedVia: "suggestion",
            createdAt: nowIso(), updatedAt: nowIso(),
          });
        }
      } else if (decision === "snooze") {
        target.status = "snoozed";
        target.snoozedUntil = new Date(Date.now() + 3 * 86_400_000).toISOString();
      } else {
        target.status = "rejected";
      }
      addAudit(draft, `suggestion_${decision}`, "suggestion", target.id);
    }, "suggestion_decision", { suggestionId: suggestion.id, decision });
    setToast({ message: decision === "accept" ? "Predlog je dodan na seznam." : decision === "snooze" ? "Predlog je odložen za 3 dni." : "Predlog je zavrnjen.", previous });
  }

  function openRepeat(day: string) {
    setRepeatDay(day);
    setRepeatLines(buildRepeatDraft(day, state.purchases, state.items));
  }
  function confirmRepeat() {
    if (!repeatDay) return;
    const previous = cloneState(state);
    update((draft) => {
      for (const line of repeatLines.filter((candidate) => candidate.selected)) {
        const existing = draft.entries.find((entry) => entry.status === "active" && entry.itemId === line.itemId && entry.preferredStoreId === line.storeId);
        if (existing) existing.quantity = Math.max(existing.quantity, line.quantity);
        else {
          draft.entries.unshift({
            id: uid("entry"), itemId: line.itemId, originalText: line.displayName, displayName: line.displayName,
            quantity: line.quantity, unit: line.unit, preferredStoreId: line.storeId,
            fallbackStoreIds: draft.items.find((item) => item.id === line.itemId)?.fallbackStoreIds ?? [],
            note: `Ponovljen dan ${formatDay(repeatDay)}`, urgent: false, status: "active",
            lastOutcome: null, lastOutcomeAt: null, addedBy: draft.currentMemberId, addedVia: "repeat_day",
            createdAt: nowIso(), updatedAt: nowIso(),
          });
        }
      }
      addAudit(draft, "repeat_day_confirmed", "purchase_day", repeatDay);
    }, "repeat_day", { day: repeatDay });
    setRepeatDay(null);
    setTab("list");
    setToast({ message: "Izbrani izdelki so dodani na seznam.", previous });
  }

  function setRunningLow(itemId: string, runningLowState: RunningLowState) {
    update((draft) => {
      const item = draft.items.find((candidate) => candidate.id === itemId);
      if (!item) return;
      item.runningLowState = runningLowState;
      item.runningLowSince = runningLowState === "none" ? null : nowIso();
      addAudit(draft, `running_low_${runningLowState}`, "item", item.id);
    }, "mark_running_low", { itemId, runningLowState });
  }

  function seedStaples() {
    update((draft) => {
      for (const name of selectedStaples) ensureItem(draft, name, null, true);
      draft.seededStaples = true;
      addAudit(draft, "staples_seeded", "household", "household");
    }, "seed_staples", { count: selectedStaples.length });
  }

  function resolveCleanup(proposalId: string, action: "merge" | "keep" | "dismiss") {
    const previous = cloneState(state);
    update((draft) => {
      const proposal = draft.cleanup.find((candidate) => candidate.id === proposalId);
      if (!proposal) return;
      proposal.status = action === "merge" ? "merged" : action === "keep" ? "kept_separate" : "dismissed";
      if (action === "merge" && proposal.kind === "item") {
        const source = draft.items.find((item) => item.id === proposal.sourceId);
        const target = draft.items.find((item) => item.id === proposal.targetId);
        if (source && target) {
          target.aliases = [...new Set([...target.aliases, source.displayName, ...source.aliases])];
          target.isRecurring = target.isRecurring || source.isRecurring;
          draft.entries.forEach((entry) => { if (entry.itemId === source.id) { entry.itemId = target.id; entry.displayName = target.displayName; } });
          draft.purchases.forEach((purchase) => { if (purchase.itemId === source.id) { purchase.itemId = target.id; purchase.displayName = target.displayName; } });
          draft.suggestions.forEach((suggestion) => { if (suggestion.itemId === source.id) { suggestion.itemId = target.id; suggestion.displayName = target.displayName; } });
          draft.items = draft.items.filter((item) => item.id !== source.id);
        }
      }
      if (action === "merge" && proposal.kind === "store") {
        const source = draft.stores.find((store) => store.id === proposal.sourceId);
        const target = draft.stores.find((store) => store.id === proposal.targetId);
        if (source && target) {
          target.aliases = [...new Set([...target.aliases, source.displayName, ...source.aliases])];
          draft.items.forEach((item) => {
            if (item.preferredStoreId === source.id) item.preferredStoreId = target.id;
            item.fallbackStoreIds = [...new Set(item.fallbackStoreIds.map((id) => id === source.id ? target.id : id))].filter((id) => id !== item.preferredStoreId);
          });
          draft.entries.forEach((entry) => {
            if (entry.preferredStoreId === source.id) entry.preferredStoreId = target.id;
            entry.fallbackStoreIds = [...new Set(entry.fallbackStoreIds.map((id) => id === source.id ? target.id : id))].filter((id) => id !== entry.preferredStoreId);
          });
          draft.purchases.forEach((purchase) => { if (purchase.storeId === source.id) { purchase.storeId = target.id; purchase.storeName = target.displayName; } });
          draft.suggestions.forEach((suggestion) => { if (suggestion.storeId === source.id) suggestion.storeId = target.id; });
          draft.stores = draft.stores.filter((store) => store.id !== source.id);
        }
      }
      addAudit(draft, `cleanup_${action}`, "cleanup", proposal.id);
    }, "cleanup_decision", { proposalId, action });
    setToast({ message: "Čiščenje je shranjeno.", previous });
  }

  async function requestNotifications() {
    if (!("Notification" in window)) { setNotificationState("unsupported"); return; }
    const permission = await Notification.requestPermission();
    setNotificationState(permission);
    if (permission === "granted") new Notification("Supershop", { body: "Obvestila za nujne izdelke so vklopljena.", icon: "/icon.svg" });
  }

  if (!loaded) return <main className="shell"><section className="card empty">Nalagam seznam …</section></main>;

  return (
    <main className="shell">
      <header className="hero">
        <div>
          <div className="eyebrow">Družinski nakupi · MCP pripravljen</div>
          <h1>{t.appName}</h1>
          <p className="muted">{t.tagline} Dodaj v nekaj sekundah, nakupuj po trgovinah, agent pa predloge pusti v nabiralniku za potrditev.</p>
          <div className="row">
            <span className="pill accent">{activeEntries.length} aktivnih</span>
            <span className="pill">{pendingSuggestions.length} predlogov</span>
            <span className={`pill ${online ? "" : "warn"}`}>{online ? "Povezano" : "Brez povezave — deluje lokalno"}</span>
            <span className="pill">{state.operations.filter((op) => !op.synced).length} lokalnih operacij v vrsti</span>
          </div>
        </div>
        <section className="card stack" aria-label="Kdo nakupuje">
          <strong>Kdo dodaja / nakupuje?</strong>
          <div className="row">
            {state.members.map((member) => (
              <button key={member.id} className={`btn ${state.currentMemberId === member.id ? "primary" : ""}`} onClick={() => update((draft) => { draft.currentMemberId = member.id; })}>
                {member.displayName}
              </button>
            ))}
          </div>
          <span className="small muted">Oba člana imata enake pravice. Ime se zapiše ob nakup.</span>
        </section>
      </header>

      <section className="notice" style={{ marginBottom: 16 }}>
        <strong>{t.localTrial}.</strong> <span>{t.localTrialText}</span>
      </section>

      {tab === "list" && (
        <section className="stack">
          <form className="card quick-add" onSubmit={addQuickItem}>
            <label className="label">Hitro dodaj
              <input className="input" value={quickText} onChange={(event) => setQuickText(event.target.value)} placeholder={t.quickAddPlaceholder} autoComplete="off" enterKeyHint="done" />
            </label>
            <label className="label">Trgovina (neobvezno)
              <input className="input" value={quickStore} onChange={(event) => setQuickStore(event.target.value)} placeholder="Mercator, Tosama …" list="store-options" autoComplete="off" />
              <datalist id="store-options">{state.stores.map((store) => <option key={store.id} value={store.displayName} />)}</datalist>
            </label>
            <button className="btn primary" type="submit">{t.add}</button>
          </form>

          {state.stores.length === 0 && activeEntries.length === 0 && (
            <section className="card stack">
              <h2>Začni brez vnaprejšnjih trgovin</h2>
              <p className="muted">Vpiši prvi izdelek in trgovino zgoraj, izberi osnovne izdelke v zavihku Več ali naloži primer, da takoj preizkusiš celoten krog.</p>
              <div className="row">
                <button className="btn primary" onClick={() => setState(sampleState())}>Naloži primer za preizkus</button>
                <button className="btn" onClick={() => setTab("more")}>Izberi osnovne izdelke</button>
              </div>
            </section>
          )}

          <nav className="store-strip" aria-label="Trgovine">
            <button className={`chip ${selectedStoreId === "all" ? "active" : ""}`} onClick={() => setSelectedStoreId("all")}>Vse trgovine</button>
            {state.stores.map((store) => {
              const count = activeEntries.filter((entry) => entry.preferredStoreId === store.id || entry.fallbackStoreIds.includes(store.id)).length;
              return <button key={store.id} className={`chip ${selectedStoreId === store.id ? "active" : ""}`} onClick={() => setSelectedStoreId(store.id)}>{store.displayName} · {count}</button>;
            })}
            <button className={`chip ${selectedStoreId === "none" ? "active" : ""}`} onClick={() => setSelectedStoreId("none")}>Brez trgovine · {activeEntries.filter((entry) => !entry.preferredStoreId).length}</button>
          </nav>

          {groupedEntries.length === 0 ? (
            <section className="card empty"><h2>Seznam je prazen</h2><p>Dodaj izdelek zgoraj ali potrdi predlog agenta.</p></section>
          ) : groupedEntries.map(([category, entries]) => (
            <section key={category}>
              <h2 className="category-title">{category}</h2>
              <div className="stack">
                {entries.map((entry) => (
                  <EntryCard
                    key={entry.id} entry={entry} state={state} expanded={expandedEntryId === entry.id}
                    onToggle={() => setExpandedEntryId(expandedEntryId === entry.id ? null : entry.id)}
                    onOutcome={(outcome) => markOutcome(entry, outcome)}
                    onUpdate={(mutator) => update(mutator, "update_entry", { entryId: entry.id })}
                    onRunningLow={(value) => setRunningLow(entry.itemId, value)}
                  />
                ))}
              </div>
            </section>
          ))}
        </section>
      )}

      {tab === "suggestions" && (
        <section className="stack">
          <section className="card">
            <h2>Nabiralnik predlogov</h2>
            <p className="muted">Agent lahko predlaga, nikoli pa sam ne doda na aktivni seznam. Vsak predlog mora imeti razlog.</p>
          </section>
          {pendingSuggestions.length === 0 ? <section className="card empty"><h2>Ni predlogov</h2><p>Ko bo MCP agent povezan s Supabase, bodo predlogi pristali tukaj.</p></section> :
            pendingSuggestions.map((suggestion) => (
              <SuggestionCard key={suggestion.id} suggestion={suggestion} state={state} onDecision={decideSuggestion} />
            ))}
        </section>
      )}

      {tab === "history" && (
        <section className="stack">
          <section className="card">
            <h2>Zgodovina po dnevih</h2>
            <p className="muted">Nakupi so združeni po koledarskem dnevu. Ponovitev dneva vključi vse trgovine; redni izdelki so vnaprej izbrani, enkratni pa ne.</p>
          </section>
          {historyDays.length === 0 ? <section className="card empty"><h2>Še ni nakupov</h2><p>Ko označiš izdelek kot kupljen, se tukaj zapišejo datum, trgovina, količina in kupec.</p></section> :
            historyDays.map(([day, purchases]) => (
              <section className="card stack" key={day}>
                <div className="row space-between">
                  <div><h2>{formatDay(day)}</h2><span className="muted small">{purchases.length} nakupov · {[...new Set(purchases.map((purchase) => purchase.storeName))].join(", ")}</span></div>
                  <button className="btn primary" onClick={() => openRepeat(day)}>Ponovi ta dan</button>
                </div>
                <div className="stack">
                  {purchases.map((purchase) => (
                    <div className="row space-between" key={purchase.id}>
                      <span><strong>{purchase.displayName}</strong> <span className="muted">· {purchase.quantity} {purchase.unit}</span></span>
                      <span className="small muted">{purchase.storeName} · {purchase.buyerName} · {formatDateTime(purchase.purchasedAt)}</span>
                    </div>
                  ))}
                </div>
              </section>
            ))}
        </section>
      )}

      {tab === "more" && (
        <MorePanel
          state={state} selectedStaples={selectedStaples} setSelectedStaples={setSelectedStaples}
          onSeed={seedStaples} onRunningLow={setRunningLow} onCleanup={resolveCleanup}
          notificationState={notificationState} onNotifications={requestNotifications}
          onUpdate={(mutator) => update(mutator)}
          onSample={() => setState(sampleState())}
          onReset={() => { if (window.confirm("Res izbrišem lokalne podatke v tej napravi?")) setState(emptyState()); }}
        />
      )}

      <nav className="tabs" aria-label="Glavna navigacija">
        <button className={`tab ${tab === "list" ? "active" : ""}`} onClick={() => setTab("list")}>Seznam</button>
        <button className={`tab ${tab === "suggestions" ? "active" : ""}`} onClick={() => setTab("suggestions")}>Predlogi{pendingSuggestions.length > 0 && <span className="badge">{pendingSuggestions.length}</span>}</button>
        <button className={`tab ${tab === "history" ? "active" : ""}`} onClick={() => setTab("history")}>Zgodovina</button>
        <button className={`tab ${tab === "more" ? "active" : ""}`} onClick={() => setTab("more")}>Več{pendingCleanup.length > 0 && <span className="badge">{pendingCleanup.length}</span>}</button>
      </nav>

      {toast && (
        <div className="toast" role="status">
          <span>{toast.message}</span>
          <button className="btn small" onClick={() => { setState(toast.previous); setToast(null); }}>Razveljavi</button>
        </div>
      )}

      {repeatDay && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Ponovi dan">
          <section className="modal stack">
            <div className="row space-between">
              <div><h2>Ponovi {formatDay(repeatDay)}</h2><p className="muted small">Vse trgovine tega dne. Redni izdelki so izbrani, enkratni niso. Pred potrditvijo lahko količine spremeniš.</p></div>
              <button className="btn small" onClick={() => setRepeatDay(null)}>Zapri</button>
            </div>
            {repeatLines.map((line, index) => (
              <label className="check-row" key={`${line.itemId}-${line.storeId}-${index}`}>
                <input type="checkbox" checked={line.selected} onChange={(event) => setRepeatLines((lines) => lines.map((candidate, i) => i === index ? { ...candidate, selected: event.target.checked } : candidate))} />
                <span className="grow">
                  <strong>{line.displayName}</strong> <span className="muted">· {line.storeName}</span>
                  <span className="row" style={{ marginTop: 8 }}>
                    <input className="input" style={{ maxWidth: 110 }} type="number" min="0" step="0.5" value={line.quantity} onChange={(event) => setRepeatLines((lines) => lines.map((candidate, i) => i === index ? { ...candidate, quantity: Number(event.target.value) } : candidate))} />
                    <span>{line.unit}</span>
                    <span className={`pill ${line.isRecurring ? "accent" : ""}`}>{line.isRecurring ? "Reden" : "Enkraten"}</span>
                  </span>
                </span>
              </label>
            ))}
            <button className="btn primary" onClick={confirmRepeat}>Dodaj izbrane na seznam</button>
          </section>
        </div>
      )}
    </main>
  );
}

function learnedCategoryOrder(state: HouseholdState, storeId: string | null): string[] {
  if (!storeId) return CATEGORY_ORDER;
  const positions = new Map<string, number[]>();
  const purchases = state.purchases.filter((purchase) => purchase.storeId === storeId);
  const byDay = new Map<string, typeof purchases>();
  purchases.forEach((purchase) => byDay.set(purchase.calendarDay, [...(byDay.get(purchase.calendarDay) ?? []), purchase]));
  for (const dayPurchases of byDay.values()) {
    [...dayPurchases].sort((a, b) => a.purchasedAt.localeCompare(b.purchasedAt)).forEach((purchase, index) => {
      const category = state.items.find((item) => item.id === purchase.itemId)?.category ?? "Ostalo";
      positions.set(category, [...(positions.get(category) ?? []), index]);
    });
  }
  return [...CATEGORY_ORDER].sort((a, b) => {
    const avg = (category: string) => {
      const values = positions.get(category);
      return values?.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 999 + CATEGORY_ORDER.indexOf(category);
    };
    return avg(a) - avg(b);
  });
}

function EntryCard({ entry, state, expanded, onToggle, onOutcome, onUpdate, onRunningLow }: {
  entry: ListEntry; state: HouseholdState; expanded: boolean;
  onToggle: () => void; onOutcome: (outcome: Outcome) => void;
  onUpdate: (mutator: (draft: HouseholdState) => void) => void;
  onRunningLow: (value: RunningLowState) => void;
}) {
  const item = state.items.find((candidate) => candidate.id === entry.itemId);
  const lastPurchase = state.purchases.find((purchase) => purchase.itemId === entry.itemId);
  const interval = usualIntervalDays(entry.itemId, state.purchases);
  const fallbackNames = entry.fallbackStoreIds.map((id) => storeName(state, id)).join(", ");

  function patchEntry(mutator: (draftEntry: ListEntry, draft: HouseholdState) => void) {
    onUpdate((draft) => {
      const target = draft.entries.find((candidate) => candidate.id === entry.id);
      if (!target) return;
      mutator(target, draft);
      target.updatedAt = nowIso();
      addAudit(draft, "entry_updated", "list_entry", target.id);
    });
  }

  return (
    <article className={`entry ${entry.urgent ? "urgent" : ""}`}>
      <div className="row space-between">
        <div className="grow">
          <div className="entry-title">{entry.quantity} {entry.unit} · {entry.displayName}</div>
          <div className="row" style={{ marginTop: 6 }}>
            <span className="pill accent">{storeName(state, entry.preferredStoreId)}</span>
            {fallbackNames && <span className="pill">tudi: {fallbackNames}</span>}
            {entry.urgent && <span className="pill danger">Nujno</span>}
            {entry.lastOutcome === "unavailable" && <span className="pill warn">Zadnjič ni bilo</span>}
            {entry.lastOutcome === "skipped" && <span className="pill">Zadnjič preskočeno</span>}
            {item?.isRecurring && <span className="pill">Reden izdelek</span>}
          </div>
          <p className="small muted" style={{ marginBottom: 0 }}>
            Izvirno: “{entry.originalText}” · dodal {memberName(state, entry.addedBy)}
            {lastPurchase ? ` · zadnji nakup ${formatDay(lastPurchase.calendarDay)} (${lastPurchase.storeName}, ${lastPurchase.buyerName})` : " · še brez zgodovine"}
            {interval ? ` · običajno na ${interval} dni` : ""}
          </p>
          {entry.note && <p className="small">{entry.note}</p>}
        </div>
        <button className="btn small ghost" onClick={onToggle}>{expanded ? "Zapri" : "Uredi"}</button>
      </div>

      <div className="outcomes">
        <button className="btn primary" onClick={() => onOutcome("bought")}>✓ Kupljeno</button>
        <button className="btn" onClick={() => onOutcome("unavailable")}>Ni bilo</button>
        <button className="btn" onClick={() => onOutcome("skipped")}>Preskoči</button>
      </div>

      {expanded && (
        <div className="stack">
          <div className="grid three">
            <label className="label">Količina
              <input className="input" type="number" min="0" step="0.5" value={entry.quantity} onChange={(event) => patchEntry((target) => { target.quantity = Number(event.target.value); })} />
            </label>
            <label className="label">Enota
              <input className="input" value={entry.unit} onChange={(event) => patchEntry((target) => { target.unit = event.target.value; })} />
            </label>
            <label className="label">Prednostna trgovina
              <select className="select" value={entry.preferredStoreId ?? ""} onChange={(event) => patchEntry((target) => { target.preferredStoreId = event.target.value || null; target.fallbackStoreIds = target.fallbackStoreIds.filter((id) => id !== target.preferredStoreId); })}>
                <option value="">Brez trgovine</option>
                {state.stores.map((store) => <option key={store.id} value={store.id}>{store.displayName}</option>)}
              </select>
            </label>
          </div>
          <div>
            <strong className="small">Nadomestne trgovine</strong>
            <div className="row" style={{ marginTop: 8 }}>
              {state.stores.filter((store) => store.id !== entry.preferredStoreId).map((store) => {
                const checked = entry.fallbackStoreIds.includes(store.id);
                return (
                  <button key={store.id} className={`chip ${checked ? "active" : ""}`} onClick={() => patchEntry((target) => {
                    target.fallbackStoreIds = checked ? target.fallbackStoreIds.filter((id) => id !== store.id) : [...target.fallbackStoreIds, store.id];
                  })}>{store.displayName}</button>
                );
              })}
              {state.stores.length <= 1 && <span className="small muted">Dodaj še eno trgovino pri hitrem vnosu.</span>}
            </div>
          </div>
          <label className="label">Opomba
            <input className="input" value={entry.note} onChange={(event) => patchEntry((target) => { target.note = event.target.value; })} placeholder="npr. brez laktoze, večji paket …" />
          </label>
          <div className="row">
            <button className={`chip ${entry.urgent ? "active" : ""}`} onClick={() => patchEntry((target) => { target.urgent = !target.urgent; })}>Nujno</button>
            <button className={`chip ${item?.isRecurring ? "active" : ""}`} onClick={() => onUpdate((draft) => { const target = draft.items.find((candidate) => candidate.id === entry.itemId); if (target) target.isRecurring = !target.isRecurring; })}>Reden izdelek</button>
            <button className="btn small" onClick={() => onRunningLow("running_low")}>Zmanjkuje</button>
            <button className="btn small" onClick={() => onRunningLow("out_now")}>Zmanjkalo</button>
            <button className="btn small danger" onClick={() => patchEntry((target) => { target.status = "removed"; })}>Odstrani s seznama</button>
          </div>
        </div>
      )}
    </article>
  );
}

function SuggestionCard({ suggestion, state, onDecision }: {
  suggestion: Suggestion; state: HouseholdState;
  onDecision: (suggestion: Suggestion, decision: "accept" | "snooze" | "reject", edited?: { quantity: number; unit: string; storeId: string | null }) => void;
}) {
  const [quantity, setQuantity] = useState(suggestion.quantity);
  const [unit, setUnit] = useState(suggestion.unit);
  const [storeId, setStoreId] = useState(suggestion.storeId ?? "");
  const edited = quantity !== suggestion.quantity || unit !== suggestion.unit || (storeId || null) !== suggestion.storeId;
  return (
    <article className="card stack">
      <div className="row space-between">
        <div>
          <h2>{suggestion.displayName}</h2>
          <span className="pill accent">{Math.round(suggestion.confidence * 100)} % zaupanja</span>{" "}
          <span className="pill">Agent: {suggestion.sourceAgent}</span>
        </div>
        <span className="small muted">{formatDateTime(suggestion.createdAt)}</span>
      </div>
      <p>{suggestion.reason}</p>
      <div className="grid three">
        <label className="label">Količina<input className="input" type="number" min="0" step="0.5" value={quantity} onChange={(event) => setQuantity(Number(event.target.value))} /></label>
        <label className="label">Enota<input className="input" value={unit} onChange={(event) => setUnit(event.target.value)} /></label>
        <label className="label">Trgovina
          <select className="select" value={storeId} onChange={(event) => setStoreId(event.target.value)}>
            <option value="">Brez trgovine</option>
            {state.stores.map((store) => <option key={store.id} value={store.id}>{store.displayName}</option>)}
          </select>
        </label>
      </div>
      <div className="row">
        <button className="btn primary" onClick={() => onDecision(suggestion, "accept", edited ? { quantity, unit, storeId: storeId || null } : undefined)}>{edited ? "Sprejmi s spremembo" : "Sprejmi"}</button>
        <button className="btn" onClick={() => onDecision(suggestion, "snooze")}>Odloži 3 dni</button>
        <button className="btn danger" onClick={() => onDecision(suggestion, "reject")}>Zavrni</button>
      </div>
    </article>
  );
}

function MorePanel({ state, selectedStaples, setSelectedStaples, onSeed, onRunningLow, onCleanup, notificationState, onNotifications, onUpdate, onSample, onReset }: {
  state: HouseholdState; selectedStaples: string[]; setSelectedStaples: (value: string[]) => void;
  onSeed: () => void; onRunningLow: (itemId: string, value: RunningLowState) => void;
  onCleanup: (id: string, action: "merge" | "keep" | "dismiss") => void;
  notificationState: string; onNotifications: () => void;
  onUpdate: (mutator: (draft: HouseholdState) => void) => void;
  onSample: () => void; onReset: () => void;
}) {
  const pendingCleanup = state.cleanup.filter((proposal) => proposal.status === "pending");
  const lowItems = state.items.filter((item) => item.runningLowState !== "none");
  return (
    <section className="stack">
      <div className="grid three">
        <section className="card"><div className="kpi">{state.stores.length}</div><p className="muted">trgovin</p></section>
        <section className="card"><div className="kpi">{state.items.length}</div><p className="muted">znanih izdelkov</p></section>
        <section className="card"><div className="kpi">{state.purchases.length}</div><p className="muted">zapisov nakupov</p></section>
      </div>

      <section className="card stack">
        <h2>Osnovni redni izdelki</h2>
        <p className="muted">Hladen začetek brez uvoza računov: izberi izdelke, ki jih gospodinjstvo redno kupuje. Agent jih bo lahko uporabil za prve predloge.</p>
        <div className="row">
          {STAPLE_NAMES.map((name) => {
            const checked = selectedStaples.includes(name);
            return <button key={name} className={`chip ${checked ? "active" : ""}`} onClick={() => setSelectedStaples(checked ? selectedStaples.filter((candidate) => candidate !== name) : [...selectedStaples, name])}>{name}</button>;
          })}
        </div>
        <button className="btn primary" onClick={onSeed}>Shrani izbrane kot redne izdelke</button>
      </section>

      <section className="card stack">
        <h2>Zmanjkuje / zmanjkalo</h2>
        {lowItems.length === 0 ? <p className="muted">Ni označenih izdelkov. Signal lahko dodaš pri urejanju izdelka na seznamu ali spodaj med znanimi izdelki.</p> :
          lowItems.map((item) => (
            <div className="row space-between" key={item.id}>
              <span><strong>{item.displayName}</strong> <span className={`pill ${item.runningLowState === "out_now" ? "danger" : "warn"}`}>{item.runningLowState === "out_now" ? "Zmanjkalo" : "Zmanjkuje"}</span></span>
              <button className="btn small" onClick={() => onRunningLow(item.id, "none")}>Imamo dovolj</button>
            </div>
          ))}
        <div className="divider" />
        <div className="stack">
          {state.items.map((item) => (
            <div className="row space-between" key={item.id}>
              <span>{item.displayName} <span className="small muted">· {item.category}{item.isRecurring ? " · reden" : ""}</span></span>
              <span className="row">
                <button className="btn small" onClick={() => onRunningLow(item.id, "running_low")}>Zmanjkuje</button>
                <button className="btn small" onClick={() => onRunningLow(item.id, "out_now")}>Zmanjkalo</button>
              </span>
            </div>
          ))}
          {state.items.length === 0 && <p className="muted small">Najprej dodaj izdelek ali shrani osnovne izdelke.</p>}
        </div>
      </section>

      <section className="card stack">
        <h2>Nabiralnik čiščenja</h2>
        <p className="muted">Nejasna ujemanja izdelkov in trgovin čakajo tukaj. Nakupovanje zaradi njih nikoli ne obstane.</p>
        {pendingCleanup.length === 0 ? <p className="muted">Ni nejasnih ujemanj.</p> : pendingCleanup.map((proposal) => (
          <article className="entry" key={proposal.id}>
            <strong>{proposal.sourceName} ↔ {proposal.targetName}</strong>
            <p className="small muted">{proposal.reason}</p>
            <div className="row">
              <button className="btn primary small" onClick={() => onCleanup(proposal.id, "merge")}>Združi</button>
              <button className="btn small" onClick={() => onCleanup(proposal.id, "keep")}>Obdrži ločeno</button>
              <button className="btn small ghost" onClick={() => onCleanup(proposal.id, "dismiss")}>Prezri</button>
            </div>
          </article>
        ))}
      </section>

      <section className="card stack">
        <h2>Gospodinjstvo in prijava</h2>
        <div className="grid two">
          {state.members.map((member, index) => (
            <label className="label" key={member.id}>Član {index + 1}
              <input className="input" value={member.displayName} onChange={(event) => onUpdate((draft) => { const target = draft.members.find((candidate) => candidate.id === member.id); if (target) target.displayName = event.target.value; })} />
            </label>
          ))}
        </div>
        <AuthPanel />
      </section>

      <section className="card stack">
        <h2>Obvestila in MCP</h2>
        <p className="muted">Obvestila so samo za nujne izdelke. V tej različici gre za obvestilo brskalnika v tej napravi; pravi push med napravami potrebuje VAPID in strežniško pošiljanje.</p>
        <div className="row">
          <button className="btn" onClick={onNotifications} disabled={notificationState === "granted" || notificationState === "unsupported"}>
            {notificationState === "granted" ? "Obvestila so vklopljena" : notificationState === "unsupported" ? "Brskalnik ne podpira obvestil" : "Vklopi obvestila za nujne izdelke"}
          </button>
          <span className="pill">MCP: <code>/api/mcp</code></span>
        </div>
        <p className="small muted">Agent ima dovoljenje “upravljaj, razen brisanja”: lahko bere, dodaja, ureja, označuje izide in ustvarja predloge, ne more pa trajno brisati ali upravljati gospodinjstva. Navodila za povezavo so v README.</p>
      </section>

      <section className="card stack">
        <h2>Lokalni podatki</h2>
        <p className="muted">Poskusni način shranjuje stanje in vrsto operacij v tej napravi. Ko bo Supabase povezan, bo ista vrsta podlaga za sinhronizacijo brez povezave.</p>
        <div className="row">
          <button className="btn" onClick={onSample}>Naloži primer</button>
          <button className="btn danger" onClick={onReset}>Izbriši lokalne podatke</button>
        </div>
        <details>
          <summary><strong>Revizijska sled</strong> ({state.audit.length})</summary>
          <div className="stack" style={{ marginTop: 12 }}>
            {state.audit.slice(0, 20).map((event) => <span className="small muted" key={event.id}>{formatDateTime(event.createdAt)} · {event.actorName} · {event.action} · {event.entityType}</span>)}
            {state.audit.length === 0 && <span className="small muted">Še ni dogodkov.</span>}
          </div>
        </details>
      </section>
    </section>
  );
}
