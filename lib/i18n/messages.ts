export const messages = {
  sl: {
    appName: "Supershop",
    tagline: "Družinski seznam, ki si zapomni nakupe.",
    list: "Seznam", suggestions: "Predlogi", history: "Zgodovina", more: "Več",
    quickAddPlaceholder: "npr. 2x mleko 1 l, 500 g skute, nujno: robčki",
    add: "Dodaj", store: "Trgovina", noStore: "Brez trgovine", allStores: "Vse trgovine",
    bought: "Kupljeno", unavailable: "Ni bilo", skipped: "Preskoči", undo: "Razveljavi",
    localTrial: "Lokalni poskusni način",
    localTrialText: "Podatki so shranjeni v tej napravi. Za skupno sinhronizacijo poveži Supabase po navodilih v README.",
    urgent: "Nujno", runningLow: "Zmanjkuje", outNow: "Zmanjkalo", enough: "Imamo dovolj",
  },
  en: {
    appName: "Supershop",
    tagline: "The household list that remembers purchases.",
    list: "List", suggestions: "Suggestions", history: "History", more: "More",
    quickAddPlaceholder: "e.g. 2x milk 1 l, 500 g cottage cheese, urgent: wipes",
    add: "Add", store: "Store", noStore: "No store", allStores: "All stores",
    bought: "Bought", unavailable: "Unavailable", skipped: "Skip", undo: "Undo",
    localTrial: "Local trial mode",
    localTrialText: "Data is stored on this device. Connect Supabase using the README for shared sync.",
    urgent: "Urgent", runningLow: "Running low", outNow: "Out now", enough: "We have enough",
  },
} as const;
export type Locale = keyof typeof messages;
