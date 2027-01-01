export function normalizeName(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("sl-SI")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

export function isObviousMatch(a: string, b: string): boolean {
  const left = normalizeName(a);
  const right = normalizeName(b);
  if (!left || !right) return false;
  if (left === right) return true;
  // Ignore a trailing branch qualifier only when one name is a prefix of the
  // other and the shorter name is distinctive enough.
  return left.length >= 4 && right.length >= 4 && (left.startsWith(`${right} `) || right.startsWith(`${left} `));
}

function levenshtein(a: string, b: string): number {
  const rows = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j++) rows[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      rows[i][j] = Math.min(rows[i - 1][j] + 1, rows[i][j - 1] + 1, rows[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
  }
  return rows[a.length][b.length];
}

export function similarity(a: string, b: string): number {
  const left = normalizeName(a);
  const right = normalizeName(b);
  if (!left || !right) return 0;
  if (left === right) return 1;
  const leftTokens = new Set(left.split(" "));
  const rightTokens = new Set(right.split(" "));
  const sharedTokens = [...leftTokens].filter((token) => rightTokens.has(token));
  const shared = sharedTokens.length;
  const containment = shared / Math.min(leftTokens.size, rightTokens.size);
  const hasDistinctiveSharedToken = sharedTokens.some((token) => token.length >= 4 && !/^\d+$/.test(token));
  const tokenScore = Math.max(
    shared / Math.max(leftTokens.size, rightTokens.size),
    hasDistinctiveSharedToken && containment >= 0.5 ? Math.max(containment * 0.8, 0.65) : 0,
  );
  const editScore = 1 - levenshtein(left, right) / Math.max(left.length, right.length);
  return Math.max(tokenScore, editScore);
}

export function findObviousMatch<T extends { displayName: string; normalizedName: string; aliases: string[] }>(name: string, candidates: T[]): T | null {
  const normalized = normalizeName(name);
  return candidates.find((candidate) =>
    candidate.normalizedName === normalized ||
    candidate.aliases.some((alias) => normalizeName(alias) === normalized) ||
    isObviousMatch(candidate.displayName, name),
  ) ?? null;
}

export function findAmbiguousMatch<T extends { id: string; displayName: string; normalizedName: string; aliases: string[] }>(name: string, candidates: T[], excludeId?: string): { candidate: T; score: number } | null {
  let best: { candidate: T; score: number } | null = null;
  for (const candidate of candidates) {
    if (candidate.id === excludeId) continue;
    const score = Math.max(similarity(name, candidate.displayName), ...candidate.aliases.map((alias) => similarity(name, alias)));
    if (score >= 0.55 && score < 1 && (!best || score > best.score)) best = { candidate, score };
  }
  return best;
}

const CATEGORY_RULES: Array<[string, string[]]> = [
  ["Sadje in zelenjava", ["jabol", "banan", "hrušk", "pomaran", "limon", "paradiž", "kumarc", "solat", "krompir", "čebul", "koren", "paprik"]],
  ["Mlečni izdelki", ["mleko", "jogurt", "skuta", "sir", "maslo", "smetana", "kefir", "skyr"]],
  ["Meso in ribe", ["piščan", "goved", "svinj", "meso", "riba", "losos", "tun", "klobas", "šunka"]],
  ["Pekarna", ["kruh", "žemlj", "rogljič", "pecivo", "torta"]],
  ["Otroci", ["plenic", "robčk", "otrošk", "kašic", "mlečna formula"]],
  ["Dom in čiščenje", ["praln", "čistil", "vrečk za smeti", "papirnat", "toalet", "detergent", "mehčal"]],
  ["Pijače", ["voda", "sok", "pivo", "vino", "kava", "čaj"]],
  ["Shramba", ["testen", "riž", "moka", "sladkor", "sol", "olje", "konzerv", "žitar", "kosmič"]],
];

export function inferCategory(name: string): string {
  const normalized = normalizeName(name);
  for (const [category, needles] of CATEGORY_RULES) {
    if (needles.some((needle) => normalized.includes(normalizeName(needle)))) return category;
  }
  return "Ostalo";
}

export const CATEGORY_ORDER = ["Sadje in zelenjava", "Pekarna", "Mlečni izdelki", "Meso in ribe", "Shramba", "Pijače", "Otroci", "Dom in čiščenje", "Ostalo"];
