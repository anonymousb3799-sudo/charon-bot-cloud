import fs from "fs";
import path from "path";
import { rootServer, MessageType, ChannelMessageEvent, ChannelMessageCreatedEvent, RootApiException } from "@rootsdk/server-bot";

const STATE_FILE = path.join(process.cwd(), "charon_state.json");
const STEAM_RSS = ["https:/", "store.steampowered" + ".com", "feeds", "news", "app", "1973530", ""].join("/");
const YT_RSS = ["https:/", "www.youtube" + ".com", "feeds", "videos.xml?channel_id=UCpqyr6h4RCXCEswHlkSjykA"].join("/");
const WIKI_API = ["https:/", "limbuscompany.wiki" + ".gg", "api.php"].join("/");
const WIKI_BASE = ["https:/", "limbuscompany.wiki" + ".gg", "wiki", ""].join("/");

interface BotState { channelId?: string; channelIds?: string[]; lastSteamLink?: string; lastYtId?: string; totalPulls?: number; total000?: number; }

const PRESCRIPTS = [
  "Drink a full glass of water while standing on one foot before the next hour ends.",
  "Flip a coin three times; if tails appears twice, hum a lullaby before opening a door.",
  "Write a Sinner name backwards on paper and fold it twice.",
  "Do not speak the letter E in your next three sentences.",
  "Turn around clockwise once before taking your next step."
];
const POOL_EGO = ["(WAW) Blind Obsession - Ishmael", "(WAW) Sunshower - Yi Sang", "(HE) Fluid Sac - Faust", "(HE) Pursuance - Meursault", "(TETH) Regret - Meursault"];
const POOL_000 = ["Wild Hunt - Heathcliff", "The Ring Pointillist Student - Yi Sang", "The One Who Shall Grip - Sinclair", "W Corp. L3 Cleanup Agent - Ryoshu", "The Pequod Captain - Ishmael", "Dieci Assoc. South Section 4 - Rodion", "Cinq Assoc. Director - Don Quixote", "Blade Lineage Mentor - Meursault", "Barber of La Manchaland - Outis"];
const POOL_00 = ["Lobotomy E.G.O::Lantern - Don Quixote", "Seven Assoc. South Section 4 - Heathcliff", "Zwei Assoc. South Section 4 - Faust", "Kurokumo Clan Wakashu - Hong Lu", "Rosespanner Workshop Fixer - Meursault"];
const WALP_EGO = [
  "(WAW) Sanguine Desire - Rodion",
  "(HE) Wingbeat - Ishmael",
  "(HE) Solemn Lament - Gregor",
  "(TETH) Regret - Meursault"
];
const WALP_000 = [
  "Lobotomy E.G.O::Solemn Lament - Yi Sang",
  "Lobotomy E.G.O::Red Eyes & Penitence - Ryoshu",
  "Lobotomy E.G.O::Magic Bullet - Outis",
  "Lobotomy E.G.O::Regret - Faust",
  "Full-Stop Office Rep - Hong Lu",
  "Full-Stop Office Fixer - Heathcliff",
  "Dawn Office Fixer - Sinclair"
];
const WALP_00 = [
  "Lobotomy E.G.O::Lantern - Don Quixote",
  "Hook Office Fixer - Hong Lu",
  "MultiCrack Office Rep - Faust"
];
const POOL_0 = ["LCB Sinner - Yi Sang", "LCB Sinner - Faust", "LCB Sinner - Don Quixote", "LCB Sinner - Ryoshu", "LCB Sinner - Meursault", "LCB Sinner - Hong Lu", "LCB Sinner - Heathcliff", "LCB Sinner - Ishmael", "LCB Sinner - Rodion", "LCB Sinner - Sinclair", "LCB Sinner - Outis", "LCB Sinner - Gregor"];

const pick = (a: string[]) => a.at(Math.floor(Math.random() * a.length)) || a.at(0) || "";
const loadState = (): BotState => { try { return fs.existsSync(STATE_FILE) ? JSON.parse(fs.readFileSync(STATE_FILE, "utf-8")) : {}; } catch { return {}; } };
const saveState = (s: BotState) => { try { fs.writeFileSync(STATE_FILE, JSON.stringify(s, null, 2)); } catch {} };

