interface Group { agents: string[]; rules: { allow: boolean; path: string }[]; crawlDelay: number | null }

function parseGroups(text: string): Group[] {
  const groups: Group[] = [];
  let readingAgents = false;
  for (const line of text.replace(/^\uFEFF/, "").split(/\r\n|\r|\n/)) {
    const match = /^\s*([A-Za-z-]+)\s*:\s*(.*)$/.exec(line.replace(/#.*/, ""));
    if (!match) continue;
    const field = match[1].toLowerCase(), value = match[2].trim();
    if (field === "user-agent") {
      if (!readingAgents) groups.push({ agents: [], rules: [], crawlDelay: null });
      groups.at(-1)!.agents.push(value.toLowerCase());
      readingAgents = true;
      continue;
    }
    const group = groups.at(-1);
    if (!group) continue;
    if (field === "allow" || field === "disallow") {
      readingAgents = false;
      if (value) group.rules.push({ allow: field === "allow", path: value });
    } else if (field === "crawl-delay") {
      readingAgents = false;
      const delay = Number(value);
      if (value && Number.isFinite(delay) && delay >= 0) group.crawlDelay = Math.max(group.crawlDelay ?? 0, delay);
    }
  }
  return groups;
}

function groupsFor(text: string, userAgent: string): Group[] {
  const product = userAgent.split("/")[0].toLowerCase();
  const groups = parseGroups(text);
  const named = groups.flatMap((group) => group.agents).filter((agent) => agent && agent !== "*" && product.startsWith(agent))
    .sort((a, b) => b.length - a.length)[0];
  return groups.filter((group) => group.agents.includes(named ?? "*"));
}

// Greedy segment search: remote rules must not become backtracking regular expressions.
function matches(rule: string, path: string): boolean {
  const anchored = rule.endsWith("$");
  const [prefix, ...rest] = (anchored ? rule.slice(0, -1) : rule).split("*");
  if (!path.startsWith(prefix)) return false;
  if (!rest.length) return !anchored || path === prefix;
  const suffix = anchored ? rest.pop()! : "";
  let position = prefix.length;
  for (const part of rest) {
    const found = path.indexOf(part, position);
    if (found < 0) return false;
    position = found + part.length;
  }
  return path.length - suffix.length >= position && path.endsWith(suffix);
}

export function isAllowed(robotsText: string, userAgent: string, pathWithQuery: string): boolean {
  let best = { length: -1, allow: true };
  for (const { allow, path } of groupsFor(robotsText, userAgent).flatMap((group) => group.rules)) {
    if (!matches(path, pathWithQuery)) continue;
    if (path.length > best.length || (path.length === best.length && allow)) best = { length: path.length, allow };
  }
  return best.allow;
}

export function crawlDelaySeconds(robotsText: string, userAgent: string): number | null {
  const delays = groupsFor(robotsText, userAgent).flatMap((group) => group.crawlDelay ?? []);
  return delays.length ? Math.max(...delays) : null;
}
