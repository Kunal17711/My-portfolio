-- Run explicitly with a database migration role. Never served in public/.
CREATE TABLE IF NOT EXISTS kb_support_schema (version integer PRIMARY KEY);
CREATE TABLE IF NOT EXISTS kb_support_orders (
  reference text PRIMARY KEY CHECK (reference ~ '^KB-[a-f0-9]{24}$'),
  merchant_scope text NOT NULL,
  mode text NOT NULL CHECK (mode IN ('test','live')),
  idempotency_key text NOT NULL,
  recovery_hash text NOT NULL CHECK (length(recovery_hash)=64),
  creation_claim text NOT NULL,
  amount_paise integer NOT NULL CHECK (amount_paise BETWEEN 1000 AND 100000000),
  currency text NOT NULL DEFAULT 'INR' CHECK (currency='INR'),
  supporter_name text NOT NULL DEFAULT '' CHECK (length(supporter_name)<=60),
  supporter_message text NOT NULL DEFAULT '' CHECK (length(supporter_message)<=240),
  order_id text,
  payment_id text,
  status text NOT NULL DEFAULT 'creating' CHECK (status IN ('creating','creation_unknown','created','authorized','failed','captured','partially_refunded','refunded')),
  refunded_paise integer NOT NULL DEFAULT 0 CHECK (refunded_paise>=0 AND refunded_paise<=amount_paise),
  captured_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  recovery_expires_at timestamptz NOT NULL DEFAULT now()+interval '7 days',
  UNIQUE (merchant_scope,mode,idempotency_key),
  UNIQUE (merchant_scope,mode,order_id),
  UNIQUE (merchant_scope,mode,payment_id)
);
CREATE TABLE IF NOT EXISTS kb_support_events (
  merchant_scope text NOT NULL,
  mode text NOT NULL,
  event_id text NOT NULL,
  body_hash text NOT NULL CHECK (length(body_hash)=64),
  reference text NOT NULL REFERENCES kb_support_orders(reference),
  processed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (merchant_scope,mode,event_id)
);
CREATE TABLE IF NOT EXISTS kb_support_payment_attempts (
  merchant_scope text NOT NULL,
  mode text NOT NULL,
  payment_id text NOT NULL,
  reference text NOT NULL REFERENCES kb_support_orders(reference),
  status text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (merchant_scope,mode,payment_id)
);
CREATE INDEX IF NOT EXISTS kb_support_pending ON kb_support_orders (merchant_scope,mode,updated_at) WHERE status IN ('creating','creation_unknown','created','authorized','failed');

CREATE OR REPLACE FUNCTION kb_support_rank(value text) RETURNS integer LANGUAGE sql IMMUTABLE AS $$
 SELECT CASE value WHEN 'refunded' THEN 6 WHEN 'partially_refunded' THEN 5 WHEN 'captured' THEN 4 WHEN 'authorized' THEN 3 WHEN 'failed' THEN 2 WHEN 'created' THEN 1 ELSE 0 END;
$$;

-- One row lock and one transaction cover deduplication, payment ownership and
-- the monotonic ledger transition. A failed commit is never acknowledged.
CREATE OR REPLACE FUNCTION kb_support_apply(
  p_scope text,p_mode text,p_reference text,p_order text,p_payment text,
  p_status text,p_refund integer,p_captured_at timestamptz,p_event text,p_hash text
) RETURNS jsonb LANGUAGE plpgsql SET search_path=public AS $$
DECLARE current_row kb_support_orders%ROWTYPE; previous_event kb_support_events%ROWTYPE; attempt kb_support_payment_attempts%ROWTYPE;
BEGIN
  SELECT * INTO current_row FROM kb_support_orders WHERE reference=p_reference AND merchant_scope=p_scope AND mode=p_mode FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'support_record_unavailable'; END IF;
  IF current_row.order_id IS DISTINCT FROM p_order OR p_status NOT IN ('created','authorized','failed','captured','partially_refunded','refunded') OR p_refund<0 OR p_refund>current_row.amount_paise THEN RAISE EXCEPTION 'support_state_mismatch'; END IF;
  IF kb_support_rank(p_status)>=4 AND (p_payment IS NULL OR p_captured_at IS NULL) THEN RAISE EXCEPTION 'support_capture_required'; END IF;
  IF p_event IS NOT NULL THEN
    INSERT INTO kb_support_events (merchant_scope,mode,event_id,body_hash,reference) VALUES (p_scope,p_mode,p_event,p_hash,p_reference) ON CONFLICT DO NOTHING;
    IF NOT FOUND THEN
      SELECT * INTO previous_event FROM kb_support_events WHERE merchant_scope=p_scope AND mode=p_mode AND event_id=p_event;
      IF previous_event.body_hash IS DISTINCT FROM p_hash OR previous_event.reference IS DISTINCT FROM p_reference THEN RAISE EXCEPTION 'support_event_conflict'; END IF;
      RETURN to_jsonb(current_row);
    END IF;
  END IF;
  IF p_payment IS NOT NULL THEN
    INSERT INTO kb_support_payment_attempts (merchant_scope,mode,payment_id,reference,status) VALUES (p_scope,p_mode,p_payment,p_reference,p_status)
    ON CONFLICT (merchant_scope,mode,payment_id) DO UPDATE SET status=CASE WHEN kb_support_rank(EXCLUDED.status)>kb_support_rank(kb_support_payment_attempts.status) THEN EXCLUDED.status ELSE kb_support_payment_attempts.status END,updated_at=now()
    RETURNING * INTO attempt;
    IF attempt.reference IS DISTINCT FROM p_reference THEN RAISE EXCEPTION 'support_payment_conflict'; END IF;
  END IF;
  UPDATE kb_support_orders SET
    status=CASE WHEN kb_support_rank(p_status)>kb_support_rank(status) THEN p_status ELSE status END,
    payment_id=CASE WHEN kb_support_rank(p_status)>=4 THEN COALESCE(payment_id,p_payment) ELSE payment_id END,
    captured_at=COALESCE(captured_at,p_captured_at),
    refunded_paise=GREATEST(refunded_paise,p_refund),updated_at=now()
  WHERE reference=p_reference RETURNING * INTO current_row;
  IF kb_support_rank(p_status)>=4 AND current_row.payment_id IS DISTINCT FROM p_payment THEN RAISE EXCEPTION 'support_payment_conflict'; END IF;
  RETURN to_jsonb(current_row);
END;
$$;
INSERT INTO kb_support_schema (version) VALUES (1) ON CONFLICT DO NOTHING;
