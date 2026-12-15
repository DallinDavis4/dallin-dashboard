/** mcp and individual are advice labels. The dashboard never sends them to a broker. alpaca_paper is the Alpaca account. */
export type RobbyAccount = "mcp" | "individual" | "alpaca_paper";

export type RobbyCall = "buy" | "sell" | "trim" | "wait" | "skip";
export type RobbySide = "buy" | "sell" | "trim";
export type RobbyOrderType = "market" | "limit" | "stop" | "stop_limit" | "trailing_stop";
export type RobbyStatus = "pending" | "approved" | "rejected" | "executed" | "failed" | "expired";
export type RobbySource = "robby" | "chat" | "auto";
export type Instrument = "equity" | "option" | "crypto";

/** Defined-risk only: long calls and puts, max loss equals the premium paid. */
export interface OptionsStructure {
  structure: "long_call" | "long_put";
  expiration: string;
  strike: number;
  contracts: number;
  premium_usd: number;
  max_loss_usd: number;
  breakeven: number;
}

/** Frozen copy of the order written when Dallin approves or rejects. */
export interface OrderSnapshot {
  ticker: string;
  account: RobbyAccount;
  call: RobbyCall;
  side: RobbySide | null;
  amount_usd: number | null;
  order_type: RobbyOrderType | null;
  limit_price: number | null;
  options: OptionsStructure | null;
  thesis: string;
  risks: string | null;
  qty: number | null;
  notional: number | null;
  occ_symbol: string | null;
  contracts: number | null;
  time_in_force: "day" | "gtc" | null;
}

/** What the confirm step sends back. The server accepts the approval only when this matches the stored idea. */
export interface OrderEcho {
  ticker: string;
  account: RobbyAccount;
  call: RobbyCall;
  side: RobbySide;
  amount_usd: number;
  order_type: RobbyOrderType;
  limit_price: number | null;
  options: OptionsStructure | null;
  thesis: string;
  risks: string | null;
  qty: number | null;
  notional: number | null;
  occ_symbol: string | null;
  contracts: number | null;
  time_in_force: "day" | "gtc" | null;
}

export interface IdeaDraft {
  client_key?: string | null;
  ticker: string;
  account: RobbyAccount;
  call: RobbyCall;
  side: RobbySide | null;
  amount_usd: number | null;
  order_type: RobbyOrderType | null;
  limit_price: number | null;
  thesis: string;
  risks: string | null;
  options: OptionsStructure | null;
  reference_price: number | null;
  expires_at: string;
  instrument: Instrument;
  occ_symbol: string | null;
  contracts: number | null;
  order_qty: number | null;
}

/** Stop, trailing stop, bracket, or OTO details stored with the idea. Plain market and limit orders omit it. */
export interface EquityOrderSpec {
  kind: "equity_order";
  type: "market" | "limit" | "stop" | "stop_limit" | "trailing_stop";
  order_class: "simple" | "bracket" | "oto";
  time_in_force: "day" | "gtc";
  stop_price: number | null;
  /** Limit on a stop-limit, or on the bracket stop-loss leg when that leg is a stop-limit. */
  stop_limit_price: number | null;
  trail_price: number | null;
  trail_percent: number | null;
  take_profit: number | null;
}

export interface RobbyIdea extends IdeaDraft {
  id: string;
  equity_order?: EquityOrderSpec | null;
  client_key: string | null;
  source: RobbySource;
  status: RobbyStatus;
  approval: OrderSnapshot | null;
  approved_by: string | null;
  approved_at: string | null;
  rejected_by: string | null;
  rejected_at: string | null;
  executed_at: string | null;
  fill_price: number | null;
  failure_reason: string | null;
  reported_at: string | null;
  alpaca_order_id: string | null;
  alpaca_status: string | null;
  created_at: string;
  updated_at: string;
}

export interface Holding {
  ticker: string;
  market_value_usd: number;
  cost_basis_usd?: number | null;
  shares?: number | null;
  weight?: number | null;
  asset_class?: "stock_fund" | "dividend_fund" | "bond" | "stock" | "crypto" | "cash" | "other" | null;
  sector?: string | null;
}

export interface AccountSnapshot {
  account: RobbyAccount;
  equity_usd: number;
  cash_usd: number;
  peak_equity_usd?: number | null;
  holdings: Holding[];
}

export interface PortfolioSnapshot {
  id: string;
  as_of: string;
  accounts: AccountSnapshot[];
  created_at: string;
}

export type ResultBody = { status: "executed"; fill_price: number } | { status: "failed"; reason: string };

export interface ChatLine {
  id: string;
  role: "user" | "assistant";
  body: string;
  created_at: string;
  kind: "chat" | "weekly_recap";
}

export interface RobbyState {
  ideas: RobbyIdea[];
  snapshot: PortfolioSnapshot | null;
  server_time: string;
  trading: { mode: "paper" | "live"; max_order_usd: number; paper_max_order_usd: number; connected: boolean };
  weekly: ChatLine | null;
}
