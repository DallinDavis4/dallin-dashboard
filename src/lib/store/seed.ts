import type { Activity, Card, MetricReading } from "@/lib/types";

/** Placeholder data for demo mode only. Clearly fake; replace with real cards from your agents. */
export function seed() {
  const now = Date.now();
  const ago = (min: number) => new Date(now - min * 60_000).toISOString();

  const cards: Card[] = [
    {
      key: "pipeline",
      title: "Pipeline",
      section: "Sales",
      status: "active",
      body: "Open opportunities across all stages.",
      data: { value: 42, unit: "open deals", delta: "+3 this week", metric: "pipeline-open" },
      updated_by: "duet",
      updated_at: ago(12),
    },
    {
      key: "meetings-booked",
      title: "Meetings booked",
      section: "Sales",
      status: "ok",
      body: "Booked this week by outbound.",
      data: { value: 7, unit: "this week", delta: "+2 vs last week", metric: "meetings-booked" },
      updated_by: "duet",
      updated_at: ago(40),
    },
    {
      key: "buddy-bdr-build",
      title: "Buddy BDR build",
      section: "Projects",
      status: "attention",
      body: "Prospect research agent. Waiting on CRM field mapping.",
      data: { progress: 0.62, items: ["Lead scoring v2", "CRM sync", "Email drafts"] },
      updated_by: "claude-code",
      updated_at: ago(25),
    },
    {
      key: "dashboard-build",
      title: "Live dashboard",
      section: "Projects",
      status: "active",
      body: "First draft of the mission-control UI is up.",
      data: { progress: 0.35, items: ["Scaffold", "Database", "Live page", "Agent endpoints"] },
      updated_by: "claude-code",
      updated_at: ago(3),
    },
    {
      key: "inbox",
      title: "Inbox",
      section: "Today",
      status: "attention",
      body: "Unread threads that need a reply.",
      data: { value: 14, unit: "need reply", metric: "inbox-unread" },
      updated_by: "duet",
      updated_at: ago(8),
    },
    {
      key: "focus",
      title: "Today's focus",
      section: "Today",
      status: "ok",
      body: null,
      data: { items: ["Ship dashboard v1", "Review Buddy BDR prompts", "Pipeline review at 2pm"] },
      updated_by: "manual",
      updated_at: ago(180),
    },
    {
      key: "news-watch",
      title: "News watch",
      section: "Signals",
      status: "ok",
      body: "Grok scanned 38 sources overnight. 2 items flagged.",
      data: { value: 2, unit: "flagged" },
      updated_by: "grok-news",
      updated_at: ago(95),
    },
    {
      key: "trading-pnl",
      title: "P&L today",
      section: "Trading",
      status: "idle",
      body: "Placeholder until a broker feed is connected.",
      data: { value: 0, unit: "USD today" },
      updated_by: "manual",
      updated_at: ago(5),
    },
    {
      key: "trading-balance",
      title: "Account balance",
      section: "Trading",
      status: "idle",
      body: "Placeholder until a broker feed is connected.",
      data: { value: 0, unit: "USD" },
      updated_by: "manual",
      updated_at: ago(5),
    },
    {
      key: "trading-positions",
      title: "Open positions",
      section: "Trading",
      status: "idle",
      body: "Placeholder until a broker feed is connected.",
      data: { value: 0, unit: "open", items: ["No open positions"] },
      updated_by: "manual",
      updated_at: ago(5),
    },
  ];

  const activity: Activity[] = [
    { id: "a1", created_at: ago(3), source: "claude-code", agent: "claude-code", kind: "update", title: "Dashboard scaffold running", body: "Next.js app, Supabase clients and agent endpoints in place.", link: null, card_key: "dashboard-build" },
    { id: "a2", created_at: ago(8), source: "duet", agent: "duet", kind: "alert", title: "3 threads waiting over 24h", body: "Oldest is from a prospect asking about pricing.", link: null, card_key: "inbox" },
    { id: "a3", created_at: ago(12), source: "duet", agent: "duet", kind: "update", title: "Pipeline refreshed", body: "2 deals moved to proposal.", link: null, card_key: "pipeline" },
    { id: "a4", created_at: ago(25), source: "claude-code", agent: "claude-code", kind: "update", title: "Buddy BDR blocked on CRM mapping", body: null, link: null, card_key: "buddy-bdr-build" },
    { id: "a5", created_at: ago(40), source: "duet", agent: "duet", kind: "done", title: "Meeting booked", body: "Intro call on Thursday.", link: null, card_key: "meetings-booked" },
    { id: "a6", created_at: ago(95), source: "grok", agent: "grok-news", kind: "update", title: "Overnight news scan finished", body: "2 items flagged for review.", link: null, card_key: "news-watch" },
  ];

  const series = (metric: string, unit: string, start: number, steps: number[], everyMin: number): MetricReading[] => {
    let v = start;
    return steps.map((d, i) => {
      v += d;
      return { id: `${metric}-${i}`, metric, value: v, unit, recorded_at: ago((steps.length - i) * everyMin), source: "seed" };
    });
  };

  const metrics: MetricReading[] = [
    ...series("pipeline-open", "deals", 30, [0, 1, 2, -1, 1, 3, 0, 2, 1, -1, 2, 1, 0, 1], 720),
    ...series("meetings-booked", "meetings", 0, [1, 0, 1, 1, 0, 2, 0, 1, 1], 720),
    ...series("inbox-unread", "threads", 20, [-2, 3, -4, 1, -3, 2, -1, 0, -2], 90),
  ];

  return { cards, activity, metrics, agentStatus: { duet: "busy", "grok-news": "idle", voice: "idle" } as Record<string, string> };
}
