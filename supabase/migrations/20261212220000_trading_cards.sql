-- Trading section: placeholder cards until a broker feed writes real values.
insert into public.cards (key, title, section, status, body, data, updated_by) values
  ('trading-pnl', 'P&L today', 'Trading', 'idle', 'Placeholder until a broker feed is connected.', '{"value":0,"unit":"USD today"}', 'manual'),
  ('trading-balance', 'Account balance', 'Trading', 'idle', 'Placeholder until a broker feed is connected.', '{"value":0,"unit":"USD"}', 'manual'),
  ('trading-positions', 'Open positions', 'Trading', 'idle', 'Placeholder until a broker feed is connected.', '{"value":0,"unit":"open","items":["No open positions"]}', 'manual')
on conflict (key) do nothing;
