export interface ParsedItemText {
  originalText: string;
  displayName: string;
  quantity: number;
  unit: string;
  urgent: boolean;
  storeHint: string | null;
}

const UNITS = ["paketa", "paketi", "paketov", "paket", "škatli", "škatle", "škatla", "steklenici", "steklenice", "steklenica", "pločevinki", "pločevinke", "pločevinka", "vrečki", "vrečke", "vrečka", "kosa", "kosov", "kos", "kg", "dag", "g", "l", "ml", "cl", "dl"];

function cleanName(value: string): string {
  return value.replace(/\s+/g, " ").replace(/^[-–—:,. ]+|[-–—:,. ]+$/g, "").trim();
}
function titleCase(value: string): string {
  const clean = cleanName(value);
  return clean ? clean.charAt(0).toLocaleUpperCase("sl-SI") + clean.slice(1) : clean;
}
function numberValue(value: string): number {
  return Number(value.replace(",", "."));
}

/**
 * Parse common Slovenian quick-add text without ever blocking entry.
 * Examples: "2x mleko 1 l", "500 g skute", "3 paketi plenic", "nujno: robčki".
 */
export function parseItemText(input: string): ParsedItemText {
  const originalText = input.trim();
  let text = originalText;
  let urgent = false;
  let storeHint: string | null = null;

  const urgentMatch = text.match(/^(?:nujno|urgent|!)\s*[:\-]?\s+/i);
  if (urgentMatch) { urgent = true; text = text.slice(urgentMatch[0].length); }
  if (/!+$/.test(text)) { urgent = true; text = text.replace(/!+$/, "").trim(); }

  const storeMatch = text.match(/\s+(?:za|v|pri)\s+([A-ZČŠŽ][\wČŠŽčšž.-]*(?:\s+[A-ZČŠŽ][\wČŠŽčšž.-]*)?)$/);
  // Only treat a trailing capitalized phrase as a store hint when it looks like
  // a known shopping destination pattern ("plenice za Tosamo"); callers can
  // ignore the hint if it does not match/create a store.
  if (storeMatch && /^(?:za|pri)\s+/.test(storeMatch[0].trim())) {
    storeHint = storeMatch[1];
    text = text.slice(0, storeMatch.index).trim();
  }

  let quantity = 1;
  let unit = "kos";
  let name = text;

  // Multiplier: 2x mleko, 2× mleko 1 l
  const multiplier = text.match(/^(\d+(?:[,.]\d+)?)\s*[x×]\s+(.+)$/i);
  if (multiplier) {
    quantity = numberValue(multiplier[1]);
    name = multiplier[2].trim();
    const trailingSize = name.match(/^(.+?)\s+(\d+(?:[,.]\d+)?)\s*(kg|dag|g|l|ml|cl|dl)$/i);
    if (trailingSize) {
      name = `${trailingSize[1].trim()} ${trailingSize[2]} ${trailingSize[3].toLowerCase()}`;
      unit = "kos";
    }
    return { originalText, displayName: titleCase(name), quantity, unit, urgent, storeHint };
  }

  // Leading amount + unit: 500 g skute, 3 paketi plenic, 1 l mleka
  const unitPattern = UNITS.join("|");
  const leading = text.match(new RegExp(`^(\\d+(?:[,.]\\d+)?)\\s*(${unitPattern})\\s+(.+)$`, "i"));
  if (leading) {
    quantity = numberValue(leading[1]);
    unit = leading[2].toLowerCase();
    name = leading[3].trim();
    return { originalText, displayName: titleCase(name), quantity, unit, urgent, storeHint };
  }

  // Leading count: 2 mleka, 3 plenice
  const leadingCount = text.match(/^(\d+(?:[,.]\d+)?)\s+(.+)$/);
  if (leadingCount) {
    quantity = numberValue(leadingCount[1]);
    name = leadingCount[2].trim();
    return { originalText, displayName: titleCase(name), quantity, unit, urgent, storeHint };
  }

  // Trailing amount: mleko 1 l, skuta 500 g. Keep size in the display name so
  // different package sizes do not silently collapse into one history item.
  const trailing = text.match(/^(.+?)\s+(\d+(?:[,.]\d+)?)\s*(kg|dag|g|l|ml|cl|dl)$/i);
  if (trailing) {
    name = `${trailing[1].trim()} ${trailing[2]} ${trailing[3].toLowerCase()}`;
  }

  return { originalText, displayName: titleCase(name), quantity, unit, urgent, storeHint };
}