async function send(channelId: string, content: string) {
  try { await rootServer.community.channelMessages.create({ channelId: channelId as any, content }); }
  catch (e) { console.error("Send error:", e instanceof RootApiException ? e.errorCode : e); }
}

const decodeXml = (s: string) => s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1").replace(/&amp;/g, "&").replace(/&quot;/g, "\"").replace(/&#39;/g, "'").trim();

function paraphrase(raw: string): string {
  const lines = raw
    .split("\n")
    .map((l) => l.replace(/\[\d+\]/g, "").replace(/\s+/g, " ").trim())
    .filter((l) => l.length > 35 && !l.startsWith("{") && !l.startsWith("|"));
  const joined = lines.join(" ");
  if (!joined) return "No summary text available yet.";
  const sentences = joined.split(/(?<=[.!?])\s+/).slice(0, 3);
  let summary = sentences.join(" ");
  if (summary.length > 420) summary = summary.slice(0, 417).trimEnd() + "...";
  return summary;
}

async function wikiLookup(query: string, mode: "general" | "enemy" | "assist"): Promise<string> {
  const terms = mode === "enemy"
    ? [query + " Enemy", query]
    : mode === "assist"
    ? [query + " Ally", query + " Assist", query]
    : [query];
  let title = "";
  for (const t of terms) {
    const r = await fetch(WIKI_API + "?action=opensearch&search=" + encodeURIComponent(t) + "&limit=1&namespace=0&format=json", { headers: { "User-Agent": "CharonBot/1.0" } });
    const d = await r.json();
    const list = Array.isArray(d) ? d.at(1) : null;
    if (Array.isArray(list) && list.length > 0) { title = String(list.at(0)); break; }
  }
  if (!title) return "Charon could not find **" + query + "** on the wiki.";
  const pageUrl = WIKI_BASE + encodeURIComponent(title.replace(/ /g, "_"));
  const sr = await fetch(WIKI_API + "?action=query&prop=extracts&exintro=1&explaintext=1&titles=" + encodeURIComponent(title) + "&format=json", { headers: { "User-Agent": "CharonBot/1.0" } });
  const sd = await sr.json();
  const page: any = Object.values(sd?.query?.pages || {}).at(0);
  let summary = paraphrase(String(page?.extract || ""));
  if (summary === "No summary text available yet.") {
    try {
      const html = await (await fetch(pageUrl, { headers: { "User-Agent": "Mozilla/5.0" } })).text();
      const m = html.match(/name="description" content="([^"]+)"/) || html.match(/property="og:description" content="([^"]+)"/);
      if (m && m.at(1)) summary = decodeXml(String(m.at(1)));
    } catch {}
  }
  const header = mode === "enemy"
    ? "**[Enemy / Abnormality - " + title + "]**"
    : mode === "assist"
    ? "**[Ally / Assist NPC Unit - " + title + "]**"
    : "**[Limbus Company Wiki - " + title + "]**";
  return summary === "No summary text available yet." ? header + "\n" + pageUrl : header + "\n> " + summary + "\n" + pageUrl;
}

function doPull(walpurgis = false) {
  const lines: string[] = [];
  let high = false, c000 = 0;
  for (let i = 0; i < 10; i++) {
    const r = Math.random() * 100;
    if (r < 1.3) { high = true; lines.push("[E.G.O] " + pick(walpurgis ? WALP_EGO : POOL_EGO)); }
    else if (r < 4.2) { high = true; c000++; lines.push(" " + pick(walpurgis ? WALP_000 : POOL_000)); }
    else if (r < 17.0 || (i === 9 && !high)) { lines.push(" " + pick(walpurgis ? WALP_00 : POOL_00)); }
    else { lines.push(" " + pick(POOL_0)); }
  }
  return { text: lines.join("\n"), c000 };
}

async function checkFeeds(force = false, overrideId?: string) {
  const st = loadState();
  const targets = overrideId ? [overrideId] : Array.from(new Set([...(st.channelIds || []), ...(st.channelId ? [st.channelId] : [])]));
  if (!targets.length) return;
  try {
    const xml = await (await fetch(STEAM_RSS, { headers: { "User-Agent": "Mozilla/5.0" } })).text();
    const item = Array.from((xml.match(/<item>([\s\S]*?)<\/item>/) || []) as Iterable<string>).pop() || "";
    const title = decodeXml(Array.from((item.match(/<title>([\s\S]*?)<\/title>/) || []) as Iterable<string>).pop() || "");
    const url = decodeXml(Array.from((item.match(/<link>([\s\S]*?)<\/link>/) || []) as Iterable<string>).pop() || "");
    if (url && (force || url !== st.lastSteamLink)) { st.lastSteamLink = url; saveState(st); for (const ch of targets) for (const ch of targets) await send(ch, "**[Limbus Company - Steam Notice]**\n**" + title + "**\n" + url); }
  } catch {}
  try {
    const xml = await (await fetch(YT_RSS, { headers: { "User-Agent": "Mozilla/5.0" } })).text();
    const entry = Array.from((xml.match(/<entry>([\s\S]*?)<\/entry>/) || []) as Iterable<string>).pop() || "";
    const vid = (Array.from((entry.match(/<yt:videoId>(.*?)<\/yt:videoId>/) || []) as Iterable<string>).pop() || "").trim();
    const title = decodeXml(Array.from((entry.match(/<title>([\s\S]*?)<\/title>/) || []) as Iterable<string>).pop() || "");
    if (vid && (force || vid !== st.lastYtId)) { st.lastYtId = vid; saveState(st); for (const ch of targets) for (const ch of targets) await send(ch, "**[ProjectMoon Official - YouTube]**\n**" + title + "**\n" + ["https:/", "www.youtube" + ".com", "watch?v=" + vid].join("/")); }
  } catch {}
}

export function initializeExample(): void {
  rootServer.community.channelMessages.on(ChannelMessageEvent.ChannelMessageCreated, async (evt: ChannelMessageCreatedEvent) => {
    if (evt.messageType === MessageType.System) return;
    const text = evt.messageContent?.trim();
    if (!text) return;
    if (text === "/help") await send(evt.channelId, "**Charon - Mephistopheles Dispatch & Archive**\n- /setnews : Bind channel for auto Steam & YouTube news\n- /latest : Fetch newest updates now\n- /wiki <name> : Paraphrased general wiki info\n- /enemy <name> : Enemy / Abnormality archive\n- /assist <name> : Allied NPC Assist unit archive (Vespa, Ezra, Vergilius, etc.)\n- /pull : 10x Standard Extraction\n- /walpurgis : 10x Walpurgisnacht Extraction\n- /prescript : Random Index Prescript");
    else if (text === "/setnews") { const s = loadState(); s.channelIds = Array.from(new Set([...(s.channelIds || []), evt.channelId])); saveState(s); await send(evt.channelId, "*Vroom-vroom.* Charon will drop ProjectMoon updates here."); await checkFeeds(true, evt.channelId); }
    else if (text === "/latest") await checkFeeds(true, evt.channelId);
    else if (text.startsWith("/wiki ")) await send(evt.channelId, await wikiLookup(text.slice(6).trim(), "general"));
    else if (text.startsWith("/enemy ")) await send(evt.channelId, await wikiLookup(text.slice(7).trim(), "enemy"));
    else if (text.startsWith("/assist ")) await send(evt.channelId, await wikiLookup(text.slice(8).trim(), "assist"));
    else if (text === "/walpurgis") { const s = loadState(); const r = doPull(true); s.totalPulls = (s.totalPulls || 0) + 10; s.total000 = (s.total000 || 0) + r.c000; saveState(s); await send(evt.channelId, "**[Walpurgisnacht 10x Extraction - " + (s.totalPulls * 130) + " Lunacy | " + s.total000 + " Total 000s]**\n" + r.text); }
    else if (text === "/pull") { const s = loadState(); const r = doPull(); s.totalPulls = (s.totalPulls || 0) + 10; s.total000 = (s.total000 || 0) + r.c000; saveState(s); await send(evt.channelId, "**[10x Extraction - " + (s.totalPulls * 130) + " Lunacy | " + s.total000 + " Total 000s]**\n" + r.text); }
    else if (text === "/prescript") await send(evt.channelId, "**[Index Prescript]**\n*" + pick(PRESCRIPTS) + "*");
  });
  setInterval(() => checkFeeds(false), 3 * 60 * 1000);
}
