-- Invitations, recorded consent, and feedback for a private test. Everything new is optional, so
-- the previous release keeps working on this database.
CREATE TABLE invites (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code_hash text NOT NULL UNIQUE,
  label text NOT NULL,
  max_uses integer NOT NULL CHECK (max_uses BETWEEN 1 AND 100),
  uses integer NOT NULL DEFAULT 0 CHECK (uses BETWEEN 0 AND max_uses),
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  created_by uuid REFERENCES users ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE users ADD COLUMN invite_id uuid REFERENCES invites ON DELETE SET NULL;
ALTER TABLE users ADD COLUMN agreed_version text;
ALTER TABLE users ADD COLUMN agreed_at timestamptz;

-- Feedback is personal data: it goes when the account goes.
CREATE TABLE feedback (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('bug', 'idea', 'other')),
  body text NOT NULL,
  version text NOT NULL,
  context jsonb,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed')),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX feedback_status ON feedback (status, created_at DESC);
CREATE INDEX feedback_user ON feedback (user_id);
